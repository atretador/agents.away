import { test, expect, describe } from "bun:test";
import { bareAsk, detectAskForm, detectPrompt, sameQuestion } from "../src/tmux";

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

// Claude Code 2.1.346, captured from a real session.
const newSingle = `────────────────────────────────────────────────────────────────────────────────
  Ask  Fallback   Checks   Submit

  │ If a future update breaks question detection again, what should the phone
  │ card show?
  ❯ 1. Question and options only
       No terminal text in the middle of the card.
    2. Terminal text collapsed
       Hidden behind a tap, in case you want the context.
    3. Type something else

  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel`;

const newMulti = `────────────────────────────────────────────────────────────────────────────────
  Ask  Fallback ✔   Checks ✔   Submit

  Which question types do you want checked on your phone after the fix?
    1. [ ] Single choice
           Pick one option.
  ❯ 2. [✔] Multiple choice
           Tick several options.
    3. [ ] Typed answer
           Write your own answer.
    4. [ ] Type something else
       Next

  ↑/↓ to navigate · ←/→ to switch · space to toggle · esc to cancel`;

const newTyped = `────────────────────────────────────────────────────────────────────────────────
  Ask  Fallback ✔   Checks ✔   Submit

  Which question types do you want checked on your phone after the fix?
    1. [✔] Single choice
           Pick one option.
    2. [✔] Multiple choice
           Tick several options.
    3. [ ] Typed answer
           Write your own answer.
    4. [✔] why is there terminal text in the middle of the
           question between tittle and options

  ❯    Next

  ↑/↓ to navigate · enter to confirm · esc to cancel`;

const newReview = `───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  Ask  Fallback ✔   Checks ✔   Submit

  Fallback:  Question and options only
  Checks:    Multiple choice, Single choice

  ❯ 1. Submit answers
    2. Cancel

  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel`;

describe("detectAskForm, 2.1.346 layout", () => {
  test("single choice with a │ gutter", () => {
    const f = detectAskForm(newSingle)!;
    expect(f.tabs).toEqual([{ header: "Fallback", done: false }, { header: "Checks", done: false }]);
    expect(f.question).toBe("If a future update breaks question detection again, what should the phone card show?");
    expect(f.options.map((o) => o.label)).toEqual(["Question and options only", "Terminal text collapsed", "Type something else"]);
    expect([f.multi, f.cursor, f.typed]).toEqual([false, 1, ""]);
    expect(detectPrompt(newSingle)).toBeNull();
  });
  test("multiple choice", () => {
    const f = detectAskForm(newMulti)!;
    expect([f.multi, f.cursor, f.typed]).toEqual([true, 2, ""]);
    expect(f.tabs.map((t) => t.done)).toEqual([true, true]);
    expect(f.options.map((o) => o.checked)).toEqual([false, true, false, false]);
    expect(f.options[3].label).toBe("Type something else");
  });
  test("typed answer that wrapped, cursor on Next", () => {
    const f = detectAskForm(newTyped)!;
    expect(f.typed).toBe("why is there terminal text in the middle of the question between tittle and options");
    expect(f.cursor).toBe(0);
    expect(f.options[2].description).toBe("Write your own answer.");
  });
  test("review step stays a menu", () => {
    const f = detectAskForm(newReview)!;
    expect([f.review, f.cursor]).toEqual([true, 1]);
    expect(f.summary[0]).toStartWith("Fallback:");
    expect(detectPrompt(newReview)!.options.map((o) => o.label)).toEqual(["Submit answers", "Cancel"]);
  });
});

const newOne = `───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  Ask · Card check

  │ On your phone, what looks right on this question card now? If something is still wrong, leave it unticked and
  │ type what you see.
    1. [✔] Question fully visible
           Nothing hidden under the top bar.
    2. [✔] No terminal text
           Only the question and its options.
  ❯ 3. [ ] Send button shows
           You answered with it from the phone.
    4. [ ] Type something else
       Submit

  ↑/↓ to navigate · space to toggle · esc to cancel`;

test("2.1.346, one question: Ask · Name bar and a Submit row", () => {
  const f = detectAskForm(newOne)!;
  expect(f.tabs).toEqual([{ header: "Card check", done: false }]);
  expect([f.multi, f.cursor, f.typed]).toEqual([true, 3, ""]);
  expect(f.options.map((o) => o.checked)).toEqual([true, true, false, false]);
  expect(detectPrompt(newOne)).toBeNull();
});

const newTypedSingle = `───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  Ask  Top   Top bar   Submit

  │ Before answering, please take a screenshot of this card and attach it in the Other box of the second question
  │ (or send it afterwards). For this first one, choose Other and type any few words: how does the top of the
  │ card look?
    1. Fully visible
       Title line is clear of the top bar.
    2. Still cut off
       Part of it is under the top bar.
  ❯ 3. I think the debug added is pushing things down

  ↑/↓ to navigate · enter to submit · ctrl+g to edit in VS Code · esc to cancel`;

test("2.1.346, typed answer on a single-choice question", () => {
  const f = detectAskForm(newTypedSingle)!;
  expect([f.multi, f.cursor, f.typed]).toEqual([false, 3, "I think the debug added is pushing things down"]);
  expect(f.options.length).toBe(3);
});

test("an unreadable form shows the hook's question without the screen text", () => {
  const menu = { question: "card show?", context: ["Ran 1 shell command"], selected: 1, key: "k",
    options: [{ n: 1, label: "[ ] Red" }, { n: 2, label: "[ ] Green" }, { n: 3, label: "[ ] Type something" }] };
  const asked = [{ question: "Which colour should the card show?", options: [{ label: "Red" }, { label: "Green" }] }];
  expect(bareAsk(menu, asked)).toMatchObject({ question: "Which colour should the card show?", context: [], key: "k" });
  expect(bareAsk(menu, [{ question: "Other?", options: [{ label: "Yes" }] }])).toBe(menu);
  expect(bareAsk(menu)).toBe(menu);
});
