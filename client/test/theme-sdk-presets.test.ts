import { describe, expect, it } from "vitest";
import { buildCustomThemeCss, validateCustomThemeJson } from "@monolith/seo-core";
import {
  applyCustomThemeJson,
  COMMUNITY_THEME_PRESETS,
  decodeThemePackShareCode,
  encodeThemePackShareCode,
  snapshotCurrentThemePack,
} from "../src/lib/theme/custom-theme";

describe("COMMUNITY_THEME_PRESETS", () => {
  it("all built-in presets pass validation with zero AA warnings", () => {
    expect(COMMUNITY_THEME_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const preset of COMMUNITY_THEME_PRESETS) {
      const res = validateCustomThemeJson(JSON.stringify(preset));
      expect(res.ok, `${preset.name} should validate`).toBe(true);
      if (!res.ok) continue;
      expect(res.warnings, `${preset.name} warnings`).toEqual([]);
      expect(res.contrastChecks.length, `${preset.name} contrast checks`).toBeGreaterThanOrEqual(8);
      const css = buildCustomThemeCss(res.theme);
      expect(css.length).toBeGreaterThan(100);
    }
  });
});

describe("theme pack share codes", () => {
  it("round-trips UTF-8 theme packs safely", () => {
    const sample = {
      ...COMMUNITY_THEME_PRESETS[0],
      name: "东京夜色 · 社区版",
      description: "支持中文元数据分享",
    };
    const code = encodeThemePackShareCode(sample);
    expect(code.startsWith("mtheme2:")).toBe(true);
    const decoded = decodeThemePackShareCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.theme.name).toBe("东京夜色 · 社区版");
    expect(decoded.theme.description).toBe("支持中文元数据分享");
  });

  it("rejects tampered or non-prefixed share codes", () => {
    expect(decodeThemePackShareCode("not-a-code").ok).toBe(false);
    expect(decodeThemePackShareCode("mtheme2:!!!bad!!!").ok).toBe(false);
    const malicious = `mtheme2:${btoa(JSON.stringify({ schemaVersion: 2, name: "Bad", dark: { "--background": "url(https://evil.test)" } })).replace(/\+/g, "-").replace(/\//g, "_")}`;
    expect(decodeThemePackShareCode(malicious).ok).toBe(false);
  });
});

describe("snapshotCurrentThemePack", () => {
  it("preserves fontPreset, backgroundPreset, and cardStyle from the applied v2 pack", () => {
    const styleEl = { id: "", textContent: "", remove() {} };
    const prevDoc = globalThis.document;
    const prevGcs = globalThis.getComputedStyle;
    const mockDoc = {
      documentElement: {
        getAttribute: (name: string) => (name === "data-mode" ? "light" : name === "data-theme" ? "classic" : null),
      },
      head: { appendChild: () => styleEl },
      getElementById: () => null,
      createElement: () => styleEl,
    } as unknown as Document;
    globalThis.document = mockDoc;
    globalThis.getComputedStyle = (() => ({
      getPropertyValue: (key: string) => (key === "--background" ? "#fdf6e3" : key === "--prose-line-height" ? "1.95" : ""),
    })) as unknown as typeof getComputedStyle;

    try {
      const solarized = COMMUNITY_THEME_PRESETS.find((p) => p.name.includes("Solarized"));
      expect(solarized).toBeDefined();
      if (!solarized) return;
      const applied = applyCustomThemeJson(JSON.stringify(solarized));
      expect(applied.ok).toBe(true);
      const exported = snapshotCurrentThemePack("Exported");
      expect(exported.fontPreset).toBe(solarized.fontPreset);
      expect(exported.backgroundPreset).toBe(solarized.backgroundPreset);
      expect(exported.cardStyle).toBe(solarized.cardStyle);
      expect(exported.layout?.["--prose-line-height"]).toBe("1.95");
      const revalidated = validateCustomThemeJson(JSON.stringify(exported));
      expect(revalidated.ok).toBe(true);
      applyCustomThemeJson("");
    } finally {
      globalThis.document = prevDoc;
      globalThis.getComputedStyle = prevGcs;
    }
  });
});
