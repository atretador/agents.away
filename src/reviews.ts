import { join, extname } from "node:path";
import { mkdirSync, readdirSync, existsSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { REVIEW_DIR, readJson, writeJson } from "./config";

export type Decision = "approved" | "changes" | "rejected" | "picked";

export type Review = {
  id: string;
  key: string; // capability key for image URLs (notification images can't send cookies)
  title: string;
  message: string;
  /** `name` is the file on disk (`<index><ext>`); `orig` is the name it was sent with, `size` in bytes. `src` is
   *  the path the agent gave, for the answer (two options can share a file name); `group` indexes `groups`. */
  files: { name: string; orig?: string; type: string; size?: number; src?: string; group?: number }[];
  /** Pick groups: each file is an option of one group, and the answer is "picked" (or "rejected"), never "approved". */
  groups?: { name: string }[];
  /** Per group, the picked files' `name`s; empty = none of these. */
  picks?: string[][];
  createdAt: number;
  session: { id?: string; name?: string; cwd?: string; socket?: string; pane?: string } | null;
  status: "pending" | "answered" | "withdrawn" | "dismissed";
  closedReason?: string;
  decision?: Decision;
  comment?: string;
  respondedAt?: number;
  /** true once the CLI stopped waiting: the answer gets typed into the session instead */
  deliverToSession: boolean;
  delivered?: boolean;
};

const reviews = new Map<string, Review>();

for (const id of existsSync(REVIEW_DIR) ? readdirSync(REVIEW_DIR) : []) {
  const r = readJson<Review | null>(join(REVIEW_DIR, id, "meta.json"), null);
  if (r) reviews.set(r.id, r);
}

/** Known extension → MIME, for files whose sender didn't say what they are. Anything else is kept as-is. */
export const FILE_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".avif": "image/avif", ".svg": "image/svg+xml", ".bmp": "image/bmp", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".flac": "audio/flac",
  ".pdf": "application/pdf", ".zip": "application/zip", ".gz": "application/gzip", ".tar": "application/x-tar",
  ".7z": "application/x-7z-compressed", ".rar": "application/vnd.rar", ".apk": "application/vnd.android.package-archive",
  ".deb": "application/vnd.debian.binary-package", ".rpm": "application/x-rpm", ".dmg": "application/x-apple-diskimage",
  ".exe": "application/vnd.microsoft.portable-executable", ".msi": "application/x-msi",
  ".json": "application/json", ".txt": "text/plain", ".md": "text/markdown", ".csv": "text/csv",
  ".html": "text/html", ".xml": "application/xml", ".yaml": "application/yaml", ".yml": "application/yaml",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".stl": "model/stl", ".obj": "model/obj",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
};

/** Images, videos and audio preview on the phone; everything else is a download-only item. */
export const isPreviewable = (type: string) => type.startsWith("image/") || type.startsWith("video/") || type.startsWith("audio/");

export type TextKind = "md" | "html" | "txt";

/** Text-like files get a View button next to Download: markdown renders, HTML renders sandboxed, plain text shows as-is. The extension wins over the sent type. */
export function textKind(type: string, orig: string): TextKind | null {
  const byExt: Record<string, TextKind> = { ".md": "md", ".markdown": "md", ".html": "html", ".htm": "html", ".txt": "txt", ".text": "txt", ".log": "txt" };
  const ext = extname(orig).toLowerCase();
  if (byExt[ext]) return byExt[ext];
  if (type === "text/markdown") return "md";
  if (type === "text/html") return "html";
  if (type === "text/plain") return "txt";
  return null;
}

/** The sender's file name, safe to show and to save under: basename only, no control characters. */
function displayName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, "").trim().slice(0, 200);
  return base || "file";
}

function fileType(f: File, ext: string): string {
  const sent = (f.type || "").split(";")[0].trim().toLowerCase();
  if (sent && sent !== "application/octet-stream") return sent;
  return FILE_TYPES[ext] ?? (sent || "application/octet-stream");
}

