export type ReadingTheme = "light" | "sepia" | "dark" | "system";
export type FontFamily = "sans" | "serif";

export interface ReadingPreferences {
  theme: ReadingTheme;
  fontFamily: FontFamily;
  fontSize: number;
  lineHeight: number;
  maxWidth: number;
}

export const DEFAULT_READING_PREFERENCES: ReadingPreferences = {
  theme: "system",
  fontFamily: "sans",
  fontSize: 17,
  lineHeight: 2.0,
  maxWidth: 780,
};

export function clampReadingFontSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_READING_PREFERENCES.fontSize;
  return Math.min(24, Math.max(14, Math.round(value)));
}

export function clampReadingLineHeight(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_READING_PREFERENCES.lineHeight;
  return Math.min(3.0, Math.max(1.4, Number(value.toFixed(1))));
}

export function clampReadingMaxWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_READING_PREFERENCES.maxWidth;
  return Math.min(1200, Math.max(500, Math.round(value / 10) * 10));
}

export function normalizeReadingPreferences(raw: unknown): ReadingPreferences {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_READING_PREFERENCES };
  const input = raw as Partial<ReadingPreferences>;
  const theme: ReadingTheme =
    input.theme === "light" || input.theme === "sepia" || input.theme === "dark" || input.theme === "system"
      ? input.theme
      : DEFAULT_READING_PREFERENCES.theme;
  const fontFamily: FontFamily =
    input.fontFamily === "serif" || input.fontFamily === "sans"
      ? input.fontFamily
      : DEFAULT_READING_PREFERENCES.fontFamily;

  return {
    theme,
    fontFamily,
    fontSize: clampReadingFontSize(Number(input.fontSize)),
    lineHeight: clampReadingLineHeight(Number(input.lineHeight)),
    maxWidth: clampReadingMaxWidth(Number(input.maxWidth)),
  };
}

/**
 * 避免在输入框或可编辑区域内按下快捷键（如 r）误触阅读模式。
 */
export function shouldIgnoreReadingShortcut(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "OPTION";
}

/**
 * 估算文章预计阅读时间（中英混排粗估：中文约 400 字/分，英文约 220 词/分，保底 1 分钟）。
 */
export function estimateReadingMinutes(markdown: string): number {
  const plain = (markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`_\-[\]()!]/g, " ")
    .trim();
  if (!plain) return 1;
  const cjkChars = (plain.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) || []).length;
  const latinWords = plain
    .replace(/[\u4e00-\u9fff\u3040-\u30ff]/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  const minutes = Math.ceil(cjkChars / 400 + latinWords / 220);
  return Math.max(1, minutes);
}
