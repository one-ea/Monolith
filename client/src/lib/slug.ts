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
