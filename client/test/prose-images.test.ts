import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { stepLightboxIndex } from "../src/lib/prose-images";

describe("stepLightboxIndex", () => {
  it("支持循环前后切换", () => {
    expect(stepLightboxIndex(0, -1, 3)).toBe(2);
    expect(stepLightboxIndex(2, 1, 3)).toBe(0);
    expect(stepLightboxIndex(1, 1, 3)).toBe(2);
  });

  it("空集合安全返回 0", () => {
    expect(stepLightboxIndex(2, 1, 0)).toBe(0);
    expect(stepLightboxIndex(0, -1, 0)).toBe(0);
  });
});

describe("wave 1 components integration invariants", () => {
  const clientSrc = path.resolve(import.meta.dirname, "../src");

  it("ImageLightbox 复用 Base UI Dialog 并在打印时隐藏", () => {
    const source = fs.readFileSync(path.join(clientSrc, "components/ui/image-lightbox.tsx"), "utf8");
    expect(source).toContain("@base-ui/react/dialog");
    expect(source).toContain("print:hidden");
  });

  it("PostPage 同时接入划词引用工具栏、灯箱与打印元信息条", () => {
    const source = fs.readFileSync(path.join(clientSrc, "pages/post.tsx"), "utf8");
    expect(source).toContain("SelectionQuoteToolbar");
    expect(source).toContain("QuoteCardDialog");
    expect(source).toContain("ImageLightbox");
    expect(source).toContain("print-only");
  });

  it("ColophonPage 不包含敏感配置键或后台接口调用", () => {
    const source = fs.readFileSync(path.join(clientSrc, "pages/colophon.tsx"), "utf8");
    expect(source).not.toContain("/api/admin/");
    expect(source).not.toContain("CLOUDFLARE_ACCOUNT_ID");
  });
});
