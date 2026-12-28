/* ═══════════════════════════════════════════════════════════════════
   Theme SDK Schema Validator, Contrast Auditor & Safe CSS Builder
   （零依赖纯函数，兼容 schemaVersion 1 与 2）
   绝不接受原始 CSS 文本；仅允许白名单语义 CSS 自定义属性键、受控数值范围、
   内置样式枚举与安全颜色值，彻底杜绝 CSS 注入（url/expression/var/;/}/</style>）。
   ═══════════════════════════════════════════════════════════════════ */

export const CUSTOM_THEME_SCHEMA_VERSION = 2;
export const SUPPORTED_THEME_SCHEMA_VERSIONS = [1, 2] as const;
export const MAX_CUSTOM_THEME_JSON_LENGTH = 32_768;

export const CUSTOM_THEME_BASE_DESIGNS = ["classic", "apple", "pixel", "voxel"] as const;
export type CustomThemeBaseDesign = (typeof CUSTOM_THEME_BASE_DESIGNS)[number];

export const CUSTOM_THEME_FONT_PRESETS = ["system", "sans", "grotesk", "mono", "serif"] as const;
export type CustomThemeFontPreset = (typeof CUSTOM_THEME_FONT_PRESETS)[number];

export const CUSTOM_THEME_BACKGROUND_PRESETS = ["default", "none", "grid", "dots", "checker"] as const;
export type CustomThemeBackgroundPreset = (typeof CUSTOM_THEME_BACKGROUND_PRESETS)[number];

export const CUSTOM_THEME_CARD_STYLES = ["default", "flat", "outline", "elevated", "bevel"] as const;
export type CustomThemeCardStyle = (typeof CUSTOM_THEME_CARD_STYLES)[number];

export const CUSTOM_THEME_COLOR_TOKENS = [
  // 基础画布与表面阶梯
  "--background",
  "--background-secondary",
  "--surface",
  "--surface-secondary",
  "--surface-elevated",
  "--surface-container-lowest",
  "--surface-container-low",
  "--surface-container",
  "--surface-container-high",
  "--surface-container-highest",
  // 前景文字
  "--foreground",
  "--foreground-secondary",
  "--foreground-tertiary",
  // 品牌与容器
  "--primary",
  "--primary-foreground",
  "--primary-container",
  "--primary-container-foreground",
  "--secondary",
  "--secondary-foreground",
  "--secondary-container",
  "--secondary-container-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--tertiary",
  "--tertiary-container",
  "--tertiary-container-foreground",
  // 卡片、浮层、边框与侧栏
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--border",
  "--border-subtle",
  "--border-strong",
  "--input",
  "--ring",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
  "--sidebar-border",
  // 正文阅读、代码块、目录与系列
  "--prose-link",
  "--prose-link-hover",
  "--prose-link-underline",
  "--prose-quote-border",
  "--prose-quote-bg",
  "--code-bg",
  "--code-header-bg",
  "--code-title-bg",
  "--toc-active-border",
  "--toc-active-text",
  "--series-title",
  "--series-current-text",
  "--series-current-border",
  "--reaction-active-text",
  // 语义状态与图表
  "--success",
  "--warning",
  "--error",
  "--info",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
] as const;

export const CUSTOM_THEME_LAYOUT_TOKENS = [
  "--radius",
  "--radius-pill",
  "--material-blur",
  "--prose-line-height",
  "--grid-size",
] as const;

export type CustomThemeColorToken = (typeof CUSTOM_THEME_COLOR_TOKENS)[number];
export type CustomThemeLayoutToken = (typeof CUSTOM_THEME_LAYOUT_TOKENS)[number];
export type CustomThemeTokenKey = CustomThemeColorToken | CustomThemeLayoutToken;

const COLOR_TOKEN_SET = new Set<string>(CUSTOM_THEME_COLOR_TOKENS);
const LAYOUT_TOKEN_SET = new Set<string>(CUSTOM_THEME_LAYOUT_TOKENS);
const BASE_DESIGN_SET = new Set<string>(CUSTOM_THEME_BASE_DESIGNS);
const FONT_PRESET_SET = new Set<string>(CUSTOM_THEME_FONT_PRESETS);
const BG_PRESET_SET = new Set<string>(CUSTOM_THEME_BACKGROUND_PRESETS);
const CARD_STYLE_SET = new Set<string>(CUSTOM_THEME_CARD_STYLES);

