import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { applySiteTheme, normalizeTheme, normalizeSiteThemeMode, readInitialSiteTheme, resolveSiteThemeMode } from "@/lib/theme/theme";
import { applyAccentHue } from "@/lib/theme/accent";
import { applyCustomThemeJson } from "@/lib/theme/custom-theme";

export type SiteDatePrecision = "date" | "datetime" | "datetime_seconds";

export type SiteDateSettings = {
  timezone: string;
  datePrecision: SiteDatePrecision;
};

export type PublicSiteSettings = {
  site_title: string;
  site_description: string;
  site_tagline: string;
  hero_kicker: string;
  hero_subtitle: string;
  hero_description: string;
  hero_actions: string;
  hero_topics: string;
  site_icon: string;
  site_og_image: string;
  author_name: string;
  author_title: string;
  author_bio: string;
  author_avatar: string;
  github_url: string;
  twitter_url: string;
  email: string;
  social_links: string;
  footer_text: string;
  rss_enabled: string;
  custom_header: string;
  custom_footer: string;
  custom_snippets: string;
  site_timezone: string;
  date_precision: string;
  site_theme_mode: string;
  site_theme_design: string;
  site_theme_accent: string;
  custom_theme_json: string;
  home_layout_json: string;
  home_layout_visitor_diy: string;
  turnstile_enabled: string;
  turnstile_sitekey: string;
  newsletter_enabled: string;
  newsletter_turnstile_enabled: string;
  webmention_enabled: string;
};

const DEFAULT_SITE_SETTINGS: PublicSiteSettings = {
  site_title: "Monolith",
  site_description: "书写代码、设计与边缘计算的个人博客。",
  site_tagline: "在秩序与混沌的交界处，寻找属于自己的巨石碑。",
  hero_kicker: "EDGE JOURNAL / CODE ARCHIVE",
  hero_subtitle: "技术写作、系统设计与边缘实践的索引页",
  hero_description: "用更冷静的网格整理长期主题：前端架构、设计系统、边缘计算与工程排障。",
  hero_actions: "",
  hero_topics: "",
  site_icon: "",
  site_og_image: "",
  author_name: "Monolith",
  author_title: "独立开发者",
  author_bio: "",
  author_avatar: "",
  github_url: "",
  twitter_url: "",
  email: "",
  social_links: "",
  footer_text: "",
  rss_enabled: "true",
  custom_header: "",
  custom_footer: "",
  custom_snippets: "",
  site_timezone: "Asia/Shanghai",
  date_precision: "date",
  site_theme_mode: "system",
  site_theme_design: "classic",
  site_theme_accent: "",
  custom_theme_json: "",
  home_layout_json: "",
  home_layout_visitor_diy: "true",
  turnstile_enabled: "false",
  turnstile_sitekey: "",
  newsletter_enabled: "false",
  newsletter_turnstile_enabled: "false",
  webmention_enabled: "false",
};

const SITE_SETTINGS_CACHE_KEY = "monolith_public_settings_v1";
// 可执行脚本注入字段不写入/不从本地启动缓存恢复，确保公共设置请求失败时不会执行已删除的旧脚本。
const NON_CACHEABLE_SETTING_KEYS = new Set<keyof PublicSiteSettings>([
  "custom_header",
  "custom_footer",
  "custom_snippets",
]);

function pickCacheableSiteSettings(settings: PublicSiteSettings): Partial<PublicSiteSettings> {
  const cacheable: Partial<PublicSiteSettings> = {};
  for (const key of Object.keys(DEFAULT_SITE_SETTINGS) as (keyof PublicSiteSettings)[]) {
    if (!NON_CACHEABLE_SETTING_KEYS.has(key)) {
      cacheable[key] = settings[key];
    }
  }
  return cacheable;
}

function loadCachedSiteSettings(): PublicSiteSettings {
  try {
    const raw = window.localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (!raw) return DEFAULT_SITE_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_SITE_SETTINGS;
    }
    const next: PublicSiteSettings = { ...DEFAULT_SITE_SETTINGS };
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        Object.prototype.hasOwnProperty.call(DEFAULT_SITE_SETTINGS, key) &&
        !NON_CACHEABLE_SETTING_KEYS.has(key as keyof PublicSiteSettings) &&
        typeof val === "string"
      ) {
        (next as Record<string, string>)[key] = val;
      }
    }
    return next;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

