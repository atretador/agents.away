import { join, extname } from "node:path";
import { mkdirSync, readdirSync, existsSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { REVIEW_DIR, readJson, writeJson } from "./config";

export type Decision = "approved" | "changes" | "rejected";

export type Review = {
  id: string;
  key: string; // capability key for image URLs (notification images can't send cookies)
  title: string;
  message: string;
  /** `name` is the file on disk (`<index><ext>`); `orig` is the name it was sent with, `size` in bytes. */
  files: { name: string; orig?: string; type: string; size?: number }[];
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

export function save(r: Review) {
  reviews.set(r.id, r);
  writeJson(join(REVIEW_DIR, r.id, "meta.json"), r);
}

export async function createReview(input: { title: string; message: string; files: File[]; session: Review["session"] }) {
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
      const name = `${i++}${ext}`;
      await Bun.write(join(dir, name), f);
      files.push({ name, orig, type: fileType(f, ext), size: f.size });
    }
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const r: Review = {
    id, key: randomBytes(12).toString("base64url"), title: input.title, message: input.message, files,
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

export function decisionText(r: Review) {
  const d = r.decision === "approved" ? "APPROVED" : r.decision === "rejected" ? "REJECTED" : "CHANGES REQUESTED";
  return d + (r.comment ? `\nComment: ${r.comment}` : "");
}
