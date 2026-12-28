import { describe, expect, it } from "vitest";
import {
  decodeHomeLayoutShareCode,
  encodeHomeLayoutShareCode,
  getPresetHomeLayout,
  HOME_BLOCK_IDS,
  HOME_LAYOUT_MAX_BYTES,
  HOME_LAYOUT_PRESET_IDS,
  HOME_LAYOUT_SHARE_PREFIX,
  resolveEffectiveHomeLayout,
  validateHomeLayoutJson,
} from "../src/lib/home-layout";

describe("home-layout schema & presets", () => {
  it("contains all 11 blocks in every built-in preset", () => {
    for (const presetId of HOME_LAYOUT_PRESET_IDS) {
      const preset = getPresetHomeLayout(presetId);
      expect(preset.version).toBe(1);
      expect(preset.preset).toBe(presetId);
      const ids = preset.blocks.map((block) => block.id);
      expect(new Set(ids).size).toBe(HOME_BLOCK_IDS.length);
      for (const id of HOME_BLOCK_IDS) {
        expect(ids).toContain(id);
      }
      const roundTrip = validateHomeLayoutJson(JSON.stringify(preset));
      expect(roundTrip.ok).toBe(true);
    }
  });

  it("defaults safely to classic when site JSON is empty or invalid", () => {
    expect(resolveEffectiveHomeLayout("", null).layout.preset).toBe("classic");
    expect(resolveEffectiveHomeLayout("{broken", null).layout.preset).toBe("classic");
    expect(resolveEffectiveHomeLayout("", null).source).toBe("default");
  });

  it("prioritizes visitor override only when visitor DIY is enabled", () => {
    const site = JSON.stringify(getPresetHomeLayout("editorial"));
    const visitor = getPresetHomeLayout("bento");

    const enabled = resolveEffectiveHomeLayout(site, visitor, true);
    expect(enabled.source).toBe("visitor");
    expect(enabled.layout.preset).toBe("bento");

    const disabled = resolveEffectiveHomeLayout(site, visitor, false);
    expect(disabled.source).toBe("site");
    expect(disabled.layout.preset).toBe("editorial");
  });

  it("round-trips mlayout1 share codes cleanly", () => {
    const layout = getPresetHomeLayout("bento");
    layout.articleOverrides["edge-stele"] = { colSpan: 6, height: 280, order: 0 };
    const code = encodeHomeLayoutShareCode(layout);
    expect(code.startsWith(HOME_LAYOUT_SHARE_PREFIX)).toBe(true);

    const decoded = decodeHomeLayoutShareCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.layout).toEqual(layout);
  });

  it("rejects oversized payloads, wrong versions, and strips unknown blocks or unsafe slugs", () => {
    expect(validateHomeLayoutJson("x".repeat(HOME_LAYOUT_MAX_BYTES + 1)).ok).toBe(false);
    expect(validateHomeLayoutJson(JSON.stringify({ version: 2, blocks: [] })).ok).toBe(false);
    expect(decodeHomeLayoutShareCode("invalid-code").ok).toBe(false);

    const dirty = validateHomeLayoutJson(JSON.stringify({
      version: 1,
      preset: "bento",
      surfaceStyle: "soft",
      blocks: [
        { id: "hero", visible: true, colSpan: 99, rowSpan: 0 },
        { id: "<script>alert(1)</script>", visible: true, colSpan: 6, rowSpan: 1 },
      ],
      articleOverrides: {
        "valid-post_1": { colSpan: 2, height: 999, order: -5 },
        "中文": { colSpan: 6, height: 240, order: 1 },
        "post.md": { colSpan: 8, height: 260, order: 2 },
        "../../evil": { colSpan: 6, height: 220, order: 0 },
        "a/b": { colSpan: 6, height: 220, order: 0 },
      },
    }));
    expect(dirty.ok).toBe(true);
    if (!dirty.ok) return;

    const hero = dirty.layout.blocks.find((b) => b.id === "hero");
    expect(hero?.colSpan).toBe(12);
    expect(hero?.rowSpan).toBe(1);
    expect(dirty.layout.blocks.some((b) => b.id.includes("script"))).toBe(false);
    expect(dirty.layout.blocks.length).toBe(HOME_BLOCK_IDS.length);
    expect(dirty.layout.articleOverrides["../../evil"]).toBeUndefined();
    expect(dirty.layout.articleOverrides["a/b"]).toBeUndefined();
    expect(dirty.layout.articleOverrides["中文"]).toEqual({ colSpan: 6, height: 240, order: 1 });
    expect(dirty.layout.articleOverrides["post.md"]).toEqual({ colSpan: 8, height: 260, order: 2 });
    expect(dirty.layout.articleOverrides["valid-post_1"]).toEqual({
      colSpan: 4,
      height: 420,
      order: 0,
    });
    expect(dirty.warnings.length).toBeGreaterThan(0);
  });
});
