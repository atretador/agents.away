import { test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newestPart, oldestPart, missedItems, stillQueued } from "../src/chatparts";
import { readTail, fileSize } from "../src/claude";

const line = (n: number, blocks = 1, pad = 0) => JSON.stringify({
  parentUuid: "p", type: "assistant", timestamp: new Date(1e12 + n * 1000).toISOString(),
  message: { content: Array.from({ length: blocks }, (_, i) => ({ type: "text", text: `m${n}.${i}` + "x".repeat(pad) })) },
}) + "\n";
const write = (name: string, lines: string[]) => { const p = join(process.env.AWAY_TEST_ROOT!, name); writeFileSync(p, lines.join("")); return p; };
const texts = (items: any[]) => items.map((i) => i.text.replace(/x+$/, ""));

test("opening a chat: the parts, newest first, add up to the whole", () => {
  const path = write("parts-open.jsonl", Array.from({ length: 50 }, (_, i) => line(i, 1 + (i % 3), 300)));
  const whole = readTail(path, fileSize(path), 30);
  let p = newestPart(whole.items, whole.start, 2000), all = p.items, rounds = 1;
  expect(p.items.length).toBeLessThan(whole.items.length);
  while (p.left) { // as the phone asks: `left` more items before the start of what it has
    const t = readTail(path, p.start, p.left);
    p = newestPart(t.items, t.start, 2000);
    all = [...p.items, ...all]; rounds++;
  }
  expect(texts(all)).toEqual(texts(whole.items));
  expect(p.start).toBe(whole.start);
  expect(rounds).toBeGreaterThan(3);
});

test("catching up: the parts, oldest first, add up to everything missed", () => {
  const head = Array.from({ length: 5 }, (_, i) => line(i)), rest = Array.from({ length: 40 }, (_, i) => line(100 + i, 1 + (i % 2), 200));
  const path = write("parts-missed.jsonl", [...head, ...rest]);
  const from = Buffer.byteLength(head.join("")), end = fileSize(path);
  const whole = missedItems(path, from, end)!;
  let got: any[] = [], pos = from, more = true;
  while (more) {
    const p = oldestPart(missedItems(path, pos, end)!, end, 1500);
    got = [...got, ...p.items]; more = p.more;
    expect(p.end).toBeGreaterThan(pos);
    pos = p.end;
  }
  expect(texts(got)).toEqual(texts(whole));
  expect(pos).toBe(end);
});

test("a part never splits a transcript line, and always has at least one", () => {
  const path = write("parts-big.jsonl", [line(1, 3, 500), line(2, 3, 500), line(3, 3, 500)]);
  const t = readTail(path, fileSize(path), 70);
  expect(texts(newestPart(t.items, t.start, 10).items)).toEqual(["m3.0", "m3.1", "m3.2"]);
  expect(texts(oldestPart(t.items, 1, 10).items)).toEqual(["m1.0", "m1.1", "m1.2"]);
  expect(newestPart([], 0)).toEqual({ items: [], start: 0, left: 0 });
  expect(oldestPart([], 7)).toEqual({ items: [], end: 7, more: false });
});

test("missing too much means starting over, however large the transcript lines are", () => {
  const few = write("missed-few.jsonl", Array.from({ length: 12 }, (_, i) => line(i, 1, 600_000))); // 7 MB, 12 items
  expect(missedItems(few, 0, fileSize(few))!.length).toBe(12);
  const second = Buffer.byteLength(line(0, 1, 600_000));
  expect(missedItems(few, second, fileSize(few))!.length).toBe(11);
  expect(missedItems(few, 0, fileSize(few), 11)).toBeNull();
  const many = write("missed-many.jsonl", Array.from({ length: 150 }, (_, i) => line(i)));
  expect(missedItems(many, 0, fileSize(many))).toBeNull();
  expect(missedItems(many, 0, fileSize(many), 150)!.length).toBe(150);
});

test("messages still queued before the newest part come with it", () => {
  const q = (text: string): any => ({ k: "queued", text }), un = (text?: string): any => ({ k: "unqueue", text });
  expect(texts(stillQueued([q("a"), q("b"), un("a")]))).toEqual(["b"]);
  expect(texts(stillQueued([q("a"), q("b"), un()]))).toEqual(["b"]);
  expect(stillQueued([q("a"), { k: "user", text: "a" } as any])).toEqual([]);
  expect(stillQueued([un("zzz"), un()])).toEqual([]);
});
