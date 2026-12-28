import {
  buildCustomThemeCss,
  CUSTOM_THEME_BASE_DESIGNS,
  CUSTOM_THEME_COLOR_TOKENS,
  CUSTOM_THEME_LAYOUT_TOKENS,
  CUSTOM_THEME_SCHEMA_VERSION,
  isSafeLayoutValue,
  validateCustomThemeJson,
  type CustomThemeBaseDesign,
  type CustomThemeColorToken,
  type CustomThemeContrastCheck,
  type CustomThemeLayoutToken,
  type CustomThemePack,
} from "@monolith/seo-core";

const CUSTOM_THEME_STYLE_ID = "monolith-custom-theme";
export const THEME_SHARE_CODE_PREFIX = "mtheme2:";
const MAX_SHARE_CODE_LENGTH = 48_000;

let activeAppliedPresets: Pick<CustomThemePack, "fontPreset" | "backgroundPreset" | "cardStyle"> | null = null;

/** 受控应用自定义主题 JSON（仅在通过严格白名单校验后注入 `<style>` 的 `textContent`） */
export function applyCustomThemeJson(
  rawJson: string,
): { ok: boolean; error?: string; warnings?: string[]; contrastChecks?: CustomThemeContrastCheck[] } {
  if (typeof document === "undefined") return { ok: true };
  const existing = document.getElementById(CUSTOM_THEME_STYLE_ID);
  const trimmed = (rawJson || "").trim();
  if (!trimmed) {
    activeAppliedPresets = null;
    existing?.remove();
    return { ok: true };
  }

  const result = validateCustomThemeJson(trimmed);
  if (!result.ok) {
    activeAppliedPresets = null;
    existing?.remove();
    return { ok: false, error: result.error };
  }

  activeAppliedPresets = {
    ...(result.theme.fontPreset ? { fontPreset: result.theme.fontPreset } : {}),
    ...(result.theme.backgroundPreset ? { backgroundPreset: result.theme.backgroundPreset } : {}),
    ...(result.theme.cardStyle ? { cardStyle: result.theme.cardStyle } : {}),
  };

  const css = buildCustomThemeCss(result.theme);
  if (!css) {
    existing?.remove();
    return { ok: true, warnings: result.warnings, contrastChecks: result.contrastChecks };
  }

  let styleEl = existing as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = CUSTOM_THEME_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css;
  return { ok: true, warnings: result.warnings, contrastChecks: result.contrastChecks };
}

/** 采样当前页面计算后的语义 Token，导出为标准 Theme SDK v2 JSON 模板 */
export function snapshotCurrentThemePack(name: string, author = "Monolith"): CustomThemePack {
  const mode: "dark" | "light" =
    typeof document !== "undefined" && document.documentElement.getAttribute("data-mode") === "light"
      ? "light"
      : "dark";

  const rawDesign =
    typeof document !== "undefined" ? document.documentElement.getAttribute("data-theme") || "" : "";
  const extendsDesign = (CUSTOM_THEME_BASE_DESIGNS as readonly string[]).includes(rawDesign)
    ? (rawDesign as CustomThemeBaseDesign)
    : undefined;

  const captured: Partial<Record<CustomThemeColorToken, string>> = {};
  const layout: Partial<Record<CustomThemeLayoutToken, string>> = {};
  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const styles = getComputedStyle(document.documentElement);
    for (const key of CUSTOM_THEME_COLOR_TOKENS) {
      const value = styles.getPropertyValue(key).trim();
      if (value) captured[key] = value;
    }
    for (const key of CUSTOM_THEME_LAYOUT_TOKENS) {
      const value = styles.getPropertyValue(key).trim();
      if (!value) continue;
      if (isSafeLayoutValue(key, value)) {
        layout[key] = value;
      }
    }
  }

  if (Object.keys(captured).length === 0) {
    captured["--background"] = mode === "light" ? "#f6f8fa" : "#0d1117";
    captured["--foreground"] = mode === "light" ? "#1f2328" : "#e6edf3";
    captured["--primary"] = mode === "light" ? "#0969da" : "#58a6ff";
  }

  if (!layout["--radius"]) layout["--radius"] = "8px";

  return {
    schemaVersion: CUSTOM_THEME_SCHEMA_VERSION,
    name: name.trim() || "Custom Monolith Theme",
    author: author.trim() || undefined,
    version: "1.0.0",
    license: "MIT",
    ...(extendsDesign ? { extends: extendsDesign } : {}),
    ...(activeAppliedPresets?.fontPreset ? { fontPreset: activeAppliedPresets.fontPreset } : {}),
    ...(activeAppliedPresets?.backgroundPreset ? { backgroundPreset: activeAppliedPresets.backgroundPreset } : {}),
    ...(activeAppliedPresets?.cardStyle ? { cardStyle: activeAppliedPresets.cardStyle } : {}),
    [mode]: captured,
    layout,
  };
}

