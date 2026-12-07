// pi (https://pi.dev) support. pi runs in a terminal like Claude Code does, so sessions are found, read and
// driven the same way (tmux pane + transcript file). What pi doesn't provide itself is a list of live
// sessions: the extension in pi/agents-away.ts (installed by `agents-away hooks install`) writes one small
// file per running pi into CFG_DIR/pi/<pid>.json and forwards turn start/end to the local API.
import { join } from "node:path";
import { readdirSync, readlinkSync, existsSync, statSync, readFileSync, rmSync, openSync, readSync, closeSync } from "node:fs";
import { CFG_DIR, HOME } from "./config";
import { readRange, type ClaudeProc, type Item, type Recent } from "./claude";

export const PI_REG_DIR = join(CFG_DIR, "pi");
const PI_AGENT_DIR = process.env.PI_CODING_AGENT_DIR || join(HOME, ".pi/agent");
export const PI_SESSIONS_DIR = process.env.PI_CODING_AGENT_SESSION_DIR || join(PI_AGENT_DIR, "sessions");

const isId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,128}$/.test(id);

export type PiProc = ClaudeProc & {
  kind: "pi";
  file: string | null;
  model: string | null;
  context: { pct: number; tokens: number; size: number; model: string | null; effort: string | null } | null;
};

const fileOfId = new Map<string, string>(); // session id → transcript, learned from the live registry

/** A pid file is only believed while that pid is a live pi: stale files (pi killed) are deleted. */
function livePid(pid: number): boolean {
  try {
    const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
    return /(^|[\s/])pi(\s|$)/.test(cmd) || /pi-coding-agent/.test(cmd);
  } catch { return false; }
}

export function listPiProcs(): PiProc[] {
  const out: PiProc[] = [];
  let files: string[] = [];
  try { files = readdirSync(PI_REG_DIR).filter((f) => /^\d+\.json$/.test(f)); } catch { return out; }
  for (const f of files) {
    const path = join(PI_REG_DIR, f);
    try {
      const d = JSON.parse(readFileSync(path, "utf8"));
      const pid = Number(d.pid);
      if (!existsSync(`/proc/${pid}`) || !livePid(pid)) { rmSync(path, { force: true }); continue; }
      if (!isId(d.sessionId) || typeof d.cwd !== "string") continue;
      let tty: string | null = null;
      try { tty = readlinkSync(`/proc/${pid}/fd/0`); } catch {}
      if (tty && !tty.startsWith("/dev/pts")) tty = null;
      const file = typeof d.file === "string" && d.file.endsWith(".jsonl") ? d.file : null;
      if (file) fileOfId.set(d.sessionId, file);
      const c = d.context;
      out.push({
        kind: "pi", pid, sessionId: d.sessionId, cwd: d.cwd, tty, file,
        name: typeof d.name === "string" && d.name ? d.name : d.cwd.split("/").pop() || "pi",
        status: d.status === "busy" ? "busy" : "idle",
        startedAt: Number(d.startedAt) || 0, statusUpdatedAt: Number(d.statusAt) || 0,
        model: typeof d.model === "string" ? d.model : null,
        context: c && Number.isFinite(c.tokens) && c.size > 0
          ? { pct: Math.round(c.pct ?? (c.tokens / c.size) * 100), tokens: c.tokens, size: c.size, model: d.model ?? null, effort: null }
          : null,
      });
    } catch {}
  }
  // Workers started by other tools (agents.teams runs `pi --mode rpc --no-extensions`) never load our extension,
  // so they have no pid file: find them by scanning /proc and matching their newest transcript.
  const known = new Set(out.map((p) => p.pid));
  for (const w of headlessPi()) if (!known.has(w.pid) && !out.some((p) => p.sessionId === w.sessionId)) out.push(w);
  return out;
}

