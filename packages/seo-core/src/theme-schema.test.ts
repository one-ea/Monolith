import { describe, expect, it } from "vitest";
import {
  buildCustomThemeCss,
  estimateColorContrast,
  isSafeCssColor,
  isSafeCssRadius,
  isSafeLayoutValue,
  validateCustomThemeJson,
} from "./theme-schema";

describe("isSafeCssColor / isSafeCssRadius / isSafeLayoutValue", () => {
  it("接受安全的 hex / rgb / hsl / oklch 颜色与受控布局值", () => {
    expect(isSafeCssColor("#0d1117")).toBe(true);
    expect(isSafeCssColor("#fff")).toBe(true);
    expect(isSafeCssColor("rgba(15, 23, 42, 0.85)")).toBe(true);
    expect(isSafeCssColor("hsl(210 60% 50%)")).toBe(true);
    expect(isSafeCssColor("oklch(0.67 0.14 250 / 80%)")).toBe(true);
    expect(isSafeCssRadius("10px")).toBe(true);
    expect(isSafeCssRadius("0.75rem")).toBe(true);
    expect(isSafeLayoutValue("--radius-pill", "999px")).toBe(true);
    expect(isSafeLayoutValue("--material-blur", "20px")).toBe(true);
    expect(isSafeLayoutValue("--prose-line-height", "1.85")).toBe(true);
    expect(isSafeLayoutValue("--grid-size", "64px")).toBe(true);
  });

  it("拒绝注入载荷与越界值", () => {
    expect(isSafeCssColor("#fff; background: url(https://evil.test)")).toBe(false);
    expect(isSafeCssColor("url(javascript:alert(1))")).toBe(false);
    expect(isSafeCssColor("var(--secret)")).toBe(false);
    expect(isSafeCssColor("</style><script>alert(1)</script>")).toBe(false);
    expect(isSafeCssColor("expression(alert(1))")).toBe(false);
    expect(isSafeCssColor("oklch(var(--bad))")).toBe(false);
    expect(isSafeCssRadius("99px")).toBe(false);
    expect(isSafeCssRadius("-4px")).toBe(false);
    expect(isSafeCssRadius("10px;color:red")).toBe(false);
    expect(isSafeLayoutValue("--material-blur", "120px")).toBe(false);
    expect(isSafeLayoutValue("--prose-line-height", "3.5")).toBe(false);
    expect(isSafeLayoutValue("--grid-size", "4px")).toBe(false);
  });
});

describe("estimateColorContrast", () => {
  it("支持 Hex / RGB / HSL / OKLCH 对比度计算", () => {
    expect(estimateColorContrast("#000000", "#ffffff")).toBe(21);
    expect(estimateColorContrast("rgb(0, 0, 0)", "rgb(255, 255, 255)")).toBe(21);
    expect(estimateColorContrast("hsl(0 0% 0%)", "hsl(0 0% 100%)")).toBe(21);
    const oklchRatio = estimateColorContrast("oklch(0.95 0.01 250)", "oklch(0.15 0.01 250)");
    expect(oklchRatio).not.toBeNull();
    expect(oklchRatio!).toBeGreaterThan(10);
  });
});

