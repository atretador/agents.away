import { afterEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_DIR } from "../src/config";
import { listClaudeProcs } from "../src/claude";

// Two pids that are alive while the test runs.
const PANE = process.pid, BG = process.ppid;
const OLD = "30d51c8f-0000-4000-8000-000000000001", NEW = "99f1b511-0000-4000-8000-000000000002";
const sess = join(CLAUDE_DIR, "sessions"), jobs = join(CLAUDE_DIR, "jobs");
const write = (pid: number, d: object) => { mkdirSync(sess, { recursive: true }); writeFileSync(join(sess, `${pid}.json`), JSON.stringify({ pid, cwd: "/work/app", ...d })); };
const pane = (d: object = {}) => write(PANE, { sessionId: OLD, kind: "interactive", name: "Old", status: "idle", startedAt: 10, statusUpdatedAt: 11, ...d });
const bg = () => write(BG, { sessionId: NEW, kind: "bg", jobId: "99f1b511", name: "New", status: "busy", startedAt: 20, statusUpdatedAt: 21 });

afterEach(() => { for (const d of [sess, jobs]) rmSync(d, { recursive: true, force: true }); });

test("a terminal showing a background job is listed with the job's conversation and status", async () => {
  pane({ parkedJobId: "99f1b511" }); bg();
  const l = await listClaudeProcs();
  expect(l).toHaveLength(1);
  expect(l[0]).toMatchObject({ pid: PANE, sessionId: NEW, name: "New", status: "busy", startedAt: 10, statusUpdatedAt: 21 });
});

test("once the job's process has exited, its state file still names the conversation", async () => {
  pane({ parkedJobId: "99f1b511" });
  mkdirSync(join(jobs, "99f1b511"), { recursive: true });
  writeFileSync(join(jobs, "99f1b511", "state.json"), JSON.stringify({ sessionId: NEW, cwd: "/work/app", name: "New" }));
  expect((await listClaudeProcs())[0]).toMatchObject({ pid: PANE, sessionId: NEW, status: "idle" });
});

test("an unknown job or an unrelated background process leaves the terminal's own session", async () => {
  pane({ parkedJobId: "../../x" }); bg();
  expect((await listClaudeProcs()).map((p) => p.sessionId)).toEqual([OLD]);
  pane({ parkedJobId: "deadbeef" });
  expect((await listClaudeProcs()).map((p) => p.sessionId)).toEqual([OLD]);
  pane();
  expect((await listClaudeProcs()).map((p) => p.sessionId)).toEqual([OLD]);
});
