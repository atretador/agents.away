import { test, expect, describe } from "bun:test";
import { detectAskForm, sameQuestion } from "../src/tmux";

const gutter = `────────────────────────────────────────────────────────────────────────────────
←  ☐ Order  ☐ Hub size  ✔ Submit  →
│ Which order should the work go in: the fuel/ammo fix (phase CL), or the
│ big-station overhaul (proposed phase CM: megastations, many docks, huge
│ industry)?
❯ 1. CL first, then CM (Recommended)
     Fix fuel and ammo now so the universe is playable.
  2. One combined phase
     Design the megastations first.
  3. CM first
     Stations first, then fuel on top of the new stations.
  4. Type something.
────────────────────────────────────────────────────────────────────────────────
  5. Chat about this
Enter to select · Tab/Arrow keys to navigate · Esc to cancel`;

const plain = `←  ☐ Colour  ✔ Submit  →
What is your favourite colour?
❯ 1. Red
  2. Green
  3. Type something.
────────────────────────────────────────────────────────────────────────────────
  4. Chat about this
Enter to select · Tab/Arrow keys to navigate · Esc to cancel`;

describe("detectAskForm", () => {
  test("question drawn with a │ gutter", () => {
    const f = detectAskForm(gutter)!;
    expect(f).not.toBeNull();
    expect(f.question).toBe("Which order should the work go in: the fuel/ammo fix (phase CL), or the big-station overhaul (proposed phase CM: megastations, many docks, huge industry)?");
    expect(f.question).not.toContain("│");
    expect(sameQuestion(f.question, "Which order should the work go in: the fuel/ammo fix (phase CL), or the big-station overhaul (proposed phase CM: megastations, many docks, huge industry)?")).toBe(true);
    expect(f.tabs.map((t) => t.header)).toEqual(["Order", "Hub size"]);
    expect(f.options.map((o) => o.label)).toEqual(["CL first, then CM (Recommended)", "One combined phase", "CM first", "Type something."]);
    expect(f.cursor).toBe(1);
    expect(f.typed).toBe("");
  });
  test("plain question and typed answer", () => {
    expect(detectAskForm(plain)!.question).toBe("What is your favourite colour?");
    const typed = detectAskForm(plain.replace("❯ 1. Red", "  1. Red").replace("  3. Type something.", "❯ 3. teal please"))!;
    expect(typed.typed).toBe("teal please");
    expect(typed.cursor).toBe(3);
  });
});