type SiteSettingsContextValue = {
  settings: PublicSiteSettings;
  dateSettings: SiteDateSettings;
  ready: boolean;
  /** 仅当 /api/settings/public 实际请求成功时为 true；请求失败或超时时保持 false */
  loaded: boolean;
  patchSettings: (partial: Partial<PublicSiteSettings>) => void;
};

const SiteSettingsContext = createContext<SiteSettingsContextValue | null>(null);

function normalizeDatePrecision(value: string): SiteDatePrecision {
  if (value === "datetime_seconds") return "datetime_seconds";
  return value === "datetime" ? "datetime" : "date";
}

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(() => {
    const cached = loadCachedSiteSettings();
    const initial = readInitialSiteTheme();
    return initial ? { ...cached, site_theme_mode: initial.mode, site_theme_design: initial.design } : cached;
  });
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef(settings);
  const patchedKeysRef = useRef<Set<keyof PublicSiteSettings>>(new Set());

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

    fetch("/api/settings/public", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("settings request failed");
        return response.json() as Promise<Partial<PublicSiteSettings>>;
      })
      .then((data) => {
        if (cancelled) return;
        const merged: PublicSiteSettings = { ...DEFAULT_SITE_SETTINGS, ...data };
        // 保留初始请求期间已被本地保存补丁更新的字段，避免旧响应回写覆盖新布局
        for (const key of patchedKeysRef.current) {
          merged[key] = settingsRef.current[key];
        }
        try {
          window.localStorage.setItem(
            SITE_SETTINGS_CACHE_KEY,
            JSON.stringify(pickCacheableSiteSettings(merged)),
          );
        } catch { /* ignore storage quota errors */ }
        settingsRef.current = merged;
        setSettings(merged);
        setLoaded(true);
      })
      .catch(() => {})
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) setReady(true);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  const patchSettings = useCallback((partial: Partial<PublicSiteSettings>) => {
    const keys = Object.keys(partial) as (keyof PublicSiteSettings)[];
    for (const key of keys) {
      patchedKeysRef.current.add(key);
    }
    const merged: PublicSiteSettings = { ...settingsRef.current, ...partial };
    settingsRef.current = merged;
    try {
      window.localStorage.setItem(
        SITE_SETTINGS_CACHE_KEY,
        JSON.stringify(pickCacheableSiteSettings(merged)),
      );
    } catch { /* ignore storage quota errors */ }
    setSettings(merged);
  }, []);

  const value = useMemo<SiteSettingsContextValue>(() => ({
    settings,
    dateSettings: {
      timezone: settings.site_timezone || "Asia/Shanghai",
      datePrecision: normalizeDatePrecision(settings.date_precision),
    },
    ready,
    loaded,
    patchSettings,
  }), [ready, loaded, settings, patchSettings]);

  // 公共设置就绪后应用全站主题（控制台「主题外观」的站点级设置：明暗 × 设计语言）。
  // 明暗取值优先级：读者本机偏好 > 站点设置；设计语言始终跟随站点。
  // ready 前不动作：保持 index.html 内联脚本算出的初始主题（读者偏好 → 内联站点设置 → cookie），避免闪变。
  useEffect(() => {
    if (!ready) return;
    const siteMode = normalizeSiteThemeMode(settings.site_theme_mode);
    applySiteTheme(resolveSiteThemeMode(siteMode), normalizeTheme(settings.site_theme_design), { cookieMode: siteMode });
    applyAccentHue(settings.site_theme_accent);
    applyCustomThemeJson(settings.custom_theme_json);
  }, [ready, settings.site_theme_mode, settings.site_theme_design, settings.site_theme_accent, settings.custom_theme_json]);

  // 站点为 system 时跟随系统明暗变化；读者已显式选择明/暗时，resolve 会返回其偏好，重复应用无副作用，
  // 但监听必须保持注册——读者把偏好切回“与站点一致”时会清除偏好，之后需要立即恢复跟随系统。
  useEffect(() => {
    if (!ready) return;
    if (normalizeSiteThemeMode(settings.site_theme_mode) !== "system") return;
    const design = normalizeTheme(settings.site_theme_design);
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => applySiteTheme(resolveSiteThemeMode("system"), design, { cookieMode: "system" });
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [ready, settings.site_theme_mode, settings.site_theme_design]);

  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>;
}

export function useSiteSettings(): SiteSettingsContextValue {
  const context = useContext(SiteSettingsContext);
  if (!context) throw new Error("useSiteSettings must be used within SiteSettingsProvider");
  return context;
}
