// Codex CLI support. Codex runs in a terminal like Claude Code does, so sessions are found, read and driven the
// same way (tmux pane + transcript file). Codex keeps no per-process file and doesn't hold its transcript open,
// so a live `codex` is tied to its session in this order: the session its hooks reported for that pid, the id on
// its command line (`codex resume <id>`), else the newest rollout of its folder written since it started.
// Transcripts ("rollouts") are $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl; each line is
// {timestamp, ordinal, type: session_meta|response_item|event_msg|turn_context|…, payload}.
import { join } from "node:path";
import { readdirSync, readlinkSync, existsSync, statSync, readFileSync, openSync, readSync, closeSync } from "node:fs";
import { HOME } from "./config";
import { readRange, type ClaudeProc, type Item, type Recent } from "./claude";

export const CODEX_HOME = process.env.CODEX_HOME || join(HOME, ".codex");
export const CODEX_SESSIONS_DIR = join(CODEX_HOME, "sessions");

const isId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,128}$/.test(id);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export type CodexProc = ClaudeProc & {
  kind: "codex";
  file: string | null;
  model: string | null;
  effort: string | null;
  context: { pct: number; tokens: number; size: number; model: string | null; effort: string | null } | null;
};

const fileOfId = new Map<string, string>(); // session id → rollout
const sessionOfPid = new Map<number, string>(); // learned from hooks: the hook's ancestor codex process → session id

// Subcommands that aren't an interactive session (the TUI is `codex [opts] [prompt]`, `codex resume|fork …`).
const NON_TUI = new Set(["exec", "e", "review", "login", "logout", "mcp", "mcp-server", "app-server", "app", "completion", "sandbox",
  "debug", "apply", "a", "cloud", "features", "help", "daemon", "proto", "responses-api-proxy", "stdio-to-uds", "generate-ts", "update"]);

// Top-level options that take a value (`-m gpt-x`), so their value isn't mistaken for a subcommand.
const VALUE_OPTS = new Set(["-c", "--config", "-m", "--model", "-s", "--sandbox", "-a", "--ask-for-approval", "-C", "--cd", "-p", "--profile",
  "-i", "--image", "--enable", "--disable", "--add-dir", "--local-provider", "--remote", "--remote-auth-token-env", "--env"]);

/** The first positional argument (subcommand or prompt) of a codex command line. */
export function firstPositional(argv: string[]): string | undefined {
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") return argv[i + 1];
    if (VALUE_OPTS.has(a)) { i++; continue; }
    if (!a.startsWith("-")) return a;
  }
  return undefined;
}

/** argv of a pid when it is an interactive codex TUI, else null. */
function codexArgv(pid: number): string[] | null {
  try {
    if (readFileSync(`/proc/${pid}/comm`, "utf8").trim() !== "codex") return null;
    const argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
    if (!/(^|\/)codex$/.test(argv[0] ?? "")) return null;
    const sub = firstPositional(argv);
    if (sub && NON_TUI.has(sub)) return null;
    if (argv.some((a) => a === "--version" || a === "-V" || a === "--help" || a === "-h")) return null;
    return argv;
  } catch { return null; }
}

/** A hook ran inside a codex process: remember which session that process is in. */
export function noteCodexHook(pids: unknown, sessionId: string, path: unknown) {
  if (!isId(sessionId) || !Array.isArray(pids)) return;
  if (typeof path === "string" && path.startsWith(CODEX_SESSIONS_DIR) && path.endsWith(".jsonl")) fileOfId.set(sessionId, path);
  for (const p of pids.slice(0, 16)) {
    const pid = Number(p);
    if (Number.isInteger(pid) && pid > 1 && codexArgv(pid)) { sessionOfPid.set(pid, sessionId); return; }
  }
}

