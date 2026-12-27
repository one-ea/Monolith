import {
  buildCustomThemeCss,
  CUSTOM_THEME_COLOR_TOKENS,
  CUSTOM_THEME_SCHEMA_VERSION,
  validateCustomThemeJson,
  type CustomThemeColorToken,
  type CustomThemePack,
} from "@monolith/seo-core";

const CUSTOM_THEME_STYLE_ID = "monolith-custom-theme";

/** 受控应用自定义主题 JSON（仅在通过严格白名单校验后注入 `<style>` 的 `textContent`） */
export function applyCustomThemeJson(rawJson: string): { ok: boolean; error?: string; warnings?: string[] } {
  if (typeof document === "undefined") return { ok: true };
  const existing = document.getElementById(CUSTOM_THEME_STYLE_ID);
  const trimmed = (rawJson || "").trim();
  if (!trimmed) {
    existing?.remove();
    return { ok: true };
  }

  const result = validateCustomThemeJson(trimmed);
  if (!result.ok) {
    existing?.remove();
    return { ok: false, error: result.error };
  }

  const css = buildCustomThemeCss(result.theme);
  if (!css) {
    existing?.remove();
    return { ok: true, warnings: result.warnings };
  }

  let styleEl = existing as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = CUSTOM_THEME_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css;
  return { ok: true, warnings: result.warnings };
}

/** 采样当前页面计算后的语义 Token，导出为标准 Theme SDK JSON 模板 */
export function snapshotCurrentThemePack(name: string, author = "Monolith"): CustomThemePack {
  const mode: "dark" | "light" =
    typeof document !== "undefined" && document.documentElement.getAttribute("data-mode") === "light"
      ? "light"
      : "dark";

  const captured: Partial<Record<CustomThemeColorToken, string>> = {};
  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const styles = getComputedStyle(document.documentElement);
    for (const key of CUSTOM_THEME_COLOR_TOKENS) {
      const value = styles.getPropertyValue(key).trim();
      if (value) captured[key] = value;
    }
  }

  // 回退默认可编辑样例，确保导出的模板直接可用且合法
  if (Object.keys(captured).length === 0) {
    captured["--background"] = mode === "light" ? "#f6f8fa" : "#0d1117";
    captured["--foreground"] = mode === "light" ? "#1f2328" : "#e6edf3";
    captured["--primary"] = mode === "light" ? "#0969da" : "#58a6ff";
  }

  return {
    schemaVersion: CUSTOM_THEME_SCHEMA_VERSION,
    name: name.trim() || "Custom Monolith Theme",
    author: author.trim() || undefined,
    [mode]: captured,
    layout: {
      "--radius":
        typeof document !== "undefined" && typeof getComputedStyle === "function"
          ? getComputedStyle(document.documentElement).getPropertyValue("--radius").trim() || "8px"
          : "8px",
    },
  };
}
