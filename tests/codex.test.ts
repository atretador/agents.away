import { test, expect, describe } from "bun:test";
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseLines, transcriptPath } from "../src/claude";
import { detectPrompt } from "../src/tmux";
import { codexState, codexTitle, codexTranscript, recentCodexSessions, firstPositional, isCodexChatLine, CODEX_HOME, CODEX_SESSIONS_DIR } from "../src/codex";

// Codex rollout lines ($CODEX_HOME/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl), shaped like codex-cli 0.177.
let ord = 0;
const line = (type: string, payload: object) => JSON.stringify({ timestamp: "2026-12-14T00:12:34.147Z", ordinal: ord++, type, payload });
const meta = (id: string, cwd: string, originator = "codex-tui") =>
  line("session_meta", { account_scoped: true, base_instructions: { text: "You are Codex…" }, cli_version: "0.177.4", cwd, id, originator, session_id: id, source: "cli" });
const item = (payload: object) => line("response_item", payload);
const ev = (payload: object) => line("event_msg", payload);
const user = (text: string) => item({ type: "message", role: "user", content: [{ type: "input_text", text }] });
const assistant = (text: string, phase = "final_answer") => item({ type: "message", role: "assistant", status: "completed", phase, content: [{ type: "output_text", text, annotations: [] }] });

const ID = "01a271e4-6651-79a3-b22d-416c081b8c14";

const turn = [
  meta(ID, "/work/app"),
  ev({ type: "task_started", turn_id: "t1" }),
  item({ type: "additional_tools", role: "developer", tools: [] }),
  item({ type: "message", role: "developer", content: [{ type: "input_text", text: "You are Codex, an agent…" }] }),
  user("<environment_context>\n  <cwd>/work/app</cwd>\n</environment_context>"),
  line("turn_context", { turn_id: "t1", cwd: "/work/app", approval_policy: "on-request", model: "gpt-6-luna", effort: "high" }),
  user("Run the shell command: touch b.txt"),
  ev({ type: "item_completed", item: { type: "UserMessage", content: [{ type: "text", text: "Run the shell command: touch b.txt" }] } }),
  assistant("I’ll run `touch b.txt` in the workspace.", "commentary"),
  item({ type: "reasoning", summary: [{ type: "summary_text", text: "Check the sandbox" }], encrypted_content: "gAAA" }),
  item({ type: "custom_tool_call", status: "completed", call_id: "call_1", name: "exec", input: 'const r = await tools.exec_command({cmd:"touch b.txt"});\ntext(r.output);\ntext(`exit_code=${r.exit_code}`);\n' }),
  item({ type: "custom_tool_call_output", call_id: "call_1", output: [{ type: "input_text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" }, { type: "input_text", text: "touch: cannot touch 'b.txt': Read-only file system\n" }, { type: "input_text", text: "exit_code=1" }] }),
  item({ type: "function_call", call_id: "call_2", name: "shell", arguments: JSON.stringify({ command: ["bash", "-lc", "ls -la"] }) }),
  item({ type: "function_call_output", call_id: "call_2", output: "a.txt\n" }),
  item({ type: "web_search_call", id: "ws_1", action: { type: "search", query: "golang release notes" } }),
  ev({ type: "token_count", info: { last_token_usage: { input_tokens: 11910, output_tokens: 7, total_tokens: 11917 }, model_context_window: 258400 } }),
  assistant("`touch b.txt` failed because the workspace is mounted read-only."),
  ev({ type: "task_complete", turn_id: "t1", last_agent_message: "…" }),
];

