import { describe, expect, it } from "vitest";
import {
  DEFAULT_READING_PREFERENCES,
  clampReadingFontSize,
  clampReadingLineHeight,
  clampReadingMaxWidth,
  estimateReadingMinutes,
  normalizeReadingPreferences,
  shouldIgnoreReadingShortcut,
} from "../src/lib/reading-mode";

describe("reading-mode helpers", () => {
  it("归一化非法偏好值并限制字号、行距、宽度边界", () => {
    expect(clampReadingFontSize(10)).toBe(14);
    expect(clampReadingFontSize(40)).toBe(24);
    expect(clampReadingLineHeight(1.0)).toBe(1.4);
    expect(clampReadingLineHeight(5.0)).toBe(3.0);
    expect(clampReadingMaxWidth(320)).toBe(500);
    expect(clampReadingMaxWidth(1800)).toBe(1200);

    const normalized = normalizeReadingPreferences({
      theme: "sepia",
      fontFamily: "serif",
      fontSize: 99,
      lineHeight: 0.5,
      maxWidth: 663,
    });
    expect(normalized).toEqual({
      theme: "sepia",
      fontFamily: "serif",
      fontSize: 24,
      lineHeight: 1.4,
      maxWidth: 660,
    });

    expect(normalizeReadingPreferences({ theme: "invalid" })).toEqual(DEFAULT_READING_PREFERENCES);
  });

  it("在表单输入控件及可编辑节点上屏蔽快捷键", () => {
    expect(shouldIgnoreReadingShortcut({ tagName: "input" })).toBe(true);
    expect(shouldIgnoreReadingShortcut({ tagName: "TEXTAREA" })).toBe(true);
    expect(shouldIgnoreReadingShortcut({ tagName: "SELECT" })).toBe(true);
    expect(shouldIgnoreReadingShortcut({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(shouldIgnoreReadingShortcut({ tagName: "DIV" })).toBe(false);
    expect(shouldIgnoreReadingShortcut(null)).toBe(false);
  });

  it("估算阅读时长对中英文均有合理下限与计数", () => {
    expect(estimateReadingMinutes("")).toBe(1);
    expect(estimateReadingMinutes("一段简短正文。")).toBe(1);
    const longZh = "测试字数".repeat(260); // 1040 字 -> ceil(2.6) = 3
    expect(estimateReadingMinutes(longZh)).toBe(3);
  });
});
