// The tmux wrapper, against a throwaway tmux server.
import { test, expect, describe, afterAll } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";

const SOCK = `away-tmuxtest-${process.pid}`;

describe.skipIf(!Bun.which("tmux"))("tmux wrapper", () => {
  afterAll(() => {
    Bun.spawnSync(["tmux", "-L", SOCK, "kill-server"]);
    rmSync(join(process.env.TMUX_TMPDIR || "/tmp", `tmux-${process.getuid!()}`, SOCK), { force: true });
  });

  test("output keeps tabs and non-ASCII text without a UTF-8 locale", async () => {
    const src = `import { tmux, capture } from ${JSON.stringify(join(import.meta.dir, "../src/tmux.ts"))};
      await tmux(${JSON.stringify(SOCK)}, ["new-session", "-d", "-s", "cc-app", "--", "sh", "-c", "printf '❯ 1. Sí\\\\n'; sleep 30"]);
      const list = (await tmux(${JSON.stringify(SOCK)}, ["list-panes", "-a", "-F", "#{session_name}\\t#{pane_id}"])).out;
      let screen = "";
      for (let i = 0; i < 40 && !screen.trim(); i++) { screen = (await capture(${JSON.stringify(SOCK)}, "cc-app")) ?? ""; await Bun.sleep(50); }
      console.log(JSON.stringify({ list, screen: screen.trim() }));`;
    const env: Record<string, string> = { ...process.env as any, LC_ALL: "C" };
    delete env.TMUX; // inside tmux it assumes UTF-8 whatever the locale
    const p = Bun.spawn(["bun", "-e", src], { env, stdout: "pipe", stderr: "inherit" });
    const r = JSON.parse(await new Response(p.stdout).text());
    expect(r.list).toMatch(/^cc-app\t%\d+\n$/);
    expect(r.screen).toBe("❯ 1. Sí");
  });
});