/** pi processes without a registry file (no extension): the session is the newest transcript of their folder. */
function headlessPi(): PiProc[] {
  const out: PiProc[] = [];
  if (process.env.AWAY_PI_SCAN === "0") return out; // tests: the host's own pi processes must not leak in
  let pids: string[] = [];
  try { pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n)); } catch { return out; }
  for (const n of pids) {
    const pid = Number(n);
    try {
      if (readFileSync(`/proc/${n}/comm`, "utf8").trim() !== "pi" || !livePid(pid)) continue;
      const cwd = readlinkSync(`/proc/${n}/cwd`);
      const startedAt = statSync(`/proc/${n}`).ctimeMs;
      const dir = join(PI_SESSIONS_DIR, `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`);
      let best: { f: string; m: number } | null = null;
      for (const d of process.env.PI_CODING_AGENT_SESSION_DIR ? [PI_SESSIONS_DIR] : [dir]) {
        let names: string[] = [];
        try { names = readdirSync(d).filter((x) => x.endsWith(".jsonl")); } catch { continue; }
        for (const f of names) {
          let m = 0; try { m = statSync(join(d, f)).mtimeMs; } catch { continue; }
          if (m >= startedAt - 5000 && (!best || m > best.m)) best = { f: join(d, f), m };
        }
        if (best) break;
      }
      const id = best?.f.match(/_([\w-]{1,128})\.jsonl$/)?.[1];
      if (!best || !id) continue;
      fileOfId.set(id, best.f);
      let tty: string | null = null;
      try { tty = readlinkSync(`/proc/${n}/fd/0`); } catch {}
      if (tty && !tty.startsWith("/dev/pts")) tty = null;
      out.push({
        kind: "pi", pid, sessionId: id, cwd, tty, file: best.f, name: cwd.split("/").pop() || "pi",
        status: Date.now() - best.m < 20_000 ? "busy" : "idle", startedAt, statusUpdatedAt: best.m, model: piMeta(best.f).model, context: piContextUsage(best.f),
      });
    } catch {}
  }
  return out;
}

/** Transcript of a pi session (pi names files `<timestamp>_<id>.jsonl` under a folder per project). */
export function piTranscript(id: string): string | null {
  if (!isId(id)) return null;
  const c = fileOfId.get(id);
  if (c && existsSync(c)) return c;
  for (const dir of sessionDirs()) {
    let names: string[];
    try { names = readdirSync(dir); } catch { continue; }
    const f = names.find((n) => n.endsWith(`_${id}.jsonl`));
    if (f) { fileOfId.set(id, join(dir, f)); return join(dir, f); }
  }
  return null;
}

/** pi keeps a folder per project under the sessions dir; with a custom session dir the files sit directly in it. */
function sessionDirs(): string[] {
  const dirs = [PI_SESSIONS_DIR];
  try {
    for (const d of readdirSync(PI_SESSIONS_DIR, { withFileTypes: true })) if (d.isDirectory()) dirs.push(join(PI_SESSIONS_DIR, d.name));
  } catch {}
  return dirs;
}

