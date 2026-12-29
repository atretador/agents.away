// Resized WebP variants of images, generated on demand and cached on disk.
import sharp from "sharp";
import { join, extname } from "node:path";
import { mkdirSync, writeFileSync, statSync, readdirSync, unlinkSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { DATA_DIR } from "./config";
import type { ReadImage } from "./claude";

const CACHE = join(DATA_DIR, "cache");
mkdirSync(CACHE, { recursive: true });
sharp.concurrency(2); // leave the CPU to builds/renders
sharp.cache(false);

/** Allowed widths: thumbnails, chat/notification size, full view. */
export const WIDTHS = [360, 800, 1600] as const;
const QUALITY: Record<number, number> = { 360: 70, 800: 78, 1600: 84 };
const RESIZABLE = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".tif", ".tiff"]);

export function snapWidth(w: string | null): number | null {
  const n = Number(w);
  if (!n) return null;
  return WIDTHS.find((x) => x >= n) ?? WIDTHS[WIDTHS.length - 1];
}

const inflight = new Map<string, Promise<string | null>>();

/** `make` writes `out` once, however many requests want it at the same time. Null when it can't. */
function cached(out: string, make: () => Promise<unknown>): Promise<string | null> {
  if (existsSync(out)) return Promise.resolve(out);
  let p = inflight.get(out);
  if (!p) {
    p = make().then(() => out).catch((e) => { console.error("image", e.message); return null; }).finally(() => inflight.delete(out));
    inflight.set(out, p);
  }
  return p;
}
const cachePath = (src: string, st: { mtimeMs: number; size: number }, what: string | number) =>
  join(CACHE, createHash("sha1").update(`${src}|${st.mtimeMs}|${st.size}|${what}`).digest("hex").slice(0, 24) + ".webp");

/** Path to a cached WebP of `src` at width `w` (never upscaled), or null if it can't/shouldn't be resized. */
export async function variant(src: string, w: number): Promise<string | null> {
  if (!RESIZABLE.has(extname(src).toLowerCase())) return null;
  let st;
  try { st = statSync(src); } catch { return null; }
  const out = cachePath(src, st, w);
  return cached(out, () => sharp(src, { limitInputPixels: 120_000_000 })
    .rotate() // respect EXIF orientation (phone photos)
    .resize({ width: w, withoutEnlargement: true })
    .webp({ quality: QUALITY[w] ?? 80, effort: 3 })
    .toFile(out));
}

const FFMPEG = Bun.which("ffmpeg");
const noStill = new Set<string>(); // videos ffmpeg couldn't read: don't try again on every request
/** Path to a cached still (WebP) of a video, or null without ffmpeg or when it can't read the file. */
export async function videoStill(src: string): Promise<string | null> {
  if (!FFMPEG) return null;
  let st;
  try { st = statSync(src); } catch { return null; }
  const out = cachePath(src, st, "still");
  if (noStill.has(out)) return null;
  const made = await cached(out, async () => {
    // `thumbnail` picks a typical frame of the first 50 (a fade-in starts black). Local files only: a playlist
    // dressed up as a video must not make ffmpeg fetch anything.
    const p = Bun.spawn([FFMPEG, "-v", "error", "-nostdin", "-threads", "2", "-protocol_whitelist", "file", "-i", "file:" + src,
      "-vf", "thumbnail=50,scale='min(1280,iw)':-2", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], { stdout: "pipe", stderr: "ignore", timeout: 20_000 });
    const png = await new Response(p.stdout).arrayBuffer();
    if (!png.byteLength) throw new Error("no still from " + src);
    await sharp(png).webp({ quality: 78, effort: 3 }).toFile(out);
  });
  if (!made) noStill.add(out);
  return made;
}

/** The file to show for a picture an agent read: `file` itself (full quality) while it's unchanged since then, else the
 *  transcript's copy. ctime counts too: a file moved or copied into place can keep an old mtime. File times are
 *  a few ms coarse, hence the margin; the size catches a write between the read and its transcript line. */
export function asRead(file: string | null, img: ReadImage): string {
  if (file) try { const st = statSync(file); if (Math.max(st.mtimeMs, st.ctimeMs) + 20 < img.ts && (img.size === undefined || img.size === st.size)) return file; } catch {}
  const out = join(CACHE, createHash("sha1").update(img.data).digest("hex").slice(0, 24) + "." + img.type.slice("image/".length));
  if (!existsSync(out)) writeFileSync(out, img.data);
  return out;
}

/** Warm the cache in the background (e.g. right after a review arrives). */
export function prewarm(paths: string[], widths: number[] = [360, 1600]) {
  (async () => {
    for (const w of widths) for (const p of paths) await variant(p, w);
  })().catch(() => {});
}
/** The same for the stills of videos. */
export function prewarmStills(paths: string[]) {
  (async () => { for (const p of paths) await videoStill(p); })().catch(() => {});
}

/** Serve a file as a download (an attachment, never inline unless `inline` — for a sandboxed in-app view), with ETag/304 support. */
export function serveDownload(req: Request, path: string, type: string, filename: string, inline = false) {
  let st;
  try { st = statSync(path); } catch { return new Response("not found", { status: 404 }); }
  const etag = `"${Math.floor(st.mtimeMs).toString(36)}-${st.size.toString(36)}"`;
  const flat = filename.replace(/["\\\r\n]/g, "_").replace(/[^\x20-\x7e]/g, "_") || "file";
  const headers: Record<string, string> = {
    "content-type": type || "application/octet-stream",
    etag,
    "cache-control": "private, max-age=31536000, immutable",
    "content-security-policy": "sandbox",
  };
  if (!inline) headers["content-disposition"] = `attachment; filename="${flat}"; filename*=UTF-8''${encodeURIComponent(filename.replace(/["\r\n]/g, "_"))}`;
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(Bun.file(path), { headers });
}

/** Serve an image file, optionally as a resized WebP, with ETag/304 support. */
export async function serveImage(req: Request, path: string, type: string, wParam: string | null, immutable = false) {
  const w = snapWidth(wParam);
  let file = path, ctype = type;
  if (w) {
    const v = await variant(path, w);
    if (v) { file = v; ctype = "image/webp"; }
  }
  let st;
  try { st = statSync(file); } catch { return new Response("not found", { status: 404 }); }
  const etag = `"${Math.floor(st.mtimeMs).toString(36)}-${st.size.toString(36)}"`;
  const headers: Record<string, string> = {
    "content-type": ctype,
    etag,
    "cache-control": immutable ? "private, max-age=31536000, immutable" : "private, no-cache",
    "content-security-policy": "sandbox",
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(Bun.file(file), { headers });
}

// Drop cached variants nobody asked for in 30 days.
try {
  const cutoff = Date.now() - 30 * 86400_000;
  for (const f of readdirSync(CACHE)) {
    const p = join(CACHE, f);
    try { if (statSync(p).atimeMs < cutoff) unlinkSync(p); } catch {}
  }
} catch {}
