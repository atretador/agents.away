import { test, expect, describe } from "bun:test";
import { join } from "node:path";
import sharp from "sharp";
import { videoStill, variant } from "../src/images";

const dir = process.env.AWAY_TEST_ROOT!;

describe("videoStill", () => {
  test("null for something that isn't a video, or isn't there", async () => {
    const f = join(dir, "not-a-video.mp4");
    await Bun.write(f, "nope");
    expect(await videoStill(f)).toBeNull();
    expect(await videoStill(f)).toBeNull();
    expect(await videoStill(join(dir, "missing.mp4"))).toBeNull();
  });

  test.skipIf(!Bun.which("ffmpeg"))("a cached WebP frame, never wider than 1280", async () => {
    const f = join(dir, "clip.webm");
    Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1600x900:rate=10:duration=1", "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", f]);
    const out = (await videoStill(f))!;
    const { width, height, format } = await sharp(out).metadata();
    expect([width, height, format]).toEqual([1280, 720, "webp"]);
    expect(await videoStill(f)).toBe(out);
  });

  test.skipIf(!Bun.which("ffmpeg"))("a playlist named like a video can't pull in other files", async () => {
    await Bun.write(join(dir, "list.mp4"), `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nhttp://127.0.0.1:9/x.ts\n#EXT-X-ENDLIST\n`);
    expect(await videoStill(join(dir, "list.mp4"))).toBeNull();
  });
});

test("variant: a smaller WebP copy, one file for the same picture and width", async () => {
  const f = join(dir, "wide.png");
  await sharp({ create: { width: 2000, height: 100, channels: 3, background: "#456" } }).png().toFile(f);
  const [a, b] = await Promise.all([variant(f, 360), variant(f, 360)]);
  expect(a).toBe(b!);
  expect((await sharp(a!).metadata()).width).toBe(360);
});
