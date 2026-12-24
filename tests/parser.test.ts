import { test, expect, describe } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseLines, readTail } from "../src/claude";
import * as L from "./lines";

const parse = (...lines: string[]) => parseLines(lines.join("\n") + "\n").items;

describe("parseLines", () => {
  test("a <pasted_content> wrapper is removed so the delivered message matches the phone's pending bubble", () => {
    const w = '<pasted_content id="fd16">\n[Attached image: /x.png]\n\nlook\n</pasted_content id="fd16">';
    const items = parse(
      JSON.stringify({ type: "queue-operation", operation: "remove", content: w, reason: "absorbed_mid_turn" }),
      JSON.stringify({ parentUuid: "a", type: "attachment", attachment: { type: "queued_command", prompt: w } }),
    );
    expect(items.map((i: any) => [i.k, i.text])).toEqual([["unqueue", "[Attached image: /x.png]\n\nlook"], ["user", "[Attached image: /x.png]\n\nlook"]]);
  });

  test("thinking blocks (the terminal's \"summary\" lines) become collapsed thinking items; empty ones are skipped", () => {
    const items = parse(
      L.assistant([{ type: "thinking", thinking: "The build went through.\n\n", signature: "x" }]),
      L.assistant([{ type: "thinking", thinking: "", signature: "x" }]),
    );
    expect(items).toEqual([{ k: "thinking", text: "The build went through.", ts: expect.anything() }]);
  });

  test("a plan file Claude Code writes or edits is shown in full after its tool result; failed writes and other files are not", () => {
    const plan = "/home/u/.claude/plans/s1-drafts/plan-for-review.md";
    const items = parse(
      L.assistant([L.toolUse("w0", "Write", { file_path: plan, content: "# Old" })]),
      L.user([L.toolResult("w0", "<tool_use_error>File has not been read yet.</tool_use_error>", true)]),
      L.assistant([L.toolUse("w1", "Write", { file_path: plan, content: "# Plan\n\n- Ships\n" })]),
      L.user([L.toolResult("w1", "The file has been updated successfully.")], { toolUseResult: { type: "update", filePath: plan, content: "# Plan\n\n- Ships\n" } }),
      L.assistant([L.toolUse("e1", "Edit", { file_path: plan, old_string: "Ships", new_string: "Ships S, M, L" })]),
      L.user([L.toolResult("e1", "The file has been updated successfully.")], { toolUseResult: { filePath: plan, oldString: "Ships", newString: "Ships S, M, L", originalFile: "# Plan\n\n- Ships\n", structuredPatch: [] } }),
      L.assistant([L.toolUse("w2", "Write", { file_path: "/repo/notes.md", content: "x" })]),
      L.user([L.toolResult("w2", "ok")], { toolUseResult: { type: "create", filePath: "/repo/notes.md", content: "x" } }),
    );
    expect(items.filter((i: any) => i.k === "plan").map((i: any) => i.text)).toEqual(["# Plan\n\n- Ships", "# Plan\n\n- Ships S, M, L"]);
    expect(items.map((i: any) => i.k).slice(2, 5)).toEqual(["tool", "result", "plan"]);
  });

  test("user text, assistant text and tool calls", () => {
    const items = parse(
      L.user("Fix the login bug"),
      L.assistant([L.text("Looking at it."), L.toolUse("t1", "Bash", { command: "npm test\n--watch=false", description: "Run tests" })]),
      L.user([L.toolResult("t1", "12 passing")]),
    );
    expect(items.map((i) => i.k)).toEqual(["user", "text", "tool", "result"]);
    expect(items[2]).toMatchObject({ k: "tool", id: "t1", name: "Bash", summary: "Run tests" });
    expect(items[3]).toMatchObject({ k: "result", id: "t1", text: "12 passing", error: false });
  });

  test("tool summaries pick the meaningful input field", () => {
    const items = parse(L.assistant([
      L.toolUse("a", "Read", { file_path: "src/app.ts" }),
      L.toolUse("b", "Bash", { command: "ls -la\npwd" }),
      L.toolUse("c", "Grep", { pattern: "TODO" }),
    ]));
    expect(items.map((i: any) => i.summary)).toEqual(["src/app.ts", "ls -la", "TODO"]);
  });

  test("slash commands become command items; reminders and meta/notification lines are dropped", () => {
    const items = parse(
      L.user("<command-name>/compact</command-name><command-args>keep the plan</command-args>"),
      L.user("hello<system-reminder>internal</system-reminder>"),
      L.user("<system-reminder>only a reminder</system-reminder>"),
      L.user("caveat", { isMeta: true }),
      L.user("<task-notification><task-id>x</task-id></task-notification>"),
    );
    expect(items).toEqual([
      { k: "command", text: "/compact keep the plan", ts: expect.any(String) },
      { k: "user", text: "hello", ts: expect.any(String) },
    ]);
  });

  test("tool results: array content, images, errors and clipping", () => {
    const big = "y".repeat(5000);
    const items = parse(L.user([
      L.toolResult("a", [{ type: "text", text: "line" }, { type: "image", source: {} }]),
      L.toolResult("b", "boom", true),
      L.toolResult("c", big),
    ])) as any[];
    expect(items[0].text).toBe("line\n[image]");
    expect(items[1].error).toBe(true);
    expect(items[2].text.length).toBeLessThan(1600);
    expect(items[2].text).toContain("more chars");
  });

  test("messages from other sessions and subagents become peer items, not the user's own messages", () => {
    const at = (prompt: string, origin?: object) => JSON.stringify({ parentUuid: "a", type: "attachment", timestamp: "t", attachment: { type: "queued_command", prompt, isMeta: true, ...(origin ? { origin } : {}) } });
    const xs = '<cross-session-message from="uds:/run/user/1/cc-socks/1.sock" from-name="A &amp; B" from-mode="prompting">\nTake 219.\nI use 220.\n</cross-session-message>';
    const note = "[Subagent hand-back] The text below is the final report of a subagent. The report follows:";
    const report = `<agent-message from="abc">\n${note}\n  Done:\n  - one\n    - two\n</agent-message>`;
    const session = { k: "peer", from: "A & B", text: "Take 219.\nI use 220.", agent: false };
    expect(parse(
      at(xs, { kind: "peer", from: "uds:x", name: "A & B", body: "Take 219.\nI use 220." }), // while working
      L.user(`Another Claude session sent a message:\n${xs}\n\nThis came from another session, not your user.`, { isMeta: true, origin: { kind: "peer", name: "A & B", body: "Take 219.\nI use 220." } }), // while idle
      at(xs), // no origin: read from the wrapper
      at(report, { kind: "peer", senderTaskId: "abc", name: "Explore", body: `${note}\n  Done:\n  - one\n    - two`, handback: true, handbackReportText: "Done:\n- one\n  - two" }),
      at(report),
    ).map(({ ts, ...i }: any) => i)).toEqual([
      session, session, session,
      { k: "peer", from: "Explore", text: "Done:\n- one\n  - two", agent: true },
      { k: "peer", from: "", text: "Done:\n- one\n  - two", agent: true },
    ]);
  });

  test("compaction's summary is a card of its own, without the text addressed to Claude", () => {
    const t = "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\n<system-reminder>\nx\n</system-reminder>\n\nSummary:\n## 1. Request\n\nFix the tests.\n\nIf you need specific details from before compaction, read the transcript.\nContinue the conversation from where it left off.";
    const items = (c: unknown) => parse(L.user(c, { isCompactSummary: true, isVisibleInTranscriptOnly: true })).map(({ ts, ...i }: any) => i);
    expect(items(t)).toEqual([{ k: "compact", text: "## 1. Request\n\nFix the tests." }]);
    expect(items([L.text("Another wording")])).toEqual([{ k: "compact", text: "Another wording" }]);
  });

  test("other hidden lines stay hidden, and a message that only mentions the tag stays the user's", () => {
    expect(parse(L.user("meta", { isMeta: true }))).toEqual([]);
    expect(parse(L.user("why do I see <cross-session-message from=\"x\">?"))).toMatchObject([{ k: "user" }]);
  });

  test("SendMessage rows show the summary, else the message's first line", () => {
    const [a, b] = parse(L.assistant([L.toolUse("1", "SendMessage", { to: "x", summary: "Split the CPU", message: "long" }), L.toolUse("2", "SendMessage", { to: "x", message: "first\nsecond" })])) as any[];
    expect([a.summary, b.summary]).toEqual(["Split the CPU", "first"]);
  });

  test("queued messages: enqueue, removal and delivery", () => {
    const items = parse(
      L.queueOp("enqueue", "also add tests"),
      L.queueOp("enqueue", "<task-notification>internal</task-notification>"),
      L.queueOp("dequeue"),
      L.queuedAttachment("also add tests"),
    );
    expect(items).toEqual([
      { k: "queued", text: "also add tests", ts: expect.any(String) },
      { k: "unqueue", text: undefined, ts: expect.any(String) },
      { k: "user", text: "also add tests", ts: expect.any(String) },
    ]);
  });

  test("subagent (sidechain) lines only parse when asked", () => {
    const l = L.assistant([L.text("from a subagent")], { isSidechain: true });
    expect(parseLines(l).items).toEqual([]);
    expect(parseLines(l, undefined, true).items).toHaveLength(1);
  });

  test("title, bookkeeping lines and broken JSON", () => {
    const r = parseLines([L.aiTitle("Fix login"), L.apiRequest(), '{"parentUuid": broken', L.user("ok")].join("\n"));
    expect(r.title).toBe("Fix login");
    expect(r.items).toHaveLength(1);
  });

  test("byte offsets point at each item's line, including multi-byte text", () => {
    const lines = [L.user("café ☕"), L.user("second")];
    const base = 1000;
    const { items } = parseLines(lines.join("\n") + "\n", base) as any;
    expect(items[0].o).toBe(base);
    expect(items[1].o).toBe(base + Buffer.byteLength(lines[0]) + 1);
  });
});

describe("readTail", () => {
  test("returns the newest items and a start offset that resumes exactly", () => {
    const lines = Array.from({ length: 50 }, (_, i) => L.user(`message ${i}`));
    const file = join(process.env.AWAY_TEST_ROOT!, "tail.jsonl");
    const body = lines.join("\n") + "\n";
    writeFileSync(file, body);
    const r = readTail(file, Buffer.byteLength(body), 10);
    expect(r.items.map((i: any) => i.text)).toEqual(Array.from({ length: 10 }, (_, i) => `message ${40 + i}`));
    // Everything before `start` is exactly the first 40 lines.
    expect(parseLines(body.slice(0, r.start)).items).toHaveLength(40);
  });
});
