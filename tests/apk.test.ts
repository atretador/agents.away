import { test, expect, describe, beforeEach } from "bun:test";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hostedApk, publicApk, apkFileName } from "../src/apk";

const root = join(process.env.AWAY_TEST_ROOT!, "apk-case");
const dataDir = join(root, "data");
const prebuilt = join(root, "prebuilt");
const own = join(dataDir, "android");

function put(dir: string, version: string, bytes = "apk-bytes") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "agents-away.apk"), bytes);
  writeFileSync(join(dir, "agents-away.json"), JSON.stringify({ version, sha256: "abc123", size: 999, builtAt: 1 }));
}

beforeEach(() => rmSync(root, { recursive: true, force: true }));

describe("hostedApk", () => {
  test("null when nothing is hosted", () => {
    expect(hostedApk(dataDir, root)).toBeNull();
  });

  test("falls back to the prebuilt APK shipped with the release", () => {
    put(prebuilt, "1.2.3", "prebuilt!");
    const a = hostedApk(dataDir, root);
    expect(a).toEqual({ version: "1.2.3", sha256: "abc123", size: 9, file: join(prebuilt, "agents-away.apk") });
    expect(publicApk(a)).toEqual({ version: "1.2.3", sha256: "abc123", size: 9 }); // no filesystem path leaks to the phone
  });

  test("an APK built on this PC wins over the prebuilt one", () => {
    put(prebuilt, "1.2.3");
    put(own, "1.3.0", "local-build");
    expect(hostedApk(dataDir, root)?.version).toBe("1.3.0");
  });

  test("a missing or sha-less metadata file means nothing is offered", () => {
    mkdirSync(prebuilt, { recursive: true });
    writeFileSync(join(prebuilt, "agents-away.apk"), "x");
    expect(hostedApk(dataDir, root)).toBeNull(); // no agents-away.json
    writeFileSync(join(prebuilt, "agents-away.json"), JSON.stringify({ version: "1.0.0" }));
    expect(hostedApk(dataDir, root)).toBeNull(); // no sha256
    writeFileSync(join(prebuilt, "agents-away.json"), "{not json");
    expect(hostedApk(dataDir, root)).toBeNull();
  });

  test("size comes from the file, not the metadata", () => {
    put(prebuilt, "2.0.0", "12345");
    expect(hostedApk(dataDir, root)?.size).toBe(5);
  });
});

describe("apkFileName", () => {
  test("names the download with the version, sanitized", () => {
    expect(apkFileName("1.2.3")).toBe("agents-away-1.2.3.apk");
    expect(apkFileName("")).toBe("agents-away-app.apk");
    expect(apkFileName("../evil")).toBe("agents-away-..evil.apk");
  });
});
