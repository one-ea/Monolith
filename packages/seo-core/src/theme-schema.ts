/* ═══════════════════════════════════════════════════════════════════
   Theme SDK Schema Validator & Safe CSS Builder（零依赖纯函数）
   绝不接受原始 CSS 文本；仅允许白名单语义 CSS 自定义属性键与安全颜色/圆角值，
   彻底杜绝 CSS 注入（url/expression/var/;/}/</style> 等载荷）。
   ═══════════════════════════════════════════════════════════════════ */

export const CUSTOM_THEME_SCHEMA_VERSION = 1;
export const MAX_CUSTOM_THEME_JSON_LENGTH = 16_384;

export const CUSTOM_THEME_COLOR_TOKENS = [
  "--background",
  "--foreground",
  "--foreground-secondary",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--border",
  "--ring",
  "--surface",
  "--surface-container",
  "--surface-container-low",
] as const;

export const CUSTOM_THEME_LAYOUT_TOKENS = ["--radius"] as const;

export type CustomThemeColorToken = (typeof CUSTOM_THEME_COLOR_TOKENS)[number];
export type CustomThemeLayoutToken = (typeof CUSTOM_THEME_LAYOUT_TOKENS)[number];
export type CustomThemeTokenKey = CustomThemeColorToken | CustomThemeLayoutToken;

const COLOR_TOKEN_SET = new Set<string>(CUSTOM_THEME_COLOR_TOKENS);
const LAYOUT_TOKEN_SET = new Set<string>(CUSTOM_THEME_LAYOUT_TOKENS);

export interface CustomThemePack {
  schemaVersion: 1;
  name: string;
  author?: string;
  light?: Partial<Record<CustomThemeColorToken, string>>;
  dark?: Partial<Record<CustomThemeColorToken, string>>;
  layout?: Partial<Record<CustomThemeLayoutToken, string>>;
}

export interface CustomThemeValidationResult {
  ok: true;
  theme: CustomThemePack;
  warnings: string[];
}

export interface CustomThemeValidationError {
  ok: false;
  error: string;
}

const DISALLOWED_FRAGMENTS = [";", "{", "}", "<", ">", "\\", "/*", "*/", "url(", "expression(", "var(", "import", "@"];

/** 仅允许常见的安全 CSS 颜色表示（Hex / RGB / HSL / OKLCH / OKLAB） */
export function isSafeCssColor(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 80) return false;
  const lower = value.toLowerCase();
  if (DISALLOWED_FRAGMENTS.some((fragment) => lower.includes(fragment))) return false;

  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
    return true;
  }
  const fnMatch = value.match(/^(rgba?|hsla?|oklch|oklab)\(([0-9.%+\s/,a-z-]+)\)$/i);
  if (!fnMatch) return false;
  // 括号内只允许数字、小数点、百分号、正负号、斜杠、逗号、空白及度/弧度单位（禁止嵌套函数与字母关键字滥用）
  const body = fnMatch[2].trim();
  return /^[0-9.,/\s%+-]+(?:deg|rad|turn|grad)?[0-9.,/\s%+-]*$/i.test(body);
}

/** 仅允许受控圆角值（0–32px 或 0–2rem） */
export function isSafeCssRadius(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 16) return false;
  const match = value.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
  if (!match) return false;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < 0) return false;
  return match[2] === "px" ? num <= 32 : num <= 2;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3 || clean.length === 4) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6 || clean.length === 8) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** 仅针对纯 Hex 颜色估算 WCAG 对比度；其它颜色空间返回 null 交由浏览器实测 */
export function estimateHexContrast(foreground: string, background: string): number | null {
  const fg = parseHexToRgb(foreground);
  const bg = parseHexToRgb(background);
  if (!fg || !bg) return null;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function collectModeTokens(
  raw: unknown,
  modeName: "light" | "dark",
): { ok: true; tokens: Partial<Record<CustomThemeColorToken, string>> } | CustomThemeValidationError {
  if (raw === undefined) return { ok: true, tokens: {} };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: `${modeName} 必须是对象映射` };
  }
  const tokens: Partial<Record<CustomThemeColorToken, string>> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!COLOR_TOKEN_SET.has(key)) {
      return { ok: false, error: `${modeName} 包含不支持的 Token：${key}` };
    }
    if (typeof val !== "string" || !isSafeCssColor(val)) {
      return { ok: false, error: `${modeName}.${key} 的颜色值无效或不安全` };
    }
    tokens[key as CustomThemeColorToken] = val.trim();
  }
  return { ok: true, tokens };
}

function collectWarnings(theme: CustomThemePack): string[] {
  const warnings: string[] = [];
  for (const mode of ["light", "dark"] as const) {
    const map = theme[mode];
    if (!map) continue;
    const bg = map["--background"];
    const fg = map["--foreground"];
    const mutedFg = map["--muted-foreground"];
    if (bg && fg) {
      const ratio = estimateHexContrast(fg, bg);
      if (ratio !== null && ratio < 4.5) {
        warnings.push(`${mode} 模式正文与背景对比度仅 ${ratio}:1（建议 ≥ 4.5:1）`);
      }
    }
    if (bg && mutedFg) {
      const ratio = estimateHexContrast(mutedFg, bg);
      if (ratio !== null && ratio < 4.5) {
        warnings.push(`${mode} 模式次要文字与背景对比度仅 ${ratio}:1（建议 ≥ 4.5:1）`);
      }
    }
  }
  return warnings;
}

