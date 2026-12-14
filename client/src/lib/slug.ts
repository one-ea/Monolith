/* Slug helpers for editor defaults. */

export function generateSlug(title: string): string {
  const slug = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[:;!?、。/]+/g, "-")
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-|-$/g, "");
  return /[\p{L}\p{N}]/u.test(slug) ? [...slug].slice(0, 60).join("").replace(/-+$/g, "") : "";
}

export function createFallbackSlug(now = new Date(), random = Math.random()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const suffix = random.toString(36).slice(2, 7).padEnd(5, "0");
  return `post-${date}-${suffix}`;
}

/** 校验 URL slug：小写字母/数字/Unicode 字符与单连字符，禁止连续或首尾连字符 */
export function isValidSlug(slug: string): boolean {
  return (
    /^[\p{L}\p{N}\p{M}-]+$/u.test(slug) &&
    /[\p{L}\p{N}]/u.test(slug) &&
    slug === slug.toLowerCase() &&
    !slug.includes("--") &&
    !slug.startsWith("-") &&
    !slug.endsWith("-")
  );
}
