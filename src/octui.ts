// The Terminal tab of an OpenCode session: OpenCode's own screen, like the other agents' tabs. OpenCode's TUI is a
// client of its background server, so a second one can show any session: while a phone looks at the tab, one runs in
// a hidden tmux session here ("ocview-<session id>"), and it's closed once nobody has looked for a while. The
// session itself lives in the server and never notices.
import { existsSync } from "node:fs";
import { HOME, TMUX_SOCKET } from "./config";
import { newSession, sessionExists, tmux } from "./tmux";

const PREFIX = "ocview-";
const IDLE_MS = 60_000;
/** Fits a phone between the header and the message box; OpenCode lays itself out for it (no sidebar). */
export const VIEW_COLS = 60, VIEW_ROWS = 40;

export const isViewer = (tmuxSession: string) => tmuxSession.startsWith(PREFIX);
export const viewerName = (id: string) => PREFIX + id;
/** tmux target of a session's viewer (its only pane). */
export const viewerPane = (id: string) => `=${viewerName(id)}:`;

const usedAt = new Map<string, number>(); // session id → last time a phone looked at or typed into its viewer
const starting = new Map<string, Promise<void>>();

async function startOpenCode(id: string, cwd: string) {
  if (!Bun.which("opencode")) throw new Error("The opencode command isn't on this PC's PATH");
  await newSession(existsSync(cwd) ? cwd : HOME, viewerName(id), ["--session", id], "opencode", [VIEW_COLS, VIEW_ROWS]);
}

/** Make sure the viewer runs. Resolves once its tmux session exists; OpenCode draws a moment later.
 *  `start` creates that session (the tests have no OpenCode). */
export function openViewer(id: string, cwd: string, start = startOpenCode): Promise<void> {
  usedAt.set(id, Date.now());
  let p = starting.get(id);
  if (!p) {
    p = (async () => {
      if (!(await sessionExists(viewerName(id)))) await start(id, cwd);
    })().finally(() => starting.delete(id));
    starting.set(id, p);
  }
  return p;
}

/** Close viewers nobody looks at, including ones a previous run of the server left behind. */
export async function closeIdleViewers(now = Date.now()) {
  const r = await tmux(TMUX_SOCKET, ["list-sessions", "-F", "#{session_name}\t#{session_attached}"]);
  if (!r.ok) return;
  for (const line of r.out.split("\n")) {
    const [name, attached] = line.split("\t");
    if (!name || !isViewer(name) || attached !== "0") continue; // someone opened it on the PC
    const id = name.slice(PREFIX.length);
    if (starting.has(id) || now - (usedAt.get(id) ?? 0) < IDLE_MS) continue;
    usedAt.delete(id);
    await tmux(TMUX_SOCKET, ["kill-session", "-t", "=" + name]);
  }
}