/** Rollout files under the newest `days` date folders, newest folder first. */
function recentRollouts(days = 3): { path: string; mtime: number; id: string }[] {
  const out: { path: string; mtime: number; id: string }[] = [];
  const sorted = (d: string, re: RegExp) => { try { return readdirSync(d).filter((n) => re.test(n)).sort().reverse(); } catch { return []; } };
  let left = days;
  for (const y of sorted(CODEX_SESSIONS_DIR, /^\d{4}$/)) {
    for (const m of sorted(join(CODEX_SESSIONS_DIR, y), /^\d{2}$/)) {
      for (const d of sorted(join(CODEX_SESSIONS_DIR, y, m), /^\d{2}$/)) {
        if (left-- <= 0) return out;
        const dir = join(CODEX_SESSIONS_DIR, y, m, d);
        for (const n of sorted(dir, /^rollout-.*\.jsonl$/)) {
          const id = n.match(UUID)?.[0];
          if (!id) continue;
          try { out.push({ path: join(dir, n), mtime: statSync(join(dir, n)).mtimeMs, id }); } catch {}
        }
      }
    }
  }
  return out;
}

function head(path: string, max: number): string {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(max);
    return buf.subarray(0, readSync(fd, buf, 0, max, 0)).toString("utf8");
  } finally { closeSync(fd); }
}

/** session_meta of a rollout (its first line): cwd and who wrote it. */
const metaCache = new Map<string, { cwd: string; originator: string } | null>();
export function rolloutMeta(path: string) {
  if (metaCache.has(path)) return metaCache.get(path)!;
  let meta: { cwd: string; originator: string } | null = null;
  try {
    const first = head(path, 256 * 1024).split("\n")[0];
    // The first line carries the (long) base instructions too: read just the two fields.
    const cwd = first.match(/"cwd":"((?:[^"\\]|\\.)*)"/)?.[1];
    const orig = first.match(/"originator":"((?:[^"\\]|\\.)*)"/)?.[1] ?? "";
    if (cwd !== undefined && first.includes('"type":"session_meta"')) meta = { cwd: JSON.parse(`"${cwd}"`), originator: orig };
  } catch {}
  if (meta) metaCache.set(path, meta);
  return meta;
}

export function listCodexProcs(): CodexProc[] {
  const out: CodexProc[] = [];
  if (process.env.AWAY_CODEX_SCAN === "0") return out; // tests: the host's own codex processes must not leak in
  let pids: string[] = [];
  try { pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n)); } catch { return out; }
  const procs: { pid: number; argv: string[]; cwd: string; tty: string | null; startedAt: number }[] = [];
  for (const n of pids) {
    const pid = Number(n);
    const argv = codexArgv(pid);
    if (!argv) continue;
    let tty: string | null = null;
    try { tty = readlinkSync(`/proc/${n}/fd/0`); } catch {}
    if (!tty?.startsWith("/dev/pts")) continue; // not a terminal session
    try { procs.push({ pid, argv, cwd: readlinkSync(`/proc/${n}/cwd`), tty, startedAt: statSync(`/proc/${n}`).ctimeMs }); } catch {}
  }
  for (const k of [...sessionOfPid.keys()]) if (!procs.some((p) => p.pid === k)) sessionOfPid.delete(k);
  if (!procs.length) return out;
  const rollouts = recentRollouts();
  const claimed = new Set<string>();
  const pickFor = (p: (typeof procs)[number]): string | null => {
    const hooked = sessionOfPid.get(p.pid);
    if (hooked) return hooked;
    const i = p.argv.findIndex((a) => a === "resume" || a === "fork");
    const explicit = i > 0 ? p.argv.slice(i + 1).find((a) => UUID.test(a) && a.match(UUID)![0] === a) : undefined;
    if (explicit && p.argv[i] === "resume") return explicit;
    // Newest rollout of this folder written since the process started (a fresh session, or a fork).
    const best = rollouts.filter((r) => r.mtime >= p.startedAt - 5000 && !claimed.has(r.id) && rolloutMeta(r.path)?.cwd === p.cwd)
      .sort((a, b) => b.mtime - a.mtime)[0];
    return best?.id ?? null;
  };
  // Hooked and explicit ones first, so a folder's newest rollout isn't handed to the wrong process.
  procs.sort((a, b) => Number(!sessionOfPid.has(a.pid)) - Number(!sessionOfPid.has(b.pid)) || b.startedAt - a.startedAt);
  for (const p of procs) {
    const id = pickFor(p);
    if (!id) continue; // no rollout until the first message: the pane shows as "Starting…" meanwhile
    claimed.add(id);
    const file = codexTranscript(id);
    const st = file ? codexState(file) : null;
    out.push({
      kind: "codex", pid: p.pid, sessionId: id, cwd: p.cwd, tty: p.tty, file,
      name: p.cwd.split("/").pop() || "codex",
      status: st?.busy ? "busy" : "idle", startedAt: p.startedAt, statusUpdatedAt: st?.at ?? 0,
      model: st?.model ?? null, effort: st?.effort ?? null, context: st?.context ?? null,
    });
  }
  return out;
}

