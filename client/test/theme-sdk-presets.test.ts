import { describe, expect, it } from "vitest";
import { buildCustomThemeCss, validateCustomThemeJson } from "@monolith/seo-core";
import {
  COMMUNITY_THEME_PRESETS,
  decodeThemePackShareCode,
  encodeThemePackShareCode,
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