export function validateCustomThemeJson(
  rawJson: string,
): CustomThemeValidationResult | CustomThemeValidationError {
  const trimmed = (rawJson || "").trim();
  if (!trimmed) {
    return { ok: false, error: "主题 JSON 不能为空" };
  }
  if (trimmed.length > MAX_CUSTOM_THEME_JSON_LENGTH) {
    return { ok: false, error: `主题 JSON 超过上限（${MAX_CUSTOM_THEME_JSON_LENGTH} 字符）` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "JSON 解析失败，请检查语法" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "主题包根节点必须是 JSON 对象" };
  }

  const record = parsed as Record<string, unknown>;
  if (record.schemaVersion !== CUSTOM_THEME_SCHEMA_VERSION) {
    return { ok: false, error: `仅支持 schemaVersion: ${CUSTOM_THEME_SCHEMA_VERSION}` };
  }
  if (typeof record.name !== "string" || !record.name.trim() || record.name.trim().length > 48) {
    return { ok: false, error: "name 必须为 1–48 个字符的非空字符串" };
  }
  if (record.author !== undefined && (typeof record.author !== "string" || record.author.trim().length > 48)) {
    return { ok: false, error: "author 必须不超过 48 个字符" };
  }

  const lightRes = collectModeTokens(record.light, "light");
  if (!lightRes.ok) return lightRes;
  const darkRes = collectModeTokens(record.dark, "dark");
  if (!darkRes.ok) return darkRes;

  const layout: Partial<Record<CustomThemeLayoutToken, string>> = {};
  if (record.layout !== undefined) {
    if (!record.layout || typeof record.layout !== "object" || Array.isArray(record.layout)) {
      return { ok: false, error: "layout 必须是对象映射" };
    }
    for (const [key, val] of Object.entries(record.layout as Record<string, unknown>)) {
      if (!LAYOUT_TOKEN_SET.has(key)) {
        return { ok: false, error: `layout 包含不支持的 Token：${key}` };
      }
      if (typeof val !== "string" || !isSafeCssRadius(val)) {
        return { ok: false, error: `layout.${key} 的值无效（仅支持 0–32px 或 0–2rem）` };
      }
      layout[key as CustomThemeLayoutToken] = val.trim();
    }
  }

  const hasAnyToken =
    Object.keys(lightRes.tokens).length > 0 ||
    Object.keys(darkRes.tokens).length > 0 ||
    Object.keys(layout).length > 0;
  if (!hasAnyToken) {
    return { ok: false, error: "主题包未包含任何有效的 light / dark / layout Token" };
  }

  const theme: CustomThemePack = {
    schemaVersion: 1,
    name: record.name.trim(),
    ...(typeof record.author === "string" && record.author.trim() ? { author: record.author.trim() } : {}),
    ...(Object.keys(lightRes.tokens).length > 0 ? { light: lightRes.tokens } : {}),
    ...(Object.keys(darkRes.tokens).length > 0 ? { dark: darkRes.tokens } : {}),
    ...(Object.keys(layout).length > 0 ? { layout } : {}),
  };

  return {
    ok: true,
    theme,
    warnings: collectWarnings(theme),
  };
}

/**
 * 将已通过白名单校验的 CustomThemePack 序列化为最小受控 CSS。
 * 所有键与值均再次通过白名单校验，可用于 `<style id="monolith-custom-theme">`。
 */
export function buildCustomThemeCss(theme: CustomThemePack): string {
  const blocks: string[] = [];

  const renderDeclarations = (
    entries: Array<[string, string | undefined]>,
    validator: (val: string) => boolean,
  ) =>
    entries
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && validator(entry[1]))
      .map(([key, value]) => `  ${key}: ${value};`)
      .join("\n");

  if (theme.layout) {
    const decls = renderDeclarations(
      Object.entries(theme.layout).filter(([k]) => LAYOUT_TOKEN_SET.has(k)),
      isSafeCssRadius,
    );
    if (decls) blocks.push(`:root {\n${decls}\n}`);
  }
  if (theme.light) {
    const decls = renderDeclarations(
      Object.entries(theme.light).filter(([k]) => COLOR_TOKEN_SET.has(k)),
      isSafeCssColor,
    );
    if (decls) blocks.push(`:root[data-mode="light"] {\n${decls}\n}`);
  }
  if (theme.dark) {
    const decls = renderDeclarations(
      Object.entries(theme.dark).filter(([k]) => COLOR_TOKEN_SET.has(k)),
      isSafeCssColor,
    );
    if (decls) blocks.push(`:root[data-mode="dark"] {\n${decls}\n}`);
  }

  return blocks.join("\n");
}
