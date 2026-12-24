import { test, expect } from "bun:test";
import { pickAgent, switchableAgents, toItems } from "../src/opencode";

const asst = (content: any[], completed = true) => ({ type: "assistant", time: { created: 1, completed: completed ? 2 : undefined }, content });

test("reasoning parts become collapsed thinking items once finished", () => {
  const items = toItems([asst([{ type: "reasoning", text: "  Let me check the tests.  ", time: { created: 1, completed: 2 } }, { type: "text", text: "Done." }])]);
  expect(items.map((i: any) => [i.k, i.text])).toEqual([["thinking", "Let me check the tests."], ["text", "Done."]]);
});

test("streaming or empty (encrypted) reasoning is skipped", () => {
  expect(toItems([asst([{ type: "reasoning", text: "half a thou", time: { created: 1 } }], false)])).toEqual([]);
  expect(toItems([asst([{ type: "reasoning", text: "", time: { created: 1, completed: 2 } }])])).toEqual([]);
});

test("switchable modes are the visible primary and all agents (build, plan, custom primaries)", () => {
  const list = [
    { id: "build", name: "Build", mode: "primary", hidden: false, description: "Writes code" },
    { id: "plan", name: "Plan", mode: "primary", hidden: false, description: "Read-only" },
    { id: "reviewer", name: "Reviewer", mode: "all", hidden: false },
    { id: "title", name: "Title", mode: "primary", hidden: true, description: null },
    { id: "explore", name: "Explore", mode: "subagent", hidden: false, description: "Subagent only" },
    { name: "bare", mode: "primary", hidden: false },
    { id: "build", name: "Build again", mode: "primary", hidden: false },
    { mode: "primary", hidden: false },
  ];
  expect(switchableAgents(list)).toEqual([
    { id: "build", name: "Build", description: "Writes code" },
    { id: "plan", name: "Plan", description: "Read-only" },
    { id: "reviewer", name: "Reviewer", description: "" },
    { id: "bare", name: "bare", description: "" },
  ]);
});

test("a session's effective agent comes from its newest message that carries one", () => {
  // Newest first, as the API returns them: an agent-switched marker beats the last assistant turn.
  expect(pickAgent([{ type: "agent-switched", agent: "plan" }, { type: "assistant", agent: "build" }])).toBe("plan");
  expect(pickAgent([{ type: "idle" }, { type: "assistant", agent: "build" }])).toBe("build");
  expect(pickAgent([{ type: "user" }])).toBeNull();
  expect(pickAgent([])).toBeNull();
});

test("agent-switched messages add no chat items", () => {
  expect(toItems([{ type: "agent-switched", agent: "plan", previous: "build" } as any])).toEqual([]);
});

test("long reasoning is clipped", () => {
  const [it] = toItems([asst([{ type: "reasoning", text: "x".repeat(9000), time: { created: 1, completed: 2 } }])]) as any[];
  expect(it.text.length).toBeLessThan(4100);
  expect(it.text).toContain("more chars");
});