export interface CustomThemePack {
  schemaVersion: 1 | 2;
  name: string;
  author?: string;
  description?: string;
  version?: string;
  license?: string;
  homepage?: string;
  tags?: string[];
  extends?: CustomThemeBaseDesign;
  fontPreset?: CustomThemeFontPreset;
  backgroundPreset?: CustomThemeBackgroundPreset;
  cardStyle?: CustomThemeCardStyle;
  light?: Partial<Record<CustomThemeColorToken, string>>;
  dark?: Partial<Record<CustomThemeColorToken, string>>;
  layout?: Partial<Record<CustomThemeLayoutToken, string>>;
}

export interface CustomThemeContrastCheck {
  mode: "light" | "dark";
  label: string;
  foregroundToken: CustomThemeColorToken;
  backgroundToken: CustomThemeColorToken;
  ratio: number;
  pass: boolean;
}

export interface CustomThemeValidationResult {
  ok: true;
  theme: CustomThemePack;
  warnings: string[];
  contrastChecks: CustomThemeContrastCheck[];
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
  const open = value.indexOf("(");
  const close = value.length - 1;
  if (open <= 0 || value[close] !== ")") return false;
  const fnName = value.slice(0, open).toLowerCase();
  if (
    fnName !== "rgb" &&
    fnName !== "rgba" &&
    fnName !== "hsl" &&
    fnName !== "hsla" &&
    fnName !== "oklch" &&
    fnName !== "oklab"
  ) {
    return false;
  }
  const body = value.slice(open + 1, close).trim();
  if (!body || body.includes("(") || body.includes(")")) return false;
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

/** 校验单项布局 Token 取值范围（零原始 CSS） */
export function isSafeLayoutValue(token: CustomThemeLayoutToken, raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 20) return false;
  if (DISALLOWED_FRAGMENTS.some((f) => value.toLowerCase().includes(f))) return false;

  if (token === "--radius") return isSafeCssRadius(value);
  if (token === "--radius-pill") {
    const m = value.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
    if (!m) return false;
    const num = Number(m[1]);
    return Number.isFinite(num) && num >= 0 && (m[2] === "px" ? num <= 999 : num <= 62.5);
  }
  if (token === "--material-blur") {
    const m = value.match(/^(\d+(?:\.\d+)?)px$/);
    if (!m) return false;
    const num = Number(m[1]);
    return Number.isFinite(num) && num >= 0 && num <= 40;
  }
  if (token === "--prose-line-height") {
    const num = Number(value);
    return /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(num) && num >= 1.4 && num <= 2.2;
  }
  if (token === "--grid-size") {
    const m = value.match(/^(\d+(?:\.\d+)?)px$/);
    if (!m) return false;
    const num = Number(m[1]);
    return Number.isFinite(num) && num >= 16 && num <= 160;
  }
  return false;
}

function isSafeHttpsUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 200) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function srgbChannelToLinear(c: number): number {
  const s = Math.min(1, Math.max(0, c));
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(c: number): number {
  const l = Math.min(1, Math.max(0, c));
  return l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
}

function parseAngleDeg(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  let result: number;
  if (t.endsWith("deg")) result = Number(t.slice(0, -3));
  else if (t.endsWith("turn")) result = Number(t.slice(0, -4)) * 360;
  else if (t.endsWith("grad")) result = Number(t.slice(0, -4)) * 0.9;
  else if (t.endsWith("rad")) result = (Number(t.slice(0, -3)) * 180) / Math.PI;
  else result = Number(t);
  return Number.isFinite(result) ? result : null;
}

function parseAlpha(raw: string | undefined): number | null {
  if (raw === undefined || !raw.trim()) return 1;
  const t = raw.trim();
  const n = t.endsWith("%") ? Number(t.slice(0, -1)) / 100 : Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, n));
}