/** Rollout of a session id (searched once, then cached). */
const missedAt = new Map<string, number>();
export function codexTranscript(id: string): string | null {
  // Codex ids are UUIDv7 (Claude Code's are v4): don't walk the rollout folders for anything else.
  if (!isId(id) || !/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const c = fileOfId.get(id);
  if (c && existsSync(c)) return c;
  if (Date.now() - (missedAt.get(id) ?? 0) < 30_000) return null;
  const hit = recentRollouts(3).find((r) => r.id === id) ?? recentRollouts(10_000).find((r) => r.id === id);
  if (hit) { fileOfId.set(id, hit.path); missedAt.delete(id); return hit.path; }
  if (missedAt.size > 500) missedAt.clear();
  missedAt.set(id, Date.now());
  return null;
}

// ───────── state from the rollout tail ─────────
type CodexState = { busy: boolean; at: number; model: string | null; effort: string | null; context: CodexProc["context"] };
const stateCache = new Map<string, { size: number; st: CodexState }>();
/** Working or not (the last task_started has no task_complete/turn_aborted after it), model, effort and context use. */
export function codexState(path: string): CodexState | null {
  let size = 0, mtime = 0;
  try { const s = statSync(path); size = s.size; mtime = s.mtimeMs; } catch { return null; }
  const c = stateCache.get(path);
  if (c && c.size === size) return c.st;
  const st: CodexState = { busy: false, at: mtime, model: null, effort: null, context: null };
  const lines = readRange(path, Math.max(0, size - 1024 * 1024), size).split("\n");
  let turnSeen = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!turnSeen) {
      if (l.includes('"type":"task_complete"') || l.includes('"type":"turn_aborted"')) turnSeen = true;
      else if (l.includes('"type":"task_started"')) { turnSeen = true; st.busy = true; }
    }
    if (!st.context && l.includes('"type":"token_count"') && l.includes('"model_context_window"')) {
      try {
        const info = JSON.parse(l).payload?.info;
        const tokens = Number(info?.last_token_usage?.total_tokens) || 0, win = Number(info?.model_context_window) || 0;
        if (tokens > 0 && win > 0) st.context = { tokens, size: win, pct: Math.min(100, Math.round((tokens / win) * 100)), model: null, effort: null };
      } catch {}
    }
    if (!st.model && l.includes('"type":"turn_context"')) {
      st.model = l.match(/"model":"([^"]+)"/)?.[1] ?? null;
      st.effort = l.match(/"effort":"([^"]+)"/)?.[1] ?? null;
    }
    if (turnSeen && st.context && st.model) break;
  }
  if (st.context) st.context = { ...st.context, model: st.model, effort: st.effort };
  stateCache.set(path, { size, st });
  return st;
}

/** Context use for /info (past sessions too). */
export const codexContextUsage = (path: string | null) => (path ? codexState(path)?.context ?? null : null);

// ───────── transcript parsing ─────────
function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more chars)` : s;
}

const textOf = (c: any): string =>
  typeof c === "string" ? c
    : Array.isArray(c) ? c.map((b: any) => (typeof b?.text === "string" ? b.text : b?.type === "input_image" ? "[image]" : "")).filter(Boolean).join("\n") : "";

/** Codex's own context blocks sent as user messages (environment, AGENTS.md, skills…), not typed by the user. */
const injected = (t: string) => /^\s*<(environment_context|user_instructions|user_shell_command|turn_aborted|skill|[a-z_]+_context|INSTRUCTIONS)\b/.test(t) || /^# AGENTS\.md instructions/.test(t);

/** Code-mode `exec` calls wrap the real command in JS: `tools.exec_command({cmd:"…"})`. */
function execSummary(input: string): string {
  const m = input.match(/\bcmd\s*:\s*"((?:[^"\\]|\\.)*)"/) ?? input.match(/\bcmd\s*:\s*'((?:[^'\\]|\\.)*)'/);
  if (m) { try { return JSON.parse(`"${m[1].replace(/\\'/g, "'")}"`); } catch { return m[1]; } }
  const p = input.match(/\bpath\s*:\s*"((?:[^"\\]|\\.)*)"/);
  return p ? p[1] : input.split("\n")[0];
}

