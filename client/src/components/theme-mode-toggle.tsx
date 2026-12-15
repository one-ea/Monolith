"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { useSiteSettings } from "@/lib/site-settings";
import {
  THEME_EVENT,
  applySiteTheme,
  effectiveThemeMode,
  normalizeSiteThemeMode,
  normalizeTheme,
  resolveSiteThemeMode,
  writeReaderThemePreference,
} from "@/lib/theme/theme";

type EffectiveMode = "dark" | "light";

function currentMode(): EffectiveMode {
  return document.documentElement.getAttribute("data-mode") === "light" ? "light" : "dark";
}

/**
 * 读者侧明暗切换（P0-3）。
 * 设计语言是站点品牌，由后台决定；明暗取决于读者所处的光线环境，允许在本机覆盖。
 * 偏好写入 localStorage（随设备走，不进 cookie），首屏脚本在 React 挂载前就会读取。
 */
export function ThemeModeToggle() {
  const { settings } = useSiteSettings();
  const [mode, setMode] = useState<EffectiveMode>(currentMode);

  // 站点设置加载、系统明暗变化、其他入口切换主题时同步图标
  useEffect(() => {
    const sync = () => setMode(currentMode());
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  const toggle = useCallback(() => {
    const siteMode = normalizeSiteThemeMode(settings.site_theme_mode);
    const design = normalizeTheme(settings.site_theme_design);
    const next = currentMode() === "dark" ? "light" : "dark";
    // 切回与站点默认（system 取系统实际值）一致时清除读者偏好，重新跟随站点；
    // cookie 始终缓存站点明暗，不写读者偏好。
    writeReaderThemePreference(next === effectiveThemeMode(siteMode) ? null : next);
    applySiteTheme(resolveSiteThemeMode(siteMode), design, { cookieMode: siteMode });
  }, [settings.site_theme_mode, settings.site_theme_design]);

  const isDark = mode === "dark";
  const label = isDark ? "切换到亮色模式" : "切换到暗色模式";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="inline-flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-200 hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:size-[32px]"
    >
      {isDark ? <Icon name="sun" className="h-[16px] w-[16px]" /> : <Icon name="moon" className="h-[16px] w-[16px]" />}
    </button>
  );
}
