// `agents-away attach`: run the real CLI against a throwaway tmux server and a stand-in local API.
import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "../bin/agents-away");
const SOCK = `away-attachtest-${process.pid}`;
const tmux = (...args: string[]) => Bun.spawnSync(["tmux", "-L", SOCK, "-f", "/dev/null", ...args]).stdout.toString().trim();

/** The picker's output; the answer names no session, so nothing gets attached. */
async function picker(port: number, extra: Record<string, string> = {}) {
  const env: Record<string, string> = { ...process.env as any, AWAY_TMUX_SOCKET: SOCK, AWAY_LOCAL_PORT: String(port), ...extra };
  delete env.TMUX;
  const p = Bun.spawn(["bun", CLI, "attach"], { env, stdin: new TextEncoder().encode("99\n"), stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  expect(await p.exited).toBe(1);
  expect(err).toContain("No such session");
  return out.split("\n").filter((l) => /^\s+\d+\) /.test(l));
}

describe.skipIf(!Bun.which("tmux"))("agents-away attach", () => {
  let api: ReturnType<typeof Bun.serve>;
  let sessions: object[] = [];
  beforeAll(() => {
    for (const n of ["cc-app", "cc-app-2", "cc-other", "ocview-x"]) tmux("new-session", "-d", "-s", n, "-c", "/", "--", "sleep", "60");
    api = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ sessions, subscribers: 0 }) });
  });
  afterAll(() => {
    api?.stop(true);
    tmux("kill-server");
    rmSync(join(process.env.TMUX_TMPDIR || "/tmp", `tmux-${process.getuid!()}`, SOCK), { force: true });
  });

  test("the picker shows the name the phone shows", async () => {
    const pane = (s: string) => tmux("list-panes", "-t", `=${s}`, "-F", "#{pane_id}");
    const at = (session: string, socket = SOCK) => ({ socket, session, pane: pane(session) });
    sessions = [
      { name: "app", title: "Fix the\n\x1b[31mlogin form", tmux: at("cc-app") },
      { name: "app", title: "Untouched title", customName: "修正 login", tmux: at("cc-app-2") },
      { name: "other", title: "Another tmux server", tmux: at("cc-other", "default") },
      { name: "No terminal", title: "No terminal", tmux: null },
    ];
    const rows = await picker(api.port!);
    expect(rows).toHaveLength(3); // not the phone's OpenCode view
    expect(rows[0]).toMatch(/1\) cc-app +Fix the \[31mlogin form +\/$/);
    expect(rows[1]).toMatch(/2\) cc-app-2 +修正 login +\/$/);
    expect(rows[2]).toMatch(/3\) cc-other +\/$/);
    expect(new Set(rows.map((r) => Bun.stringWidth(r))).size).toBe(1); // folders line up
  });

  test("a long name is cut to fit", async () => {
    sessions = [{ name: "app", title: "word ".repeat(60), tmux: { socket: SOCK, session: "cc-app", pane: "%999" } }];
    const [row] = await picker(api.port!);
    expect(row).toMatch(/cc-app +word word .*… +\/$/);
    expect(Bun.stringWidth(row)).toBeLessThanOrEqual(120);
  });

  test("works without a UTF-8 locale", async () => {
    sessions = [];
    expect((await picker(api.port!, { LC_ALL: "C" })).map((r) => r.trim().split(/\s+/)[1])).toEqual(["cc-app", "cc-app-2", "cc-other"]);
  });

  test("still lists the sessions when the server isn't running", async () => {
    const gone = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
    const port = gone.port!;
    gone.stop(true);
    expect((await picker(port)).map((r) => r.trim().split(/\s+/))).toEqual([["1)", "cc-app", "/"], ["2)", "cc-app-2", "/"], ["3)", "cc-other", "/"]]);
  });
});
