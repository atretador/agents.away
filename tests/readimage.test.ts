import { test, expect } from "bun:test";
import { join } from "node:path";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import sharp from "sharp";
import { parseLines, readImageAt } from "../src/claude";
import { asRead } from "../src/images";
import * as L from "./lines";

const png = (background: string) => sharp({ create: { width: 8, height: 8, channels: 3, background } }).png().toBuffer();
const block = (b: Buffer) => [{ type: "image", source: { type: "base64", media_type: "image/png", data: b.toString("base64") } }];

test("two reads of an overwritten file each keep their own picture", async () => {
  const dir = process.env.AWAY_TEST_ROOT!, file = join(dir, "shot.png"), transcript = join(dir, "shots.jsonl");
  const red = await png("#f00"), blue = await png("#00f");
  const text = [
    L.user("olá"), // multi-byte: `o` counts bytes
    L.assistant([L.toolUse("r1", "Read", { file_path: file }), L.toolUse("r2", "Read", { file_path: file })]),
    L.user([L.toolResult("r1", block(red)), L.toolResult("r2", block(blue))], { toolUseResult: { type: "image", file: { originalSize: 123 } } }),
    L.user([L.toolResult("r3", "text only")]),
  ].join("\n") + "\n";
  writeFileSync(transcript, text);
  const results = parseLines(text, 0).items.filter((i) => i.k === "result") as any[];
  expect(results.map((r) => r.img)).toEqual([true, true, undefined]);
  const [a, b] = results.slice(0, 2).map((r) => readImageAt(transcript, r.o, r.id)!);
  expect(a.data.equals(red)).toBe(true);
  expect(b.data.equals(blue)).toBe(true);
  expect(b.size).toBe(123);
  expect(readImageAt(transcript, results[2].o, "r3")).toBeNull();
  expect(readImageAt(transcript, results[0].o + 1, "r1")).toBeNull();
  expect(readImageAt(transcript, 1e9, "r1")).toBeNull();

  writeFileSync(file, blue);
  expect(asRead(file, { ...a, size: undefined, ts: Date.now() + 5000 })).toBe(file); // unchanged since the read: the original
  expect(asRead(file, { ...b, ts: Date.now() + 5000, size: blue.length })).toBe(file);
  expect(asRead(file, { ...a, ts: Date.now() + 5000, size: blue.length + 1 })).not.toBe(file); // another size: not what was read
  const old = asRead(file, { ...a, size: undefined, ts: Date.now() - 5000 }); // overwritten since
  expect(old).not.toBe(file);
  expect(readFileSync(old).equals(red)).toBe(true);
  unlinkSync(file);
  expect(readFileSync(asRead(file, a)).equals(red)).toBe(true);
  expect(readFileSync(asRead(null, b)).equals(blue)).toBe(true);
});
