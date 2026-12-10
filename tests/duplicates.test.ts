import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_DIR } from "../src/config";
import { assignSessionIds, aliasSession, canonicalSession, pruneSessionAliases, transcriptPath } from "../src/claude";

const proc = (sessionId: string, pid: number, startedAt: number) => ({ sessionId, pid, startedAt });

test("duplicate session ids: the earliest process keeps the id, later ones get <id>-<pid>", () => {
  const a = "11111111-2222-3333-4444-555555555555";
  const procs = [proc(a, 200, 20), proc("other-1", 300, 30), proc(a, 100, 10), proc(a, 400, 20)];
  // input order doesn't matter: startedAt (then pid) decides
  expect(assignSessionIds(procs)).toEqual([`${a}-200`, "other-1", a, `${a}-400`]);
});

test("unique session ids pass through, missing ids stay empty", () => {
  expect(assignSessionIds([proc("a-1", 1, 1), proc("", 2, 2), proc("b-2", 3, 3)])).toEqual(["a-1", "", "b-2"]);
});

test("a duplicate id never collides with a real session id and fits the 128-char id limit", () => {
  const long = "x".repeat(128);
  const ids = assignSessionIds([proc(long, 1, 1), proc(long, 22222, 2), proc(`${long.slice(0, 122)}-22222`, 9, 3)]);
  expect(ids[0]).toBe(long);
  expect(ids[1].length).toBeLessThanOrEqual(128);
  expect(ids[1]).toBe(`${"x".repeat(120)}-22222-2`); // the plain <id>-<pid> form is that third session's real id
  expect(new Set(ids).size).toBe(3);
});

test("an alias resolves to the shared transcript, and pruning forgets dead aliases", () => {
  const id = "019f5555-6666-7777-8888-999999999999";
  const dir = join(CLAUDE_DIR, "projects", "-work-app");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  writeFileSync(file, "{}\n");
  const alias = `${id}-4242`;
  aliasSession(alias, id);
  expect(canonicalSession(alias)).toBe(id);
  expect(transcriptPath(alias, "/work/app")).toBe(file);
  expect(transcriptPath(id, "/work/app")).toBe(file);
  pruneSessionAliases(new Set([alias]));
  expect(canonicalSession(alias)).toBe(id);
  pruneSessionAliases(new Set());
  expect(canonicalSession(alias)).toBe(alias);
});
