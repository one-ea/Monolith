import { describe, expect, it } from "vitest";
import {
  buildCustomThemeCss,
  isSafeCssColor,
  isSafeCssRadius,
  validateCustomThemeJson,
} from "./theme-schema";

describe("isSafeCssColor / isSafeCssRadius", () => {
  it("接受安全的 hex / rgb / oklch 颜色与圆角", () => {
    expect(isSafeCssColor("#0d1117")).toBe(true);
    expect(isSafeCssColor("#fff")).toBe(true);
    expect(isSafeCssColor("rgba(15, 23, 42, 0.85)")).toBe(true);
    expect(isSafeCssColor("oklch(0.67 0.14 250 / 80%)")).toBe(true);
    expect(isSafeCssRadius("10px")).toBe(true);
    expect(isSafeCssRadius("0.75rem")).toBe(true);
  });

  it("拒绝注入载荷与越界圆角", () => {
    expect(isSafeCssColor("#fff; background: url(https://evil.test)")).toBe(false);
    expect(isSafeCssColor("url(javascript:alert(1))")).toBe(false);
    expect(isSafeCssColor("var(--secret)")).toBe(false);
    expect(isSafeCssColor("</style><script>alert(1)</script>")).toBe(false);
    expect(isSafeCssColor("expression(alert(1))")).toBe(false);
    expect(isSafeCssRadius("99px")).toBe(false);
    expect(isSafeCssRadius("-4px")).toBe(false);
    expect(isSafeCssRadius("10px;color:red")).toBe(false);
  });
});

describe("validateCustomThemeJson / buildCustomThemeCss", () => {
  it("校验通过后生成最小受控 CSS", () => {
    const res = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 1,
        name: "Stone Slate",
        author: "Tester",
        dark: { "--background": "#0f1419", "--foreground": "#e6edf3", "--primary": "#58a6ff" },
        light: { "--background": "#f6f8fa", "--foreground": "#1f2328" },
        layout: { "--radius": "10px" },
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings).toEqual([]);
    const css = buildCustomThemeCss(res.theme);
    expect(css).toContain(":root {");
    expect(css).toContain("  --radius: 10px;");
    expect(css).toContain(':root[data-mode="dark"] {');
    expect(css).toContain("  --primary: #58a6ff;");
  });

  it("低对比度配色给出可读警告而非硬拦截", () => {
    const res = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 1,
        name: "Low Contrast",
        light: { "--background": "#ffffff", "--foreground": "#dddddd" },
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it("拒绝未知 Token 键或非白名单版本", () => {
    expect(
      validateCustomThemeJson(JSON.stringify({ schemaVersion: 2, name: "Bad", dark: { "--background": "#000" } })).ok,
    ).toBe(false);
    expect(
      validateCustomThemeJson(
        JSON.stringify({ schemaVersion: 1, name: "Bad", dark: { "--evil-prop": "#000" } }),
      ).ok,
    ).toBe(false);
  });
});
