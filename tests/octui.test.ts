import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { TMUX_SOCKET } from "../src/config";
import { closeIdleViewers, isViewer, openViewer, viewerName, viewerPane } from "../src/octui";
import { sessionExists, tmux } from "../src/tmux";

// Never the installed service's tmux server (tests/setup.ts), and only where tmux exists.
describe.skipIf(!Bun.which("tmux") || TMUX_SOCKET === "agents-away")("OpenCode screens for the Terminal tab", () => {
  let started = 0;
  const start = async (id: string) => { started++; await tmux(TMUX_SOCKET, ["new-session", "-d", "-s", viewerName(id), "sleep 60"]); };
  beforeAll(async () => { await tmux(TMUX_SOCKET, ["new-session", "-d", "-s", "other", "sleep 60"]); });
  afterAll(async () => { await tmux(TMUX_SOCKET, ["kill-server"]); rmSync(`/tmp/tmux-${process.getuid!()}/${TMUX_SOCKET}`, { force: true }); });

  test("one viewer per session, closed when nobody looks any more; other sessions are left alone", async () => {
    await Promise.all([openViewer("ses_a", "/", start), openViewer("ses_a", "/", start)]);
    await openViewer("ses_a", "/", start);
    expect(started).toBe(1);
    expect(await sessionExists(viewerName("ses_a"))).toBe(true);
    expect((await tmux(TMUX_SOCKET, ["list-panes", "-t", viewerPane("ses_a")])).out.trim().split("\n")).toHaveLength(1);
    await closeIdleViewers();
    expect(await sessionExists(viewerName("ses_a"))).toBe(true);
    await closeIdleViewers(Date.now() + 61_000);
    expect(await sessionExists(viewerName("ses_a"))).toBe(false);
    expect(await sessionExists("other")).toBe(true);
  });

  test("a viewer left by an earlier run of the server is closed", async () => {
    await tmux(TMUX_SOCKET, ["new-session", "-d", "-s", viewerName("ses_old"), "sleep 60"]);
    await closeIdleViewers();
    expect(await sessionExists(viewerName("ses_old"))).toBe(false);
  });

  test("viewers are told apart from the user's sessions", () => {
    expect([isViewer(viewerName("ses_a")), isViewer("cc-site"), isViewer("cx-ocview")]).toEqual([true, false, false]);
  });
});