function argsOf(a: unknown): any {
  if (typeof a === "string") { try { return JSON.parse(a); } catch { return { input: a }; } }
  return a && typeof a === "object" ? a : {};
}

function callSummary(name: string, a: any): string {
  const cmd = Array.isArray(a.command) ? a.command.join(" ") : a.command ?? a.cmd;
  const pick = cmd ?? a.path ?? a.file_path ?? a.pattern ?? a.url ?? a.query ?? (typeof a.input === "string" ? a.input.split("\n")[0] : undefined);
  return typeof pick === "string" ? pick.split("\n")[0].slice(0, 200) : "";
}

/** One rollout line → chat items. response_items are the conversation; event_msgs only add errors and interrupts. */
export function parseCodexOne(o: any, items: Item[]) {
  const p = o.payload, ts = o.timestamp;
  if (!p) return;
  if (o.type === "event_msg") {
    if (p.type === "error" && p.message) items.push({ k: "result", id: "", text: clip(String(p.message), 600), error: true });
    else if (p.type === "turn_aborted") items.push({ k: "result", id: "", text: "Interrupted", error: true });
    return;
  }
  if (o.type !== "response_item") return;
  switch (p.type) {
    case "message": {
      const t = textOf(p.content).trim();
      if (!t) return;
      if (p.role === "user" && !injected(t)) items.push({ k: "user", text: t, ts });
      else if (p.role === "assistant") items.push({ k: "text", text: t, ts });
      return;
    }
    case "reasoning": {
      const t = (Array.isArray(p.summary) ? p.summary : []).map((s: any) => s?.text ?? "").filter(Boolean).join("\n").trim();
      if (t) items.push({ k: "thinking", text: clip(t, 4000), ts });
      return;
    }
    case "custom_tool_call": {
      const input = typeof p.input === "string" ? p.input : JSON.stringify(p.input ?? "");
      const name = p.name === "exec" ? "Bash" : String(p.name ?? "tool");
      items.push({ k: "tool", id: String(p.call_id ?? p.id), name, summary: (p.name === "exec" ? execSummary(input) : input.split("\n")[0]).slice(0, 200), detail: clip(input, 1500), ts });
      return;
    }
    case "function_call": case "local_shell_call": {
      const a = argsOf(p.arguments ?? p.action);
      const name = p.type === "local_shell_call" || p.name === "shell" || p.name === "exec_command" ? "Bash" : String(p.name ?? "tool");
      items.push({ k: "tool", id: String(p.call_id ?? p.id), name, summary: callSummary(name, a), detail: clip(JSON.stringify(a, null, 2), 1500), ts });
      return;
    }
    case "custom_tool_call_output": case "function_call_output": {
      const out = typeof p.output === "string" ? p.output : textOf(p.output) || textOf(p.output?.content) || JSON.stringify(p.output ?? "");
      const t = out.replace(/^Script completed\nWall time [^\n]*\nOutput:\n/, "").trim();
      const error = /^aborted by user/.test(t) || /\bexit_code=(?!0\b)\d+/.test(t);
      items.push({ k: "result", id: String(p.call_id ?? ""), text: clip(t, 1500), error });
      return;
    }
    case "web_search_call": {
      const q = p.action?.query ?? p.action?.url ?? "";
      items.push({ k: "tool", id: String(p.id ?? ""), name: "WebSearch", summary: String(q).slice(0, 200), detail: clip(JSON.stringify(p.action ?? {}, null, 2), 1500), ts });
      return;
    }
  }
}