/** Text that ends up on one line of an answer typed into a terminal. */
const cleanLine = (s: unknown, max: number) => String(s ?? "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim().slice(0, max);

/** The groups sent with a review, as [{name, count}] in file order: which group each file is in, and the names. */
export function parseGroups(raw: unknown, files: number): { groups: { name: string }[]; of: number[] } {
  let list: any;
  try { list = JSON.parse(String(raw)); } catch { throw new Error("bad groups"); }
  if (!Array.isArray(list) || !list.length || list.length > 30) throw new Error("give 1 to 30 groups");
  const of: number[] = [];
  const groups = list.map((g, i) => {
    const count = Number(g?.count), name = cleanLine(g?.name, 100) || (list.length > 1 ? `Group ${i + 1}` : "");
    if (!Number.isInteger(count) || count < 1 || count > files) throw new Error(`group ${name || i + 1} has no files`);
    for (let k = 0; k < count; k++) of.push(i);
    return { name };
  });
  if (of.length !== files) throw new Error("every file must be in a group");
  return { groups, of };
}

/** The phone's picks, checked against the review: one list per group, only that group's files. Null if they don't fit. */
export function checkPicks(r: Review, picks: unknown): string[][] | null {
  if (!r.groups || !Array.isArray(picks) || picks.length !== r.groups.length) return null;
  const out: string[][] = [];
  for (const [i, p] of picks.entries()) {
    if (!Array.isArray(p)) return null;
    const options = r.files.filter((f) => f.group === i).map((f) => f.name);
    if (p.some((n) => !options.includes(n))) return null;
    out.push(options.filter((n) => p.includes(n)));
  }
  return out;
}

export function save(r: Review) {
  reviews.set(r.id, r);
  writeJson(join(REVIEW_DIR, r.id, "meta.json"), r);
}

export async function createReview(input: { title: string; message: string; files: File[]; session: Review["session"]; srcs?: unknown[]; groups?: ReturnType<typeof parseGroups> }) {
  const id = Date.now().toString(36) + randomBytes(3).toString("hex");
  const dir = join(REVIEW_DIR, id);
  mkdirSync(dir, { recursive: true });
  const files: Review["files"] = [];
  try {
    let i = 0;
    for (const f of input.files) {
      const orig = displayName(f.name);
      const rawExt = extname(orig).toLowerCase();
      const ext = /^\.[a-z0-9]+$/.test(rawExt) && rawExt.length <= 12 ? rawExt : "";
      const name = `${i}${ext}`;
      await Bun.write(join(dir, name), f);
      files.push({ name, orig, type: fileType(f, ext), size: f.size, src: cleanLine(input.srcs?.[i], 500) || undefined, group: input.groups?.of[i] });
      i++;
    }
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const r: Review = {
    id, key: randomBytes(12).toString("base64url"), title: input.title, message: input.message, files, groups: input.groups?.groups,
    createdAt: Date.now(), session: input.session, status: "pending", deliverToSession: false,
  };
  save(r);
  return r;
}

export function getReview(id: string) {
  return reviews.get(id) ?? null;
}

export function listReviews() {
  return [...reviews.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function filePath(r: Review, name: string) {
  if (!r.files.some((f) => f.name === name)) return null;
  return join(REVIEW_DIR, r.id, name);
}

export function deleteReview(id: string) {
  reviews.delete(id);
  rmSync(join(REVIEW_DIR, id), { recursive: true, force: true });
}

// ---- waiters (CLI long-poll) ----
const waiters = new Map<string, Set<(r: Review) => void>>();

export function waitFor(id: string, ms: number): Promise<Review | null> {
  return new Promise((resolve) => {
    const set = waiters.get(id) ?? new Set();
    waiters.set(id, set);
    const fn = (r: Review) => { clearTimeout(t); resolve(r); };
    const t = setTimeout(() => { set.delete(fn); resolve(null); }, ms);
    set.add(fn);
  });
}

export function hasWaiters(id: string) {
  return (waiters.get(id)?.size ?? 0) > 0;
}

export function resolveWaiters(r: Review & { chatMessage?: string }) {
  const set = waiters.get(r.id);
  if (!set) return 0;
  const n = set.size;
  for (const fn of set) fn(r);
  waiters.delete(r.id);
  return n;
}

/** An option's letter within its group, as the phone shows it. */
export const optionLetter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

/** The answer as the agent reads it. `sep` joins its parts: lines for the CLI, " — " when typed into a session. */
export function decisionText(r: Review, sep = "\n") {
  const parts = [r.decision === "approved" ? "APPROVED" : r.decision === "rejected" ? "REJECTED" : r.decision === "picked" ? "PICKED" : "CHANGES REQUESTED"];
  if (r.decision === "picked") for (const [i, g] of (r.groups ?? []).entries()) {
    const options = r.files.filter((f) => f.group === i);
    const picked = options.map((f, k) => (r.picks?.[i]?.includes(f.name) ? `${optionLetter(k)} (${f.src ?? f.orig ?? f.name})` : "")).filter(Boolean).join(", ") || "NONE OF THESE";
    if (g.name) parts.push(`${g.name}: ${picked}`); else parts[0] += ": " + picked;
  }
  if (r.comment) parts.push(`Comment: ${r.comment}`);
  return parts.join(sep);
}
