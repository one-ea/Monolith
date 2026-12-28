/* ═══════════════════════════════════════════════════════════════════
   Monolith · 全局强调色（Accent Hue）
   站点级设置 `site_theme_accent`：0–359 的整数色相，空串 = 使用各主题默认主色。
   落地方式：<html data-accent style="--accent-hue:N">，由 signature.css 的
   Accent Layer 按主题/明暗各自的亮度与彩度换算，AA 对比度与默认主色同级。
   ═══════════════════════════════════════════════════════════════════ */

/** 把任意输入规整为 0–359 的整数色相；空值或非法值返回 null（= 默认主色） */
export function normalizeAccentHue(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const hue = Number(text);
  return hue >= 0 && hue <= 360 ? hue % 360 : null;
}

/** 写入或清除 <html> 上的强调色；null / 非法值回到主题默认主色 */
export function applyAccentHue(value: unknown): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const hue = normalizeAccentHue(value);
  if (hue === null) {
    root.removeAttribute("data-accent");
    root.style.removeProperty("--accent-hue");
    return;
  }
  root.setAttribute("data-accent", "");
  root.style.setProperty("--accent-hue", String(hue));
}