/** Fast check used by parseLines: is this a rollout line worth parsing? */
export function isCodexChatLine(line: string): boolean {
  if (!line.startsWith('{"timestamp":"')) return false;
  const h = line.slice(0, 160);
  if (h.includes('"type":"response_item"')) return !h.includes('"payload":{"type":"additional_tools"');
  if (h.includes('"type":"event_msg"')) return h.includes('"payload":{"type":"error"') || h.includes('"payload":{"type":"turn_aborted"');
  return false;
}

// ───────── titles and the resume list ─────────
let indexCache: { mtime: number; names: Map<string, string> } | null = null;
/** Codex names threads itself (session_index.jsonl: {id, thread_name}); the newest entry per id wins. */
function threadNames(): Map<string, string> {
  const f = join(CODEX_HOME, "session_index.jsonl");
  let mtime = 0;
  try { mtime = statSync(f).mtimeMs; } catch { return new Map(); }
  if (indexCache?.mtime === mtime) return indexCache.names;
  const names = new Map<string, string>();
  try {
    for (const l of readFileSync(f, "utf8").split("\n")) {
      if (!l) continue;
      try { const o = JSON.parse(l); if (isId(o.id) && typeof o.thread_name === "string" && o.thread_name.trim()) names.set(o.id, o.thread_name.trim().slice(0, 80)); } catch {}
    }
  } catch {}
  indexCache = { mtime, names };
  return names;
}

const firstMsg = new Map<string, { size: number; title: string | null }>();
/** Codex's thread name, else the first message the user typed. */
export function codexTitle(path: string | null): string | null {
  if (!path) return null;
  const id = path.match(UUID)?.[0];
  const named = id ? threadNames().get(id) : undefined;
  if (named) return named;
  let size = 0;
  try { size = statSync(path).size; } catch { return null; }
  const c = firstMsg.get(path);
  if (c && (c.title || c.size === size)) return c.title;
  let title: string | null = null;
  try {
    for (const line of head(path, Math.min(size, 512 * 1024)).split("\n")) {
      if (!line.includes('"role":"user"') || !isCodexChatLine(line)) continue;
      const items: Item[] = [];
      try { parseCodexOne(JSON.parse(line), items); } catch { continue; }
      const u = items.find((i) => i.k === "user") as { text: string } | undefined;
      if (u) { title = u.text.replace(/\s+/g, " ").trim().slice(0, 80) || null; break; }
    }
  } catch {}
  firstMsg.set(path, { size, title });
  return title;
}

/** Past interactive Codex sessions for the "resume" list (headless `codex exec` runs are left out). */
export function recentCodexSessions(limit = 30): Recent[] {
  const out: Recent[] = [];
  for (const r of recentRollouts(30).sort((a, b) => b.mtime - a.mtime)) {
    if (out.length >= limit) break;
    const meta = rolloutMeta(r.path);
    if (!meta?.cwd || /exec/i.test(meta.originator)) continue;
    try { if (statSync(r.path).size < 1500) continue; } catch { continue; }
    const title = codexTitle(r.path);
    if (title) out.push({ sessionId: r.id, cwd: meta.cwd, title, mtime: r.mtime, path: r.path, kind: "codex" });
  }
  return out;
}

// ───────── models (new-session picker) ─────────
export const CODEX_EFFORTS = ["minimal", "low", "medium", "high", "xhigh"];
/** Models Codex knows (its own cache of the model list) and the configured default. */
export function codexCatalog() {
  const models: { slug: string; name: string }[] = [];
  try {
    const d = JSON.parse(readFileSync(join(CODEX_HOME, "models_cache.json"), "utf8"));
    for (const m of Array.isArray(d.models) ? d.models : []) {
      if (typeof m?.slug !== "string" || !/^[\w.:-]{1,80}$/.test(m.slug) || m.visibility === "hide" || /review/.test(m.slug)) continue;
      models.push({ slug: m.slug, name: typeof m.display_name === "string" ? m.display_name : m.slug });
    }
  } catch {}
  let defaultModel = "";
  try { defaultModel = readFileSync(join(CODEX_HOME, "config.toml"), "utf8").match(/^\s*model\s*=\s*"([^"]+)"/m)?.[1] ?? ""; } catch {}
  return { models, defaultModel, efforts: CODEX_EFFORTS };
}