// ───────── transcript parsing ─────────
function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more chars)` : s;
}

function argsOf(a: unknown): any {
  if (typeof a === "string") { try { return JSON.parse(a); } catch { return {}; } }
  return a && typeof a === "object" ? a : {};
}

function toolSummary(name: string, a: any): string {
  const pick = a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.url ?? a.query ?? a.description;
  return typeof pick === "string" ? pick.split("\n")[0].slice(0, 200) : "";
}

const blocksText = (c: any): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((b: any) => (b.type === "text" ? b.text : b.type === "image" ? "[image]" : "")).filter(Boolean).join("\n") : "";

/** One transcript line → chat items. Only `message` entries are chat; model changes, compactions and
 *  extension entries are bookkeeping. */
export function parsePiOne(o: any, items: Item[]) {
  if (o.type !== "message") return;
  const m = o.message;
  const ts = o.timestamp;
  if (!m) return;
  if (m.role === "user") {
    const t = blocksText(m.content).trim();
    if (t) items.push({ k: "user", text: t, ts });
  } else if (m.role === "assistant" && Array.isArray(m.content)) {
    for (const b of m.content) {
      if (b.type === "text" && b.text?.trim()) items.push({ k: "text", text: b.text, ts });
      else if (b.type === "thinking" && b.thinking?.trim()) items.push({ k: "thinking", text: clip(b.thinking, 4000), ts });
      else if (b.type === "toolCall") {
        const a = argsOf(b.arguments);
        items.push({ k: "tool", id: String(b.id), name: String(b.name), summary: toolSummary(b.name, a), detail: clip(JSON.stringify(a, null, 2), 1500), ts });
      }
    }
    if (m.stopReason === "error" && m.errorMessage) items.push({ k: "result", id: "", text: clip(String(m.errorMessage), 600), error: true });
  } else if (m.role === "toolResult") {
    items.push({ k: "result", id: String(m.toolCallId), text: clip(blocksText(m.content).trim(), 1500), error: !!m.isError });
  }
}

function head(path: string, max: number): string {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(max);
    return buf.subarray(0, readSync(fd, buf, 0, max, 0)).toString("utf8");
  } finally { closeSync(fd); }
}

/** First user message, as a title (pi has no generated titles). */
const titles = new Map<string, { size: number; title: string | null }>();
export function piTitle(path: string | null, name?: string | null): string | null {
  if (name) return name;
  if (!path) return null;
  let size = 0;
  try { size = statSync(path).size; } catch { return null; }
  const c = titles.get(path);
  if (c && (c.title || c.size === size)) return c.title;
  let title: string | null = null;
  try {
    for (const line of head(path, Math.min(size, 256 * 1024)).split("\n")) {
      if (!line.startsWith('{"type":"message"')) continue;
      let o: any; try { o = JSON.parse(line); } catch { continue; }
      if (o.message?.role === "user") { title = blocksText(o.message.content).replace(/\s+/g, " ").trim().slice(0, 80) || null; break; }
    }
  } catch {}
  titles.set(path, { size, title });
  return title;
}

/** Past pi sessions for the "resume" list. */
export function recentPiSessions(limit = 30): Recent[] {
  const all: { path: string; mtime: number; id: string }[] = [];
  for (const dir of sessionDirs()) {
    let names: string[];
    try { names = readdirSync(dir); } catch { continue; }
    for (const n of names) {
      const m = n.match(/_([\w-]{8,128})\.jsonl$/);
      if (!m) continue;
      try { const st = statSync(join(dir, n)); if (st.size > 1500) all.push({ path: join(dir, n), mtime: st.mtimeMs, id: m[1] }); } catch {}
    }
  }
  all.sort((a, b) => b.mtime - a.mtime);
  const out: Recent[] = [];
  for (const r of all.slice(0, limit)) {
    let cwd = "";
    try {
      cwd = JSON.parse(head(r.path, 4096).split("\n")[0]).cwd ?? "";
    } catch {}
    if (cwd) out.push({ sessionId: r.id, cwd, title: piTitle(r.path), mtime: r.mtime, path: r.path, kind: "pi" });
  }
  return out;
}

// ───────── the first message, until pi has written it ─────────
// pi creates its session file only once the first message is processed, so for a moment the phone would show
// an empty chat (and a nameless card) for a message it just sent. The server remembers that first message and
// shows it as a pending item until the transcript has messages of its own.
const pendingFirst = new Map<string, string>(); // session id, or "tmux:<name>" for a session started from the phone

export const rememberFirst = (key: string, text: string) => { if (text.trim() && !pendingFirst.has(key)) pendingFirst.set(key, text); };

const hasMessages = (path: string | null) => { try { return !!path && head(path, 64 * 1024).includes('"type":"message"'); } catch { return false; } };

/** The first message of a pi session whose transcript doesn't have it yet, else null (and forgotten). */
export function pendingFirstMessage(id: string, path: string | null, tmuxName?: string | null): string | null {
  const keys = [id, ...(tmuxName ? ["tmux:" + tmuxName] : [])];
  const text = keys.map((k) => pendingFirst.get(k)).find((t) => t !== undefined) ?? null;
  if (text === null) return null;
  if (hasMessages(path)) { for (const k of keys) pendingFirst.delete(k); return null; }
  return text;
}

// ───────── models (new-session picker) ─────────
export type PiModel = { ref: string; provider: string; name: string; context: string; thinking: boolean; images: boolean };
export const PI_THINKING = ["off", "minimal", "low", "medium", "high", "xhigh"];

let catalogCache: { at: number; value: { models: PiModel[]; defaultModel: string; defaultThinking: string; recent: string[] } } | null = null;

/** pi's available models (`pi --list-models`, offline), its configured default and the models of recent sessions. */
export async function piCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < 60_000) return catalogCache.value;
  const p = Bun.spawn(["pi", "--list-models"], { env: { ...process.env, PI_OFFLINE: "1" }, stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const timer = setTimeout(() => p.kill(), 15_000);
  const out = await new Response(p.stdout).text();
  clearTimeout(timer);
  await p.exited;
  const models: PiModel[] = [];
  for (const line of out.split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c.length < 6 || c[0] === "provider") continue;
    models.push({ ref: `${c[0]}/${c[1]}`, provider: c[0], name: c[1], context: c[2], thinking: c[4] === "yes", images: c[5] === "yes" });
  }
  let defaultModel = "", defaultThinking = "";
  try {
    const st = JSON.parse(readFileSync(join(PI_AGENT_DIR, "settings.json"), "utf8"));
    if (st.defaultProvider && st.defaultModel) defaultModel = `${st.defaultProvider}/${st.defaultModel}`;
    if (typeof st.defaultThinkingLevel === "string") defaultThinking = st.defaultThinkingLevel;
  } catch {}
  // Models used in the newest sessions (the last model_change in each file's first 64 KB).
  const recent: string[] = [];
  for (const r of recentPiSessions(12)) {
    try {
      const ms = [...head(r.path, 64 * 1024).matchAll(/"type":"model_change"[^\n]*?"provider":"([^"]+)","modelId":"([^"]+)"/g)].pop();
      if (ms && !recent.includes(`${ms[1]}/${ms[2]}`)) recent.push(`${ms[1]}/${ms[2]}`);
    } catch {}
  }
  const value = { models, defaultModel, defaultThinking, recent: recent.slice(0, 6) };
  if (models.length) catalogCache = { at: Date.now(), value };
  return value;
}

/** "128K" / "1M" / "262144" from `pi --list-models` → tokens. */
function parseWindow(s: string): number {
  const m = s.match(/^([\d.]+)\s*([KkMm]?)/);
  if (!m) return 0;
  return Math.round(Number(m[1]) * (/k/i.test(m[2]) ? 1000 : /m/i.test(m[2]) ? 1_000_000 : 1));
}

const piCtxCache = new Map<string, { size: number; ctx: { pct: number; tokens: number; size: number; model: string | null; effort: null } | null }>();
/** Context use of a pi transcript: the newest assistant message's usage, window from pi's model list (once loaded). */
export function piContextUsage(path: string | null) {
  if (!path) return null;
  let size = 0;
  try { size = statSync(path).size; } catch { return null; }
  const c = piCtxCache.get(path);
  if (c && c.size === size && c.ctx) return c.ctx;
  let ctx: NonNullable<ReturnType<typeof piContextUsage>> | null = null;
  const text = readRange(path, Math.max(0, size - 1024 * 1024), size);
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0 && !ctx; i--) {
    const l = lines[i];
    if (!l.includes('"role":"assistant"') || !l.includes('"usage"')) continue;
    try {
      const m = JSON.parse(l)?.message, u = m?.usage;
      if (m?.role !== "assistant" || !u || m.stopReason === "error" || m.stopReason === "aborted") continue;
      const tokens = Number(u.totalTokens) || (u.input ?? 0) + (u.output ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
      const model = typeof m.model === "string" ? m.model : null;
      const entry = catalogCache?.value.models.find(x => x.name === model && (!m.provider || x.provider === m.provider)) ?? catalogCache?.value.models.find(x => x.name === model);
      const win = entry ? parseWindow(entry.context) : 0;
      if (tokens > 0 && win > 0) ctx = { tokens, size: win, pct: Math.min(100, Math.round((tokens / win) * 100)), model, effort: null };
    } catch {}
  }
  piCtxCache.set(path, { size, ctx });
  return ctx;
}

const piMetaCache = new Map<string, { size: number; meta: { model: string | null; thinking: string | null } }>();
/** Current model and thinking level of a pi transcript: the last model_change / thinking_level_change entries. */
export function piMeta(path: string | null) {
  const none = { model: null, thinking: null };
  if (!path) return none;
  let size = 0;
  try { size = statSync(path).size; } catch { return none; }
  const c = piMetaCache.get(path);
  if (c && c.size === size) return c.meta;
  const meta: { model: string | null; thinking: string | null } = { model: null, thinking: null };
  const scan = (text: string) => {
    if (!meta.model) meta.model = [...text.matchAll(/"type":"model_change"[^\n]*?"modelId":"([^"]+)"/g)].pop()?.[1] ?? null;
    if (!meta.thinking) meta.thinking = [...text.matchAll(/"type":"thinking_level_change"[^\n]*?"thinkingLevel":"([^"]+)"/g)].pop()?.[1] ?? null;
  };
  try { scan(readRange(path, Math.max(0, size - 1024 * 1024), size)); if (!meta.model || !meta.thinking) scan(head(path, 64 * 1024)); } catch {}
  piMetaCache.set(path, { size, meta });
  return meta;
}
