// The Android APK this PC hosts: built here (`agents-away apk build`, in
// <dataDir>/android) or shipped with a server-full release (<root>/prebuilt).
// The local build wins. `agents-away.json` next to the APK carries its
// version/sha256/size (written by `agents-away apk build` and tools/package.sh).
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type HostedApk = { version: string; sha256: string; size: number; file: string };
/** The public part of HostedApk, as reported to a paired phone in /api/state. */
export type PublicApk = { version: string; sha256: string; size: number };

export function hostedApk(dataDir: string, rootDir: string): HostedApk | null {
  const dir = existsSync(join(dataDir, "android", "agents-away.apk")) ? join(dataDir, "android") : join(rootDir, "prebuilt");
  const file = join(dir, "agents-away.apk");
  if (!existsSync(file)) return null;
  let info: { version?: unknown; sha256?: unknown } | null = null;
  try { info = JSON.parse(readFileSync(join(dir, "agents-away.json"), "utf8")); } catch {}
  if (!info?.sha256) return null;
  let size: number;
  try { size = statSync(file).size; } catch { return null; }
  return { version: typeof info.version === "string" ? info.version : "", sha256: String(info.sha256), size, file };
}

export function publicApk(a: HostedApk | null): PublicApk | null {
  return a ? { version: a.version, sha256: a.sha256, size: a.size } : null;
}

/** A safe download file name for the hosted APK ("agents-away-<version>.apk"). */
export const apkFileName = (version: string) =>
  `agents-away-${String(version || "app").replace(/[^\w.-]/g, "")}.apk`;
