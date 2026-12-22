import { test, expect, describe } from "bun:test";
import { describeTool, editDiff, onToolHook, toolForScreen, toolLine } from "../src/approval";
import { detectPrompt } from "../src/tmux";

const pre = (sid: string, id: string, tool_name: string, tool_input: any) => onToolHook(sid, { hook_event_name: "PreToolUse", tool_use_id: id, tool_name, tool_input, cwd: "/w/app" });

describe("describeTool", () => {
  test("plan → markdown, command → code, edit → diff with relative path", () => {
    expect(describeTool("ExitPlanMode", { plan: "## Do it\n- a" })).toMatchObject({ title: "Plan", md: "## Do it\n- a" });
    expect(describeTool("Bash", { command: "npm test", description: "Run tests" })).toMatchObject({ code: "npm test", desc: "Run tests" });
    const e = describeTool("Edit", { file_path: "/w/app/src/a.ts", old_string: "a\nb\nc", new_string: "a\nB\nc" }, "/w/app");
    expect(e.path).toBe("src/a.ts");
    expect(e.diff).toEqual([{ t: " ", s: "a" }, { t: "-", s: "b" }, { t: "+", s: "B" }, { t: " ", s: "c" }]);
  });
  test("unknown and MCP tools → labelled fields", () => {
    const v = describeTool("mcp__github__create_issue", { title: "Bug", labels: ["x"] });
    expect(v.title).toBe("create_issue (github)");
    expect(v.fields?.[0]).toEqual(["title", "Bug"]);
  });
  test("huge diffs are clipped", () => {
    const v = describeTool("Write", { file_path: "/x", content: "y".repeat(10_000) });
    expect(v.code!.length).toBeLessThan(4100);
    expect(describeTool("Edit", { file_path: "/x", old_string: "", new_string: Array(500).fill("l").join("\n") }).clipped).toBe(true);
  });
  test("one-line summaries", () => {
    expect(toolLine(describeTool("ExitPlanMode", { plan: "## Cache listings\nstuff" }))).toBe("Plan ready: Cache listings");
    expect(toolLine(describeTool("Bash", { command: "rm -rf build\necho hi" }))).toBe("Run: rm -rf build");
  });
});

describe("matching the prompt on screen", () => {
  test("picks the tool call the screen shows; finished ones drop out", () => {
    pre("m1", "t1", "Bash", { command: "npm run build" });
    pre("m1", "t2", "Edit", { file_path: "/w/app/src/server.ts", old_string: "a", new_string: "b" });
    expect(toolForScreen("m1", "Edit file\n src/server.ts\n Do you want to make this edit to server.ts?")?.name).toBe("Edit");
    expect(toolForScreen("m1", "Bash command\n   npm run   build\n Do you want to proceed?")?.name).toBe("Bash");
    onToolHook("m1", { hook_event_name: "PostToolUse", tool_use_id: "t1" });
    expect(toolForScreen("m1", "Bash command\n npm run build\n Do you want to proceed?")).toBeNull();
  });
  test("no match → null (the card falls back to the screen text)", () => {
    pre("m2", "t1", "Bash", { command: "ls" });
    expect(toolForScreen("m2", "Edit file\n other.ts\n Do you want to make this edit?")).toBeNull();
    onToolHook("m2", { hook_event_name: "Stop" });
    expect(toolForScreen("m2", "ls")).toBeNull();
  });
});

describe("a command too long for the screen", () => {
  const body = Array.from({ length: 500 }, (_, i) => `    line ${i} = compute(${i})`).join("\n");
  const cmd = (dir: string, tail = "") => `cat > a.py <<'E'\n${body}\nE\nR=/tmp/${dir}; rm -f $R/*\nfor v in match quarter; do blender -b --python tools/make.py -- shot $R/$v.png > $R/$v.log 2>&1 & done; wait${tail}`;
  // The last lines only, boxed and wrapped mid-command, as Claude Code draws them.
  const screenOf = (c: string) => {
    const rows = c.split("\n").slice(-6).flatMap((l) => l.match(/.{1,60}/g) ?? [""]).map((l) => " │ " + l);
    return `${rows.join("\n")}\n${"╌".repeat(60)}\n\n │ Dangerous rm operation on possibly-empty variable path: $R/*\n ⚠ Claude Code will automatically block this request in 0:25, to avoid\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n ↑ 522 more lines`;
  };
  test("is found by its end and shown whole", () => {
    pre("l1", "t1", "Bash", { command: cmd("one") });
    pre("l1", "t2", "Bash", { command: cmd("two") }); // same start, same last line
    expect(toolForScreen("l1", screenOf(cmd("one")))?.code).toBe(cmd("one"));
    expect(toolForScreen("l1", screenOf(cmd("two")))?.code).toBe(cmd("two"));
  });
  test("two commands that look the same on screen → null, never a guess", () => {
    pre("l2", "t1", "Bash", { command: "echo a\n" + cmd("x") });
    pre("l2", "t2", "Bash", { command: "echo b\n" + cmd("x") });
    expect(toolForScreen("l2", screenOf(cmd("x")))).toBeNull();
  });
  test("the warning under the command is kept as notes", () => {
    expect(detectPrompt(screenOf(cmd("one")))!.notes).toEqual(["Dangerous rm operation on possibly-empty variable path: $R/*", "⚠ Claude Code will automatically block this request soon, to avoid"]);
  });
  test("a gigantic one keeps its start and end and says so", () => {
    const v = describeTool("Bash", { command: "start " + "x".repeat(90_000) + " rm -rf end" });
    expect(v.clipped).toBe(true);
    expect(v.code!.startsWith("start ") && v.code!.endsWith("rm -rf end")).toBe(true);
    expect(v.code!.length).toBeLessThan(41_000);
  });
});

test("editDiff keeps two context lines", () => {
  const d = editDiff("1\n2\n3\n4\nx\n5\n6\n7", "1\n2\n3\n4\ny\n5\n6\n7")!;
  expect(d.map((l) => l.t + l.s)).toEqual([" 3", " 4", "-x", "+y", " 5", " 6"]);
});

import { describeOcTool } from "../src/approval";
test("OpenCode tools map onto the same views", () => {
  expect(describeOcTool("shell", { command: "npm test" })).toMatchObject({ name: "shell", title: "Run a command", code: "npm test" });
  expect(toolLine(describeOcTool("bash", { command: "ls -la" }))).toBe("Run: ls -la");
  const e = describeOcTool("edit", { path: "/w/a.ts", oldString: "x", newString: "y" }, "/w");
  expect(e).toMatchObject({ title: "Edit", path: "a.ts" });
  expect(e.diff).toEqual([{ t: "-", s: "x" }, { t: "+", s: "y" }]);
  expect(describeOcTool("write", { path: "/w/b.md", content: "# hi" }, "/w")).toMatchObject({ title: "Write file", path: "b.md", code: "# hi" });
  expect(describeOcTool("execute", { code: "print(1)" })).toMatchObject({ title: "Run code", code: "print(1)" });
});
