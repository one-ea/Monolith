import { describe, expect, it } from "vitest";
import { ImgbedAdapter } from "../src/storage/object/imgbed";
import { createImgbedAdapter } from "../src/storage/factory";

describe("ImgbedAdapter IMGBED_PUBLIC_ORIGIN", () => {
  it("matches upload origin and optional publicOrigin while rejecting unrelated origins", () => {
    const withPublic = new ImgbedAdapter({
      uploadUrl: "https://upload.example.com/api/v1/upload",
      publicOrigin: "https://cdn.example.com",
    });
    expect(withPublic.ownsUrl("https://upload.example.com/file/a.webp")).toBe(true);
    expect(withPublic.ownsUrl("https://cdn.example.com/img/a.webp")).toBe(true);
    expect(withPublic.ownsUrl("https://other.example/a.webp")).toBe(false);

    const withoutPublic = new ImgbedAdapter({
      uploadUrl: "https://upload.example.com/api/v1/upload",
    });
    expect(withoutPublic.ownsUrl("https://upload.example.com/file/a.webp")).toBe(true);
    expect(withoutPublic.ownsUrl("https://cdn.example.com/img/a.webp")).toBe(false);
  });

  it("forwards IMGBED_PUBLIC_ORIGIN from factory and validates URL scheme", () => {
    const adapter = createImgbedAdapter({
      IMGBED_UPLOAD_URL: "https://upload.example.com/api/v1/upload",
      IMGBED_PUBLIC_ORIGIN: "  https://cdn.example.com/prefix-ignored  ",
    });
    expect(adapter.ownsUrl("https://cdn.example.com/img/a.webp")).toBe(true);

    expect(() =>
      createImgbedAdapter({
        IMGBED_UPLOAD_URL: "https://upload.example.com/api/v1/upload",
        IMGBED_PUBLIC_ORIGIN: "not-a-url",
      }),
    ).toThrow(/IMGBED_PUBLIC_ORIGIN/);

    expect(() =>
      createImgbedAdapter({
        IMGBED_UPLOAD_URL: "https://upload.example.com/api/v1/upload",
        IMGBED_PUBLIC_ORIGIN: "http://cdn.example.com",
      }),
    ).toThrow(/https:\/\//);

    const localAdapter = createImgbedAdapter({
      IMGBED_UPLOAD_URL: "https://upload.example.com/api/v1/upload",
      IMGBED_PUBLIC_ORIGIN: "http://127.0.0.1:8080",
    });
    expect(localAdapter.ownsUrl("http://127.0.0.1:8080/img/a.webp")).toBe(true);
  });
});