describe("codex", () => {
  test("chat items from a rollout: injected context and bookkeeping are left out", () => {
    const { items } = parseLines(turn.join("\n"));
    expect(items.map((i) => i.k)).toEqual(["user", "text", "thinking", "tool", "result", "tool", "result", "tool", "text"]);
    expect(items[0]).toMatchObject({ k: "user", text: "Run the shell command: touch b.txt" });
    expect(items[3]).toMatchObject({ k: "tool", id: "call_1", name: "Bash", summary: "touch b.txt" }); // code-mode exec unwrapped
    expect(items[4]).toMatchObject({ k: "result", id: "call_1", error: true });
    expect((items[4] as any).text).toStartWith("touch: cannot touch"); // the "Script completed" preamble is dropped
    expect(items[5]).toMatchObject({ k: "tool", id: "call_2", name: "Bash", summary: "bash -lc ls -la" });
    expect(items[6]).toMatchObject({ k: "result", id: "call_2", text: "a.txt", error: false });
    expect(items[7]).toMatchObject({ k: "tool", name: "WebSearch", summary: "golang release notes" });
  });

  test("interrupts and errors show, byte offsets let the phone resume", () => {
    const a = user("hi"), b = ev({ type: "turn_aborted", reason: "interrupted" }), c = ev({ type: "error", message: "model not supported" });
    const { items } = parseLines([a, b, c].join("\n") + "\n", 50);
    expect(items[0]).toMatchObject({ k: "user", o: 50 });
    expect(items[1]).toMatchObject({ k: "result", error: true, text: "Interrupted" });
    expect(items[2]).toMatchObject({ k: "result", error: true, text: "model not supported", o: 50 + Buffer.byteLength(a) + Buffer.byteLength(b) + 2 });
    expect(isCodexChatLine(item({ type: "additional_tools", tools: [] }))).toBe(false);
    expect(isCodexChatLine(ev({ type: "token_count" }))).toBe(false);
  });

  test("transcript lookup, busy state, model, context and titles", () => {
    const dir = join(CODEX_SESSIONS_DIR, "2026", "12", "13");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `rollout-2026-12-13T21-12-03-${ID}.jsonl`);
    writeFileSync(f, turn.join("\n") + "\n");
    expect(codexTranscript(ID)).toBe(f);
    expect(transcriptPath(ID)).toBe(f);
    expect(codexTranscript("6c1d2c55-1111-4222-8333-444455556666")).toBeNull(); // a Claude (v4) id is never looked up
    const st = codexState(f)!;
    expect(st).toMatchObject({ busy: false, model: "gpt-6-luna", effort: "high" });
    expect(st.context).toMatchObject({ tokens: 11917, size: 258400, pct: 5 });
    expect(codexTitle(f)).toBe("Run the shell command: touch b.txt");
    writeFileSync(join(CODEX_HOME, "session_index.jsonl"), JSON.stringify({ id: ID, thread_name: "Create b.txt", updated_at: "x" }) + "\n");
    expect(codexTitle(f)).toBe("Create b.txt"); // Codex's own thread name wins
    // A turn that has started but not finished is "busy".
    writeFileSync(f, turn.join("\n") + "\n" + ev({ type: "task_started", turn_id: "t2" }) + "\n" + user("next") + "\n");
    expect(codexState(f)!.busy).toBe(true);
    // Headless `codex exec` runs stay out of the resume list.
    const ex = "01a271e5-0000-7000-8000-000000000002";
    writeFileSync(join(dir, `rollout-2026-12-13T21-20-00-${ex}.jsonl`), [meta(ex, "/work/app", "codex_exec"), ...turn.slice(1)].join("\n") + "\n");
    expect(recentCodexSessions().map((r) => r.sessionId)).toEqual([ID]);
    expect(recentCodexSessions()[0]).toMatchObject({ kind: "codex", cwd: "/work/app", title: "Create b.txt" });
  });

  test("command lines: options with values aren't subcommands", () => {
    expect(firstPositional(["codex"])).toBeUndefined();
    expect(firstPositional(["codex", "-m", "exec", "hello"])).toBe("hello");
    expect(firstPositional(["codex", "--full-auto", "exec", "x"])).toBe("exec");
    expect(firstPositional(["codex", "-c", "a=1", "resume", "id"])).toBe("resume");
    expect(firstPositional(["codex", "--", "-not-an-option"])).toBe("-not-an-option");
  });

  test("the approval menu is a prompt card (› cursor, wrapped option)", () => {
    const screen = [
      "› Run this exact shell command: touch /tmp/outside.txt",
      "• I’ll run the exact command with an escalation request because the workspace sandbox is read-only.",
      "    ▸ Running touch /tmp/outside.txt",
      "",
      "  Would you like to run the following command?",
      "",
      "  Environment: local",
      "  Reason: Do you want to allow creating /tmp/outside.txt outside the read-only sandbox?",
      "",
      "  $ touch /tmp/outside.txt",
      "",
      "› 1. Yes, proceed (y)",
      "  2. Yes, and don't ask again for commands that start with `touch /home/demo/projects/shop/build/output/",
      "     outside-cx.txt` (p)",
      "  3. No, and tell Codex what to do differently (esc)",
      "",
      "  Press enter to confirm or esc to cancel",
    ].join("\n");
    const p = detectPrompt(screen)!;
    expect(p).not.toBeNull();
    expect(p.question).toBe("Would you like to run the following command?");
    expect(p.context.join("\n")).toContain("$ touch /tmp/outside.txt");
    expect(p.selected).toBe(1);
    expect(p.options.map((o) => o.n)).toEqual([1, 2, 3]);
    expect(p.options[0].label).toBe("Yes, proceed (y)");
    expect(p.options[1].label).toContain("outside-cx.txt");
    // The idle composer is not a menu.
    expect(detectPrompt("──────\n› Ask Codex to do anything\n──────\n  GPT-6-Luna default · /work/app\n  ← for agents · ? for shortcuts")).toBeNull();
  });
});

describe("agents-away hooks: Codex", () => {
  const CLI = join(import.meta.dir, "../bin/agents-away");
  test("install writes hooks.json next to other hooks, uninstall removes only ours", () => {
    const h = mkdtempSync(join(process.env.AWAY_TEST_ROOT!, "home-"));
    mkdirSync(join(h, ".claude")); mkdirSync(join(h, ".codex"));
    const file = join(h, ".codex/hooks.json");
    writeFileSync(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send done" }] }] } }));
    const run = (...a: string[]) => Bun.spawnSync(["bun", CLI, "hooks", ...a], { env: { ...process.env, HOME: h } });
    expect(run("install").exitCode).toBe(0);
    const cfg = JSON.parse(readFileSync(file, "utf8"));
    for (const e of ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop"])
      expect(cfg.hooks[e].flatMap((m: any) => m.hooks).filter((x: any) => x.command.endsWith("agents-away hook"))).toHaveLength(1);
    expect(cfg.hooks.Stop.flatMap((m: any) => m.hooks.map((x: any) => x.command))).toContain("notify-send done");
    expect(run("status").stdout.toString()).toContain("Codex hooks are installed");
    run("install");
    expect(JSON.parse(readFileSync(file, "utf8")).hooks.Stop).toHaveLength(2); // still one of ours
    expect(run("uninstall").exitCode).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send done" }] }] } });
    expect(existsSync(file)).toBe(true);
  });
});