/** 将已校验的主题包编码为可粘贴分享的短码（UTF-8 Base64URL，无外部网络依赖） */
export function encodeThemePackShareCode(pack: CustomThemePack): string {
  const json = JSON.stringify(pack);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${THEME_SHARE_CODE_PREFIX}${base64}`;
}

/** 解码分享码并严格通过 Theme SDK 白名单校验 */
export function decodeThemePackShareCode(
  code: string,
): { ok: true; json: string; theme: CustomThemePack } | { ok: false; error: string } {
  const trimmed = (code || "").trim();
  if (!trimmed.startsWith(THEME_SHARE_CODE_PREFIX)) {
    return { ok: false, error: `分享码须以 ${THEME_SHARE_CODE_PREFIX} 开头` };
  }
  if (trimmed.length > MAX_SHARE_CODE_LENGTH) {
    return { ok: false, error: "分享码长度超出上限" };
  }
  const encoded = trimmed.slice(THEME_SHARE_CODE_PREFIX.length);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return { ok: false, error: "分享码包含非法字符" };
  }
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const validation = validateCustomThemeJson(json);
    if (!validation.ok) return { ok: false, error: validation.error };
    return { ok: true, json: JSON.stringify(validation.theme, null, 2), theme: validation.theme };
  } catch {
    return { ok: false, error: "分享码解析失败，请确认复制完整" };
  }
}

/** 内置社区示范主题包（全部通过 AA 对比度校验，支持一键预览与二次创作） */
export const COMMUNITY_THEME_PRESETS: readonly CustomThemePack[] = [
  {
    schemaVersion: 2,
    name: "Tokyo Night",
    author: "Monolith Community",
    description: "冷靛夜景与晴空日间配色，克制网格氛围，适合工程长文。",
    version: "1.0.0",
    license: "MIT",
    tags: ["night", "indigo", "dev"],
    extends: "classic",
    fontPreset: "grotesk",
    backgroundPreset: "grid",
    cardStyle: "outline",
    dark: {
      "--background": "#1a1b26",
      "--surface": "#24283b",
      "--card": "#24283b",
      "--card-foreground": "#c0caf5",
      "--popover": "#24283b",
      "--popover-foreground": "#c0caf5",
      "--foreground": "#d5defd",
      "--foreground-secondary": "#a9b1d6",
      "--muted": "#292e42",
      "--muted-foreground": "#a9b1d6",
      "--primary": "#7aa2f7",
      "--primary-foreground": "#16161e",
      "--primary-container": "#2f3a5c",
      "--primary-container-foreground": "#c9d7ff",
      "--border": "#3b4261",
      "--border-subtle": "#2f3549",
      "--ring": "#7aa2f7",
      "--prose-link": "#7dcfff",
      "--prose-link-hover": "#b4f9f8",
      "--prose-quote-border": "#7aa2f7",
      "--code-bg": "#16161e",
      "--code-header-bg": "#1f2335",
      "--sidebar": "#16161e",
    },
    light: {
      "--background": "#e9ecf5",
      "--surface": "#f7f8fc",
      "--card": "#f7f8fc",
      "--card-foreground": "#1f2335",
      "--popover": "#ffffff",
      "--popover-foreground": "#1f2335",
      "--foreground": "#1f2335",
      "--foreground-secondary": "#444c66",
      "--muted": "#dde2f0",
      "--muted-foreground": "#444c66",
      "--primary": "#2959aa",
      "--primary-foreground": "#ffffff",
      "--primary-container": "#dce5f7",
      "--primary-container-foreground": "#1e3f7a",
      "--border": "#c5cde0",
      "--border-subtle": "#d5dceb",
      "--ring": "#2959aa",
      "--prose-link": "#2454a6",
      "--prose-link-hover": "#1b3f7e",
      "--prose-quote-border": "#2959aa",
      "--code-bg": "#eef1f8",
      "--code-header-bg": "#e0e5f2",
      "--sidebar": "#e1e5f0",
    },
    layout: {
      "--radius": "10px",
      "--grid-size": "64px",
      "--prose-line-height": "1.85",
    },
  },
  {
    schemaVersion: 2,
    name: "Catppuccin",
    author: "Monolith Community",
    description: "柔和 Mocha / Latte 粉彩搭配点阵底纹与抬升卡片，适配 Mochi 手感。",
    version: "1.0.0",
    license: "MIT",
    tags: ["pastel", "soft", "mochi"],
    extends: "pixel",
    fontPreset: "system",
    backgroundPreset: "dots",
    cardStyle: "elevated",
    dark: {
      "--background": "#1e1e2e",
      "--surface": "#29293d",
      "--card": "#29293d",
      "--card-foreground": "#cdd6f4",
      "--popover": "#313244",
      "--popover-foreground": "#cdd6f4",
      "--foreground": "#dce2f8",
      "--foreground-secondary": "#bac2de",
      "--muted": "#313244",
      "--muted-foreground": "#bac2de",
      "--primary": "#cba6f7",
      "--primary-foreground": "#1e1e2e",
      "--primary-container": "#423659",
      "--primary-container-foreground": "#f0e1ff",
      "--border": "#45475a",
      "--border-subtle": "#36384c",
      "--ring": "#cba6f7",
      "--prose-link": "#89b4fa",
      "--prose-link-hover": "#b4befe",
      "--prose-quote-border": "#cba6f7",
      "--code-bg": "#181825",
      "--code-header-bg": "#1e1e2e",
      "--sidebar": "#181825",
    },
    light: {
      "--background": "#eff1f5",
      "--surface": "#ffffff",
      "--card": "#ffffff",
      "--card-foreground": "#2c2f42",
      "--popover": "#ffffff",
      "--popover-foreground": "#2c2f42",
      "--foreground": "#2c2f42",
      "--foreground-secondary": "#4f546d",
      "--muted": "#e4e7ee",
      "--muted-foreground": "#4f546d",
      "--primary": "#6e29c9",
      "--primary-foreground": "#ffffff",
      "--primary-container": "#efe5fc",
      "--primary-container-foreground": "#4f1c94",
      "--border": "#ccd0da",
      "--border-subtle": "#dce0e8",
      "--ring": "#6e29c9",
      "--prose-link": "#1e55b5",
      "--prose-link-hover": "#163f88",
      "--prose-quote-border": "#6e29c9",
      "--code-bg": "#f5f6fa",
      "--code-header-bg": "#e6e9ef",
      "--sidebar": "#e6e9ef",
    },
    layout: {
      "--radius": "22px",
      "--grid-size": "28px",
      "--prose-line-height": "1.9",
    },
  },
  {
    schemaVersion: 2,
    name: "Nord Polar",
    author: "Monolith Community",
    description: "极地蓝灰与冰霜青配色，克制描边卡片，耐看低疲劳。",
    version: "1.0.0",
    license: "MIT",
    tags: ["frost", "minimal", "calm"],
    extends: "classic",
    fontPreset: "sans",
    backgroundPreset: "none",
    cardStyle: "outline",
    dark: {
      "--background": "#2e3440",
      "--surface": "#3b4252",
      "--card": "#3b4252",
      "--card-foreground": "#eceff4",
      "--popover": "#434c5e",
      "--popover-foreground": "#eceff4",
      "--foreground": "#eceff4",
      "--foreground-secondary": "#d0d7e2",
      "--muted": "#434c5e",
      "--muted-foreground": "#d0d7e2",
      "--primary": "#88c0d0",
      "--primary-foreground": "#1d222b",
      "--primary-container": "#364f5e",
      "--primary-container-foreground": "#d8eef5",
      "--border": "#4c566a",
      "--border-subtle": "#434c5e",
      "--ring": "#88c0d0",
      "--prose-link": "#8fbcbb",
      "--prose-link-hover": "#a3d4d3",
      "--prose-quote-border": "#88c0d0",
      "--code-bg": "#242933",
      "--code-header-bg": "#2e3440",
      "--sidebar": "#272c36",
    },
    light: {
      "--background": "#eceff4",
      "--surface": "#f8fafc",
      "--card": "#f8fafc",
      "--card-foreground": "#2e3440",
      "--popover": "#ffffff",
      "--popover-foreground": "#2e3440",
      "--foreground": "#2e3440",
      "--foreground-secondary": "#4c566a",
      "--muted": "#e1e6ef",
      "--muted-foreground": "#4c566a",
      "--primary": "#2f5f7e",
      "--primary-foreground": "#ffffff",
      "--primary-container": "#dde8f0",
      "--primary-container-foreground": "#1f435a",
      "--border": "#cbd3e0",
      "--border-subtle": "#d8dee9",
      "--ring": "#2f5f7e",
      "--prose-link": "#2c5b7a",
      "--prose-link-hover": "#1e4259",
      "--prose-quote-border": "#2f5f7e",
      "--code-bg": "#e5e9f0",
      "--code-header-bg": "#d8dee9",
      "--sidebar": "#e5e9f0",
    },
    layout: {
      "--radius": "8px",
      "--prose-line-height": "1.82",
    },
  },
  {
    schemaVersion: 2,
    name: "Solarized Paper",
    author: "Monolith Community",
    description: "暖米纸本衬线阅读体验，零干扰背景，专注长文写作。",
    version: "1.0.0",
    license: "MIT",
    tags: ["serif", "warm", "reading"],
    extends: "classic",
    fontPreset: "serif",
    backgroundPreset: "none",
    cardStyle: "flat",
    dark: {
      "--background": "#002b36",
      "--surface": "#073642",
      "--card": "#073642",
      "--card-foreground": "#eee8d5",
      "--popover": "#094352",
      "--popover-foreground": "#eee8d5",
      "--foreground": "#eee8d5",
      "--foreground-secondary": "#b5c2c2",
      "--muted": "#0c414f",
      "--muted-foreground": "#b5c2c2",
      "--primary": "#4db6ac",
      "--primary-foreground": "#00252e",
      "--primary-container": "#0c4b52",
      "--primary-container-foreground": "#cfece8",
      "--border": "#1b515e",
      "--border-subtle": "#11434f",
      "--ring": "#4db6ac",
      "--prose-link": "#66b2ff",
      "--prose-link-hover": "#99ccff",
      "--prose-quote-border": "#cb9a24",
      "--code-bg": "#00212b",
      "--code-header-bg": "#073642",
      "--sidebar": "#00212b",
    },
    light: {
      "--background": "#f7f2e3",
      "--surface": "#fdf9ee",
      "--card": "#fdf9ee",
      "--card-foreground": "#2b393e",
      "--popover": "#fffdf7",
      "--popover-foreground": "#2b393e",
      "--foreground": "#2b393e",
      "--foreground-secondary": "#4f5e62",
      "--muted": "#ece5d0",
      "--muted-foreground": "#4f5e62",
      "--primary": "#165c78",
      "--primary-foreground": "#ffffff",
      "--primary-container": "#dcebf0",
      "--primary-container-foreground": "#0f4257",
      "--border": "#d6ceb4",
      "--border-subtle": "#e3dcc5",
      "--ring": "#165c78",
      "--prose-link": "#165c78",
      "--prose-link-hover": "#0e3e52",
      "--prose-quote-border": "#996500",
      "--code-bg": "#efe9d8",
      "--code-header-bg": "#e6dfc9",
      "--sidebar": "#eee8d5",
    },
    layout: {
      "--radius": "6px",
      "--prose-line-height": "1.95",
    },
  },
  {
    schemaVersion: 2,
    name: "Emerald Voxel",
    author: "Monolith Community",
    description: "绿宝石矿洞 × 石砖物品栏凹凸风，硬朗直角与棋盘底纹。",
    version: "1.0.0",
    license: "MIT",
    tags: ["voxel", "emerald", "retro"],
    extends: "voxel",
    fontPreset: "mono",
    backgroundPreset: "checker",
    cardStyle: "bevel",
    dark: {
      "--background": "#121a16",
      "--surface": "#1c2822",
      "--card": "#1c2822",
      "--card-foreground": "#e7f3ec",
      "--popover": "#24342c",
      "--popover-foreground": "#e7f3ec",
      "--foreground": "#e7f3ec",
      "--foreground-secondary": "#b2cbbd",
      "--muted": "#24342c",
      "--muted-foreground": "#b2cbbd",
      "--primary": "#5ee09a",
      "--primary-foreground": "#0d2417",
      "--primary-container": "#1d4531",
      "--primary-container-foreground": "#c8f7dc",
      "--border": "#080d0a",
      "--border-subtle": "#31473c",
      "--ring": "#5ee09a",
      "--prose-link": "#6de8a7",
      "--prose-link-hover": "#9bf2c3",
      "--prose-quote-border": "#5ee09a",
      "--code-bg": "#101713",
      "--code-header-bg": "#18241e",
      "--sidebar": "#101713",
    },
    light: {
      "--background": "#d8dfd9",
      "--surface": "#c2cac3",
      "--card": "#c2cac3",
      "--card-foreground": "#162119",
      "--popover": "#dce2dd",
      "--popover-foreground": "#162119",
      "--foreground": "#162119",
      "--foreground-secondary": "#2c3e31",
      "--muted": "#dce2dd",
      "--muted-foreground": "#2c3e31",
      "--primary": "#165c36",
      "--primary-foreground": "#ffffff",
      "--primary-container": "#d6eadc",
      "--primary-container-foreground": "#0e4225",
      "--border": "#1b241d",
      "--border-subtle": "#546358",
      "--ring": "#165c36",
      "--prose-link": "#165c36",
      "--prose-link-hover": "#0c3d22",
      "--prose-quote-border": "#165c36",
      "--code-bg": "#dce2dd",
      "--code-header-bg": "#b4beb6",
      "--sidebar": "#c9d1ca",
    },
    layout: {
      "--radius": "0px",
      "--radius-pill": "0px",
      "--material-blur": "0px",
      "--grid-size": "32px",
    },
  },
];