describe("validateCustomThemeJson / buildCustomThemeCss", () => {
  it("兼容 schemaVersion 1 并生成高特异性 CSS 覆盖内置主题", () => {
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
    expect(css).toContain('html:root[data-accent][data-theme][data-mode="dark"]');
    expect(css).toContain('html:root[data-accent][data-theme][data-mode="light"]');
    expect(css).toContain("  --radius: 10px;");
    expect(css).toContain("  --primary: #58a6ff;");
  });

  it("支持 schemaVersion 2 元数据、预设枚举与扩展 Token", () => {
    const res = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Community Pack",
        author: "Ada",
        description: "Test pack",
        version: "1.2.0",
        license: "MIT",
        homepage: "https://example.com/theme",
        tags: ["dark", "mono"],
        extends: "voxel",
        fontPreset: "mono",
        backgroundPreset: "checker",
        cardStyle: "bevel",
        dark: {
          "--background": "#121a16",
          "--foreground": "#e7f3ec",
          "--prose-link": "#5ee09a",
          "--code-bg": "#101713",
        },
        layout: {
          "--radius": "0px",
          "--radius-pill": "0px",
          "--material-blur": "0px",
          "--prose-line-height": "1.8",
          "--grid-size": "32px",
        },
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings).toEqual([]);
    expect(res.contrastChecks.length).toBeGreaterThanOrEqual(2);
    const css = buildCustomThemeCss(res.theme);
    expect(css).toContain("--font-ui:");
    expect(css).toContain("conic-gradient");
    expect(css).toContain("line-height: 1.8;");
    expect(css).toContain("border-radius: 0px;");
    expect(css).toContain("inset 3px 3px 0 0");
  });

  it("低对比度 OKLCH 与 Hex 均给出可读警告", () => {
    const hexRes = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Low Hex",
        light: { "--background": "#ffffff", "--foreground": "#dddddd" },
      }),
    );
    expect(hexRes.ok).toBe(true);
    if (!hexRes.ok) return;
    expect(hexRes.warnings.length).toBeGreaterThan(0);

    const oklchRes = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Low OKLCH",
        dark: { "--background": "oklch(0.2 0.01 250)", "--foreground": "oklch(0.32 0.01 250)" },
      }),
    );
    expect(oklchRes.ok).toBe(true);
    if (!oklchRes.ok) return;
    expect(oklchRes.warnings.length).toBeGreaterThan(0);
  });

  it("拒绝非法版本、未知 Token、不安全 homepage 与无效枚举", () => {
    expect(
      validateCustomThemeJson(JSON.stringify({ schemaVersion: 3, name: "Bad", dark: { "--background": "#000" } })).ok,
    ).toBe(false);
    expect(
      validateCustomThemeJson(JSON.stringify({ schemaVersion: 2, name: "Bad", dark: { "--evil-prop": "#000" } })).ok,
    ).toBe(false);
    expect(
      validateCustomThemeJson(
        JSON.stringify({
          schemaVersion: 2,
          name: "Bad URL",
          homepage: "javascript:alert(1)",
          dark: { "--background": "#000" },
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateCustomThemeJson(
        JSON.stringify({
          schemaVersion: 2,
          name: "Bad HTTP",
          homepage: "http://example.com",
          dark: { "--background": "#000" },
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateCustomThemeJson(
        JSON.stringify({
          schemaVersion: 2,
          name: "Bad Preset",
          fontPreset: "comic-url",
          dark: { "--background": "#000" },
        }),
      ).ok,
    ).toBe(false);
  });

  it("正确处理 hsl grad、透明前景 alpha 合成以及 oklch/oklab 百分比通道", () => {
    const gradRes = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Grad Check",
        dark: { "--background": "#000000", "--foreground": "hsl(100grad 100% 50%)" },
      }),
    );
    expect(gradRes.ok).toBe(true);
    if (!gradRes.ok) return;
    expect(Number.isFinite(gradRes.contrastChecks[0]?.ratio)).toBe(true);
    expect(gradRes.contrastChecks[0]?.ratio).toBeGreaterThan(10);

    const alphaRes = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Alpha Check",
        light: { "--background": "#ffffff", "--foreground": "rgb(0 0 0 / 0)" },
      }),
    );
    expect(alphaRes.ok).toBe(true);
    if (!alphaRes.ok) return;
    expect(alphaRes.contrastChecks[0]?.ratio).toBe(1);
    expect(alphaRes.contrastChecks[0]?.pass).toBe(false);
    expect(alphaRes.warnings.length).toBeGreaterThan(0);

    const pctRes = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Percent Check",
        dark: {
          "--background": "#000000",
          "--foreground": "oklch(0.1 0% 0)",
          "--prose-link": "oklab(0.1 0% 0%)",
        },
      }),
    );
    expect(pctRes.ok).toBe(true);
    if (!pctRes.ok) return;
    expect(pctRes.contrastChecks.length).toBeGreaterThanOrEqual(2);
    expect(pctRes.contrastChecks.every((c) => !c.pass)).toBe(true);
    expect(pctRes.warnings.length).toBeGreaterThanOrEqual(2);

    const srgbBlendLight = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "sRGB Blend Light",
        light: { "--background": "#ffffff", "--foreground": "rgb(0 0 0 / 0.6)" },
      }),
    );
    expect(srgbBlendLight.ok).toBe(true);
    if (!srgbBlendLight.ok) return;
    expect(srgbBlendLight.contrastChecks[0]?.ratio).toBeCloseTo(5.74, 1);
    expect(srgbBlendLight.contrastChecks[0]?.pass).toBe(true);

    const srgbBlendDark = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "sRGB Blend Dark",
        dark: { "--background": "#000000", "--foreground": "rgba(255,255,255,0.2)" },
      }),
    );
    expect(srgbBlendDark.ok).toBe(true);
    if (!srgbBlendDark.ok) return;
    expect(srgbBlendDark.contrastChecks[0]?.ratio).toBeCloseTo(1.66, 1);
    expect(srgbBlendDark.contrastChecks[0]?.pass).toBe(false);

    const opaqueSlashBg = validateCustomThemeJson(
      JSON.stringify({
        schemaVersion: 2,
        name: "Opaque Slash Bg",
        light: { "--background": "rgb(255 255 255 / 1)", "--foreground": "#dddddd" },
      }),
    );
    expect(opaqueSlashBg.ok).toBe(true);
    if (!opaqueSlashBg.ok) return;
    expect(opaqueSlashBg.contrastChecks[0]?.ratio).toBeCloseTo(1.36, 1);
    expect(opaqueSlashBg.contrastChecks[0]?.pass).toBe(false);
    expect(opaqueSlashBg.warnings.length).toBeGreaterThan(0);
  });
});