function parseCssColorToSrgbRgba(raw: string): [number, number, number, number] | null {
  const value = raw.trim();
  if (!isSafeCssColor(value)) return null;

  if (value.startsWith("#")) {
    const clean = value.slice(1);
    let r: number;
    let g: number;
    let b: number;
    let a = 1;
    if (clean.length === 3 || clean.length === 4) {
      r = Number.parseInt(clean[0] + clean[0], 16) / 255;
      g = Number.parseInt(clean[1] + clean[1], 16) / 255;
      b = Number.parseInt(clean[2] + clean[2], 16) / 255;
      if (clean.length === 4) a = Number.parseInt(clean[3] + clean[3], 16) / 255;
    } else if (clean.length === 6 || clean.length === 8) {
      r = Number.parseInt(clean.slice(0, 2), 16) / 255;
      g = Number.parseInt(clean.slice(2, 4), 16) / 255;
      b = Number.parseInt(clean.slice(4, 6), 16) / 255;
      if (clean.length === 8) a = Number.parseInt(clean.slice(6, 8), 16) / 255;
    } else {
      return null;
    }
    return [r, g, b, a];
  }

  const open = value.indexOf("(");
  const fnName = value.slice(0, open).toLowerCase();
  const slashParts = value.slice(open + 1, -1).split("/");
  const body = slashParts[0].trim();
  const slashAlpha = slashParts.length > 1 ? slashParts[1].trim() : undefined;
  const parts = body.replace(/,/g, " ").split(/\s+/).filter(Boolean);
  if (parts.length < 3) return null;
  const alpha = parseAlpha(slashAlpha ?? parts[3]);
  if (alpha === null) return null;

  if (fnName === "rgb" || fnName === "rgba") {
    const ch = parts.slice(0, 3).map((p) => (p.endsWith("%") ? Number(p.slice(0, -1)) / 100 : Number(p) / 255));
    if (ch.some((v) => !Number.isFinite(v))) return null;
    return [Math.min(1, Math.max(0, ch[0])), Math.min(1, Math.max(0, ch[1])), Math.min(1, Math.max(0, ch[2])), alpha];
  }

  if (fnName === "hsl" || fnName === "hsla") {
    const h = parseAngleDeg(parts[0]);
    const s = parts[1].endsWith("%") ? Number(parts[1].slice(0, -1)) / 100 : Number(parts[1]);
    const l = parts[2].endsWith("%") ? Number(parts[2].slice(0, -1)) / 100 : Number(parts[2]);
    if (h === null || !Number.isFinite(s) || !Number.isFinite(l)) return null;
    const hue = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * Math.min(1, Math.max(0, s));
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0;
    let g = 0;
    let b = 0;
    if (hue < 60) [r, g, b] = [c, x, 0];
    else if (hue < 120) [r, g, b] = [x, c, 0];
    else if (hue < 180) [r, g, b] = [0, c, x];
    else if (hue < 240) [r, g, b] = [0, x, c];
    else if (hue < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [
      Math.min(1, Math.max(0, r + m)),
      Math.min(1, Math.max(0, g + m)),
      Math.min(1, Math.max(0, b + m)),
      alpha,
    ];
  }

  if (fnName === "oklch" || fnName === "oklab") {
    const L = parts[0].endsWith("%") ? Number(parts[0].slice(0, -1)) / 100 : Number(parts[0]);
    let a: number;
    let b: number;
    if (fnName === "oklch") {
      const C = parts[1].endsWith("%") ? (Number(parts[1].slice(0, -1)) / 100) * 0.4 : Number(parts[1]);
      const hDeg = parseAngleDeg(parts[2]);
      if (!Number.isFinite(L) || !Number.isFinite(C) || hDeg === null) return null;
      const rad = (hDeg * Math.PI) / 180;
      a = C * Math.cos(rad);
      b = C * Math.sin(rad);
    } else {
      a = parts[1].endsWith("%") ? (Number(parts[1].slice(0, -1)) / 100) * 0.4 : Number(parts[1]);
      b = parts[2].endsWith("%") ? (Number(parts[2].slice(0, -1)) / 100) * 0.4 : Number(parts[2]);
      if (!Number.isFinite(L) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    }
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
      linearChannelToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linearChannelToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linearChannelToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
      alpha,
    ];
  }

  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 计算任意安全颜色（Hex / RGB / HSL / OKLCH / OKLAB）的 WCAG 对比度；透明前景在 sRGB 空间与背景合成后再线性化 */
export function estimateColorContrast(foreground: string, background: string): number | null {
  const fg = parseCssColorToSrgbRgba(foreground);
  const bg = parseCssColorToSrgbRgba(background);
  if (!fg || !bg || bg[3] < 0.999) return null;
  const alpha = fg[3];
  const compositedSrgb: [number, number, number] = [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];
  const l1 = relativeLuminance([
    srgbChannelToLinear(compositedSrgb[0]),
    srgbChannelToLinear(compositedSrgb[1]),
    srgbChannelToLinear(compositedSrgb[2]),
  ]);
  const l2 = relativeLuminance([
    srgbChannelToLinear(bg[0]),
    srgbChannelToLinear(bg[1]),
    srgbChannelToLinear(bg[2]),
  ]);
  return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
}

/** 兼容旧导出名（现已支持 Hex / RGB / HSL / OKLCH / OKLAB） */
export function estimateHexContrast(foreground: string, background: string): number | null {
  return estimateColorContrast(foreground, background);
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

const CONTRAST_PAIRS: Array<{
  label: string;
  fg: CustomThemeColorToken;
  bg: CustomThemeColorToken;
  minRatio: number;
}> = [
  { label: "正文 / 画布", fg: "--foreground", bg: "--background", minRatio: 4.5 },
  { label: "正文 / 卡片", fg: "--foreground", bg: "--surface", minRatio: 4.5 },
  { label: "次要文字 / 画布", fg: "--muted-foreground", bg: "--background", minRatio: 4.5 },
  { label: "主按钮前景 / 主色", fg: "--primary-foreground", bg: "--primary", minRatio: 4.5 },
  { label: "正文链接 / 画布", fg: "--prose-link", bg: "--background", minRatio: 4.5 },
  { label: "容器文字 / 容器底", fg: "--primary-container-foreground", bg: "--primary-container", minRatio: 4.5 },
];

function collectContrastChecks(theme: CustomThemePack): {
  contrastChecks: CustomThemeContrastCheck[];
  warnings: string[];
} {
  const contrastChecks: CustomThemeContrastCheck[] = [];
  const warnings: string[] = [];

  for (const mode of ["light", "dark"] as const) {
    const map = theme[mode];
    if (!map) continue;
    for (const pair of CONTRAST_PAIRS) {
      const fg = map[pair.fg];
      const bg = map[pair.bg] ?? (pair.bg === "--surface" ? map["--card"] : undefined);
      if (!fg || !bg) continue;
      // 背景是否透明由 estimateColorContrast 解析实际 alpha 后决定（不按 "/" 字符串跳过）
      const ratio = estimateColorContrast(fg, bg);
      if (ratio === null) continue;
      const pass = ratio >= pair.minRatio;
      contrastChecks.push({
        mode,
        label: pair.label,
        foregroundToken: pair.fg,
        backgroundToken: pair.bg,
        ratio,
        pass,
      });
      if (!pass) {
        warnings.push(`${mode} 模式「${pair.label}」对比度仅 ${ratio}:1（建议 ≥ ${pair.minRatio}:1）`);
      }
    }
  }
  return { contrastChecks, warnings };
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
  if (record.schemaVersion !== 1 && record.schemaVersion !== 2) {
    return { ok: false, error: "仅支持 schemaVersion: 1 或 2" };
  }
  if (typeof record.name !== "string" || !record.name.trim() || record.name.trim().length > 48) {
    return { ok: false, error: "name 必须为 1–48 个字符的非空字符串" };
  }
  if (record.author !== undefined && (typeof record.author !== "string" || record.author.trim().length > 48)) {
    return { ok: false, error: "author 必须不超过 48 个字符" };
  }
  if (record.description !== undefined && (typeof record.description !== "string" || record.description.trim().length > 160)) {
    return { ok: false, error: "description 必须不超过 160 个字符" };
  }
  if (
    record.version !== undefined &&
    (typeof record.version !== "string" || !/^[0-9a-zA-Z._+-]{1,24}$/.test(record.version.trim()))
  ) {
    return { ok: false, error: "version 格式无效（仅允许 1–24 位字母、数字与 ._+-）" };
  }
  if (record.license !== undefined && (typeof record.license !== "string" || record.license.trim().length > 32)) {
    return { ok: false, error: "license 必须不超过 32 个字符" };
  }
  if (record.homepage !== undefined && (typeof record.homepage !== "string" || !isSafeHttpsUrl(record.homepage))) {
    return { ok: false, error: "homepage 必须是有效的 https:// 链接" };
  }

  let tags: string[] | undefined;
  if (record.tags !== undefined) {
    if (!Array.isArray(record.tags) || record.tags.length > 6) {
      return { ok: false, error: "tags 必须是最多 6 项的字符串数组" };
    }
    const cleaned: string[] = [];
    for (const item of record.tags) {
      if (typeof item !== "string" || !item.trim() || item.trim().length > 18) {
        return { ok: false, error: "tags 每项必须为 1–18 个字符的非空字符串" };
      }
      cleaned.push(item.trim());
    }
    if (cleaned.length > 0) tags = cleaned;
  }

  if (record.extends !== undefined && (typeof record.extends !== "string" || !BASE_DESIGN_SET.has(record.extends))) {
    return { ok: false, error: "extends 必须是 classic / apple / pixel / voxel 之一" };
  }
  if (record.fontPreset !== undefined && (typeof record.fontPreset !== "string" || !FONT_PRESET_SET.has(record.fontPreset))) {
    return { ok: false, error: "fontPreset 必须是 system / sans / grotesk / mono / serif 之一" };
  }
  if (
    record.backgroundPreset !== undefined &&
    (typeof record.backgroundPreset !== "string" || !BG_PRESET_SET.has(record.backgroundPreset))
  ) {
    return { ok: false, error: "backgroundPreset 必须是 default / none / grid / dots / checker 之一" };
  }
  if (record.cardStyle !== undefined && (typeof record.cardStyle !== "string" || !CARD_STYLE_SET.has(record.cardStyle))) {
    return { ok: false, error: "cardStyle 必须是 default / flat / outline / elevated / bevel 之一" };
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
      if (typeof val !== "string" || !isSafeLayoutValue(key as CustomThemeLayoutToken, val)) {
        return { ok: false, error: `layout.${key} 的值无效或超出安全范围` };
      }
      layout[key as CustomThemeLayoutToken] = val.trim();
    }
  }

  const hasPreset =
    (record.fontPreset && record.fontPreset !== "system") ||
    (record.backgroundPreset && record.backgroundPreset !== "default") ||
    (record.cardStyle && record.cardStyle !== "default");
  const hasAnyToken =
    Object.keys(lightRes.tokens).length > 0 ||
    Object.keys(darkRes.tokens).length > 0 ||
    Object.keys(layout).length > 0 ||
    Boolean(hasPreset);
  if (!hasAnyToken) {
    return { ok: false, error: "主题包未包含任何有效的 light / dark / layout Token 或样式预设" };
  }

  const theme: CustomThemePack = {
    schemaVersion: record.schemaVersion,
    name: record.name.trim(),
    ...(typeof record.author === "string" && record.author.trim() ? { author: record.author.trim() } : {}),
    ...(typeof record.description === "string" && record.description.trim()
      ? { description: record.description.trim() }
      : {}),
    ...(typeof record.version === "string" && record.version.trim() ? { version: record.version.trim() } : {}),
    ...(typeof record.license === "string" && record.license.trim() ? { license: record.license.trim() } : {}),
    ...(typeof record.homepage === "string" && record.homepage.trim() ? { homepage: record.homepage.trim() } : {}),
    ...(tags ? { tags } : {}),
    ...(record.extends ? { extends: record.extends as CustomThemeBaseDesign } : {}),
    ...(record.fontPreset ? { fontPreset: record.fontPreset as CustomThemeFontPreset } : {}),
    ...(record.backgroundPreset ? { backgroundPreset: record.backgroundPreset as CustomThemeBackgroundPreset } : {}),
    ...(record.cardStyle ? { cardStyle: record.cardStyle as CustomThemeCardStyle } : {}),
    ...(Object.keys(lightRes.tokens).length > 0 ? { light: lightRes.tokens } : {}),
    ...(Object.keys(darkRes.tokens).length > 0 ? { dark: darkRes.tokens } : {}),
    ...(Object.keys(layout).length > 0 ? { layout } : {}),
  };

  const { contrastChecks, warnings } = collectContrastChecks(theme);
  return {
    ok: true,
    theme,
    warnings,
    contrastChecks,
  };
}

const FONT_STACK_MAP: Record<CustomThemeFontPreset, { ui: string; display: string }> = {
  system: {
    ui: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Noto Sans SC", "PingFang SC", sans-serif',
    display: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", "Noto Sans SC", "PingFang SC", sans-serif',
  },
  sans: {
    ui: '"Work Sans", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "Noto Sans SC", sans-serif',
    display: '"Work Sans", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "Noto Sans SC", sans-serif',
  },
  grotesk: {
    ui: '"Work Sans", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "Noto Sans SC", sans-serif',
    display: '"Space Grotesk", "Work Sans", -apple-system, BlinkMacSystemFont, "Noto Sans SC", sans-serif',
  },
  mono: {
    ui: '"Cascadia Code", "Fira Code", Consolas, "SF Mono", ui-monospace, "Noto Sans SC", monospace',
    display: '"Cascadia Code", "Fira Code", Consolas, "SF Mono", ui-monospace, "Noto Sans SC", monospace',
  },
  serif: {
    ui: 'Georgia, "Noto Serif SC", "Source Han Serif SC", "Songti SC", "Times New Roman", serif',
    display: 'Georgia, "Noto Serif SC", "Source Han Serif SC", "Songti SC", "Times New Roman", serif',
  },
};

const ROOT_LAYOUT_SELECTOR = "html:root, html:root[data-mode], html:root[data-theme][data-mode]";
const lightSelector = () =>
  'html:root[data-mode="light"], html:root[data-theme][data-mode="light"], html:root[data-accent][data-theme][data-mode="light"]';
const darkSelector = () =>
  'html:root[data-mode="dark"], html:root[data-theme][data-mode="dark"], html:root[data-accent][data-theme][data-mode="dark"]';
const CARD_TARGET =
  'html:root[data-theme] [data-slot="card"], html:root[data-theme] article.glass-surface, html:root[data-theme] a.glass-surface, html:root[data-theme] .surface-card';

/**
 * 将已通过白名单校验的 CustomThemePack 序列化为高特异性受控 CSS。
 * 所有键、枚举与值均再次通过白名单校验，可安全写入 `<style id="monolith-custom-theme">`。
 */
export function buildCustomThemeCss(theme: CustomThemePack): string {
  const blocks: string[] = [];

  const renderDeclarations = (
    entries: Array<[string, string | undefined]>,
    validator: (key: string, val: string) => boolean,
  ) =>
    entries
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && validator(entry[0], entry[1]))
      .map(([key, value]) => `  ${key}: ${value};`)
      .join("\n");

  const layoutDecls: string[] = [];
  if (theme.layout) {
    const rendered = renderDeclarations(
      Object.entries(theme.layout).filter(([k]) => LAYOUT_TOKEN_SET.has(k)),
      (k, v) => isSafeLayoutValue(k as CustomThemeLayoutToken, v),
    );
    if (rendered) layoutDecls.push(rendered);
  }
  if (theme.fontPreset && FONT_PRESET_SET.has(theme.fontPreset)) {
    const stack = FONT_STACK_MAP[theme.fontPreset];
    layoutDecls.push(`  --font-ui: ${stack.ui};\n  --font-display: ${stack.display};`);
  }
  if (layoutDecls.length > 0) {
    blocks.push(`${ROOT_LAYOUT_SELECTOR} {\n${layoutDecls.join("\n")}\n}`);
  }

  if (theme.light) {
    const decls = renderDeclarations(
      Object.entries(theme.light).filter(([k]) => COLOR_TOKEN_SET.has(k)),
      (_k, v) => isSafeCssColor(v),
    );
    if (decls) blocks.push(`${lightSelector()} {\n${decls}\n}`);
  }
  if (theme.dark) {
    const decls = renderDeclarations(
      Object.entries(theme.dark).filter(([k]) => COLOR_TOKEN_SET.has(k)),
      (_k, v) => isSafeCssColor(v),
    );
    if (decls) blocks.push(`${darkSelector()} {\n${decls}\n}`);
  }

  if (theme.layout?.["--prose-line-height"] && isSafeLayoutValue("--prose-line-height", theme.layout["--prose-line-height"])) {
    blocks.push(`html:root[data-theme] .prose-monolith {\n  line-height: ${theme.layout["--prose-line-height"]};\n}`);
  }

  if (theme.layout?.["--radius"] && isSafeCssRadius(theme.layout["--radius"])) {
    blocks.push(`${CARD_TARGET} {\n  border-radius: ${theme.layout["--radius"]};\n}`);
  }

  if (theme.backgroundPreset && theme.backgroundPreset !== "default" && BG_PRESET_SET.has(theme.backgroundPreset)) {
    if (theme.backgroundPreset === "none") {
      blocks.push("html:root[data-theme][data-mode] body {\n  background-image: none;\n}");
    } else if (theme.backgroundPreset === "grid") {
      blocks.push(
        "html:root[data-theme][data-mode] body {\n  background-image: linear-gradient(to right, var(--page-grid-x) 1px, transparent 1px), linear-gradient(to bottom, var(--page-grid-y) 1px, transparent 1px);\n  background-size: var(--grid-size, 64px) var(--grid-size, 64px);\n  background-position: center top;\n}",
      );
    } else if (theme.backgroundPreset === "dots") {
      blocks.push(
        "html:root[data-theme][data-mode] body {\n  background-image: radial-gradient(color-mix(in oklch, var(--primary) 22%, transparent) 1.5px, transparent 1.5px);\n  background-size: var(--grid-size, 28px) var(--grid-size, 28px);\n  background-position: center top;\n}",
      );
    } else if (theme.backgroundPreset === "checker") {
      blocks.push(
        "html:root[data-theme][data-mode] body {\n  background-image: conic-gradient(color-mix(in oklch, var(--foreground) 4%, transparent) 90deg, color-mix(in oklch, var(--foreground) 1%, transparent) 90deg 180deg, color-mix(in oklch, var(--foreground) 4%, transparent) 180deg 270deg, color-mix(in oklch, var(--foreground) 1%, transparent) 270deg);\n  background-size: var(--grid-size, 32px) var(--grid-size, 32px);\n  background-position: 0 0;\n}",
      );
    }
  }

  if (theme.cardStyle && theme.cardStyle !== "default" && CARD_STYLE_SET.has(theme.cardStyle)) {
    if (theme.cardStyle === "flat") {
      blocks.push(`${CARD_TARGET} {\n  box-shadow: none;\n  border-color: var(--border-subtle, var(--border));\n}`);
    } else if (theme.cardStyle === "outline") {
      blocks.push(`${CARD_TARGET} {\n  box-shadow: none;\n  border: 1px solid var(--border);\n}`);
    } else if (theme.cardStyle === "elevated") {
      blocks.push(
        `${CARD_TARGET} {\n  border-color: var(--border-subtle, var(--border));\n  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 12px 28px -14px rgba(0, 0, 0, 0.28);\n}`,
      );
    } else if (theme.cardStyle === "bevel") {
      blocks.push(
        `${CARD_TARGET} {\n  border: 2px solid var(--border);\n  box-shadow: inset 3px 3px 0 0 color-mix(in oklch, var(--foreground) 22%, transparent), inset -3px -3px 0 0 color-mix(in oklch, var(--background) 70%, transparent), 4px 4px 0 0 rgba(0, 0, 0, 0.26);\n}`,
      );
    }
  }

  return blocks.join("\n");
}
