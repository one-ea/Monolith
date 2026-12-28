/* ═══════════════════════════════════════════════════════════════════
   Monolith Design System · Theme Engine（Phase 3）
   双轴主题模型（2026-09-28 定稿）：
     data-mode  = dark | light        明暗（设置支持 system，应用时解析）
     data-theme = apple | pixel | voxel | classic
                                       设计语言：classic = GitHub Primer 基线
                                       （默认，原观感兜底块）；apple = Konsta iOS 26 ·
                                       Liquid Glass（分组卡片 + 发丝缩进线）；
                                       pixel = Mochi（同心连续圆角 · 弹簧物理 · 液态柔光）；
                                       voxel = 体素像素（经典物品栏凹凸边框 · 硬朗直角）。
   原 data-style(液态玻璃) 轴已于 2026-09-28 移除，其玻璃角色由 Apple Theme 承担。
   持久化：cookie `monolith_site_theme`；新格式 mode|design，兼容旧
   mode|style|design 与 mode|style（style 段忽略、design 回退 classic）。
   ═══════════════════════════════════════════════════════════════════ */

/** 设计语言主题（任务书 Theme API；classic = 迁移前的 GitHub Primer 基线） */
export type Theme = "apple" | "pixel" | "voxel" | "classic";
export type SiteThemeMode = "dark" | "light" | "system";
export type SiteThemeDesign = Theme;

export const THEMES: Theme[] = ["classic", "apple", "pixel", "voxel"];
export const DEFAULT_THEME: Theme = "classic";

const THEME_COOKIE = "monolith_site_theme";
const THEME_EVENT = "monolith:theme-change";

const THEME_COLOR: Record<"dark" | "light", Record<Theme, string>> = {
  dark: { apple: "#000000", pixel: "#0f1014", voxel: "#16181f", classic: "#0d1117" },
  light: { apple: "#efeff4", pixel: "#f1f2f6", voxel: "#c6c6c6", classic: "#f6f8fa" },
};

export function normalizeTheme(value: unknown): Theme {
  return value === "apple" || value === "pixel" || value === "voxel" ? value : "classic";
}

/** 缺省与 index.html 首屏脚本一致：跟随系统（system），已保存的 dark/light 原样保留 */
export function normalizeSiteThemeMode(value: unknown): SiteThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

/** 根据 mode 获取实际生效的明暗模式（system 按系统偏好解析） */
export function effectiveThemeMode(mode: SiteThemeMode): "dark" | "light" {
  if (mode === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return mode;
}

/* ── 读者侧明暗偏好 ──────────────────────────────────────────────
   设计语言（classic / apple / pixel）是站点品牌，由后台决定；
   明暗取决于读者所处的光线环境，允许读者在本机覆盖。
   偏好只存 localStorage（随设备走，不进 cookie）；缺省 = 跟随站点设置。 */

const READER_PREF_KEY = "monolith_reader_theme";
let sessionPreference: ReaderThemePreference | null | undefined;

export type ReaderThemePreference = "light" | "dark";

export function readReaderThemePreference(): ReaderThemePreference | null {
  if (typeof window === "undefined") return null;
  if (sessionPreference !== undefined) return sessionPreference;
  try {
    const value = window.localStorage.getItem(READER_PREF_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function writeReaderThemePreference(mode: ReaderThemePreference | null): void {
  try {
    if (mode) window.localStorage.setItem(READER_PREF_KEY, mode);
    else window.localStorage.removeItem(READER_PREF_KEY);
  } catch {
    // 存储不可用（隐私模式等）：偏好不落盘，本次会话内仍生效
    sessionPreference = mode;
    return;
  }
  sessionPreference = undefined;
}

/** 明暗取值优先级：读者本机偏好 > 站点设置 */
export function resolveSiteThemeMode(siteMode: SiteThemeMode): SiteThemeMode {
  return readReaderThemePreference() ?? siteMode;
}

export interface SiteThemeState {
  mode: SiteThemeMode;
  design: Theme;
}

export function readInitialSiteTheme(): SiteThemeState | null {
  const site = (window as Window & { __MONOLITH_SITE_THEME__?: SiteThemeState }).__MONOLITH_SITE_THEME__;
  if (site && (site.mode === "light" || site.mode === "dark" || site.mode === "system")
    && THEMES.includes(site.design)) {
    return site;
  }
  return readThemeCookie();
}

/** 将 明暗 × 设计语言 应用到 DOM + theme-color，并同步首屏缓存 cookie。
    `cookieMode` 指明写进 cookie 的「站点」明暗——读者偏好生效时必须传站点值，
    否则 cookie 会被读者偏好污染，清除偏好后的首屏会按过期值渲染。 */
export function applySiteTheme(
  mode: SiteThemeMode,
  design: Theme = DEFAULT_THEME,
  options: { cookieMode?: SiteThemeMode } = {},
): void {
  const effective = effectiveThemeMode(mode);
  const root = document.documentElement;
  root.setAttribute("data-mode", effective);
  root.setAttribute("data-theme", design);
  // 清理历史版本遗留的风格轴属性（fluid 已移除）
  root.removeAttribute("data-style");

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLOR[effective][design]);
  writeThemeCookie(options.cookieMode ?? mode, design);
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { mode, design } }));
}

/** 读取当前生效的设计语言（data-theme；缺省回退 classic） */
export function getTheme(): Theme {
  if (typeof document === "undefined") return DEFAULT_THEME;
  return normalizeTheme(document.documentElement.getAttribute("data-theme"));
}

/** 任务书 §21 API：setTheme("classic" | "apple" | "pixel")，保留当前明暗，无需刷新 */
export function setTheme(theme: Theme): void {
  const current = readThemeCookie() ?? { mode: "system", design: DEFAULT_THEME };
  applySiteTheme(resolveSiteThemeMode(current.mode), theme, { cookieMode: current.mode });
}

/** 读取首屏缓存的主题（与 index.html 内联脚本解析逻辑保持一致；兼容旧 cookie 格式） */
export function readThemeCookie(): SiteThemeState | null {
  const match = document.cookie.match(/(?:^|;\s*)monolith_site_theme=([^;]+)/);
  if (!match) return null;
  try {
    const parts = decodeURIComponent(match[1]).split("|");
    if (!parts[0]) return null;
    // mode|design（现行）｜mode|style|design（过渡期）｜mode|style（最旧，design 回退）
    const design = parts.length >= 3 ? parts[2] : parts[1] && parts[1] !== "default" && parts[1] !== "fluid" ? parts[1] : undefined;
    return {
      mode: normalizeSiteThemeMode(parts[0]),
      design: normalizeTheme(design),
    };
  } catch {
    return null;
  }
}

function writeThemeCookie(mode: SiteThemeMode, design: Theme): void {
  try {
    document.cookie = `${THEME_COOKIE}=${encodeURIComponent(`${mode}|${design}`)}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // cookie 写入失败不影响本次会话的主题生效
  }
}

export { THEME_EVENT };
