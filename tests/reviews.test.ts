import { test, expect, describe } from "bun:test";
import { createReview, getReview, filePath, isPreviewable, textKind } from "../src/reviews";
import { serveDownload } from "../src/images";

const file = (name: string, bytes: string | Uint8Array, type = "") => new File([bytes as any], name, { type });
const review = (files: File[]) => createReview({ title: "t", message: "", files, session: null });

describe("createReview", () => {
  test("accepts any file format and keeps the original name, type and size", async () => {
    const r = await review([
      file("shot.png", "png-bytes", "image/png"),
      file("app-debug.apk", "apk-bytes", "application/vnd.android.package-archive"),
      file("bundle.zip", "zip-bytes"),
      file("firmware.bin", new Uint8Array([1, 2, 3])),
      file("LICENSE", "text"),
      file("page.html", "<script>alert(1)</script>", "text/html"),
    ]);
    expect(r.files.map((f) => f.orig)).toEqual(["shot.png", "app-debug.apk", "bundle.zip", "firmware.bin", "LICENSE", "page.html"]);
    expect(r.files.map((f) => f.name)).toEqual(["0.png", "1.apk", "2.zip", "3.bin", "4", "5.html"]);
    expect(r.files[2].size).toBe(9);
    // No type sent: the extension map fills in, a known type is kept as sent.
    expect(r.files[1].type).toBe("application/vnd.android.package-archive");
    expect(r.files[2].type).toBe("application/zip");
    expect(r.files[3].type).toBe("application/octet-stream");
    expect(r.files[4].type).toBe("application/octet-stream");
    // The bytes really landed on disk under the internal name.
    expect(await Bun.file(filePath(r, "1.apk")!).text()).toBe("apk-bytes");
    expect(getReview(r.id)?.files.length).toBe(6);
  });

  test("an octet-stream type falls back to the extension map", async () => {
    const r = await review([file("tool.apk", "x", "application/octet-stream")]);
    expect(r.files[0].type).toBe("application/vnd.android.package-archive");
  });

  test("only images, videos and audio are previewable", () => {
    expect(isPreviewable("image/png")).toBe(true);
    expect(isPreviewable("image/svg+xml")).toBe(true);
    expect(isPreviewable("video/mp4")).toBe(true);
    expect(isPreviewable("audio/mpeg")).toBe(true);
    expect(isPreviewable("application/zip")).toBe(false);
    expect(isPreviewable("application/vnd.android.package-archive")).toBe(false);
    expect(isPreviewable("application/pdf")).toBe(false);
    expect(isPreviewable("application/octet-stream")).toBe(false);
  });

  test("a sent name can't escape the review folder or smuggle control characters", async () => {
    const r = await review([file("../../evil.zip", "x"), file("a/b\\c d.txt", "y"), file("bad\x01name.zip", "z")]);
    expect(r.files.map((f) => f.orig)).toEqual(["evil.zip", "c d.txt", "badname.zip"]);
    for (const f of r.files) expect(filePath(r, f.name)).toContain(`/${r.id}/`);
    expect(filePath(r, "../meta.json")).toBeNull();
    expect(filePath(r, "nope.zip")).toBeNull();
  });
});

describe("textKind", () => {
  test("classifies markdown, HTML and plain text by extension, then by type", () => {
    expect(textKind("text/markdown", "notes.md")).toBe("md");
    expect(textKind("application/octet-stream", "notes.markdown")).toBe("md");
    expect(textKind("text/html", "report.html")).toBe("html");
    expect(textKind("application/octet-stream", "page.htm")).toBe("html");
    expect(textKind("text/plain", "build.log")).toBe("txt");
    expect(textKind("text/plain", "LICENSE")).toBe("txt");
    expect(textKind("application/zip", "bundle.zip")).toBeNull();
    expect(textKind("application/vnd.android.package-archive", "app.apk")).toBeNull();
    expect(textKind("image/png", "shot.png")).toBeNull();
  });

  test("the extension wins over a conflicting sent type", () => {
    expect(textKind("text/html", "notes.md")).toBe("md");
    expect(textKind("text/plain", "report.html")).toBe("html");
  });
});

describe("serveDownload", () => {
  test("serves the file as an attachment under its original name, with ETag/304", async () => {
    const r = await review([file("my app (1).apk", "apk-bytes", "application/vnd.android.package-archive")]);
    const path = filePath(r, r.files[0].name)!;
    const res = serveDownload(new Request("https://x/media/1"), path, r.files[0].type, r.files[0].orig!);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(res.headers.get("content-disposition")).toContain('filename="my app (1).apk"');
    expect(res.headers.get("content-disposition")).toContain("filename*=UTF-8''my%20app%20(1).apk");
    expect(await res.text()).toBe("apk-bytes");

    const etag = res.headers.get("etag")!;
    const cached = serveDownload(new Request("https://x/media/1", { headers: { "if-none-match": etag } }), path, r.files[0].type, r.files[0].orig!);
    expect(cached.status).toBe(304);
  });

  test("a unicode name survives in filename*", async () => {
    const r = await review([file("résumé.zip", "x")]);
    const res = serveDownload(new Request("https://x/"), filePath(r, r.files[0].name)!, r.files[0].type, r.files[0].orig!);
    expect(res.headers.get("content-disposition")).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(res.headers.get("content-disposition")!.split("filename*=UTF-8''")[1].split('"')[0])).toBe("résumé.zip");
  });

  test("inline serving (the View button) drops the attachment disposition but keeps the sandbox CSP", async () => {
    const r = await review([file("report.html", "<h1>Hi</h1><script>x=1</script>", "text/html")]);
    const res = serveDownload(new Request("https://x/media/1?view=1"), filePath(r, r.files[0].name)!, "text/html; charset=utf-8", r.files[0].orig!, true);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("content-security-policy")).toBe("sandbox");
    expect(await res.text()).toContain("<h1>Hi</h1>");
  });

  test("404 for a missing file", () => {
    expect(serveDownload(new Request("https://x/"), "/no/such/file.apk", "application/octet-stream", "x.apk").status).toBe(404);
  });
});
