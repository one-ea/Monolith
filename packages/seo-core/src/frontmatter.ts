/* ═══════════════════════════════════════════════════════════════════
   Static Markdown Export & Frontmatter Helpers（零依赖纯函数）
   为 P3.2「反锁死」导出提供通用 Markdown / Hugo / Astro / Hexo 格式序列化，
   以及正文与封面引用的媒体清单提取。
   ═══════════════════════════════════════════════════════════════════ */

export type StaticExportTarget = "markdown" | "hugo" | "astro" | "hexo";

export interface ExportablePost {
  slug: string;
  title: string;
  content: string;
  excerpt?: string | null;
  category?: string | null;
  tags?: string[] | null;
  coverImage?: string | null;
  published?: boolean;
  listed?: boolean;
  hasPassword?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
  seriesSlug?: string | null;
  seriesOrder?: number | null;
}

export interface ExportablePage {
  slug: string;
  title: string;
  content: string;
  published?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ExportableNote {
  id: number;
  content: string;
  mediaUrls?: string[] | null;
  linkUrl?: string | null;
  linkTitle?: string | null;
  tags?: string[] | null;
  pinned?: boolean;
  published?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface MediaManifestItem {
  sourceType: "post" | "page" | "note";
  sourceSlug: string;
  field: "cover" | "content";
  url: string;
  isInternalCdn: boolean;
  r2Key: string | null;
}

/** 安全的 YAML 双引号标量序列化，避免冒号、引号、换行与控制字符破坏语法 */
export function formatYamlString(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

/** 清理文件名 slug，保留中文/字母/数字/连字符，防止路径穿越 */
export function sanitizeExportFilename(raw: string, fallback: string): string {
  const cleaned = (raw || "")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

function normalizeIsoDate(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)) {
    return `${trimmed.replace(" ", "T")}Z`;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return trimmed;
  return date.toISOString();
}

function formatYamlArray(values: readonly string[]): string {
  if (values.length === 0) return "[]";
  return `\n${values.map((item) => `  - ${formatYamlString(item)}`).join("\n")}`;
}

export function buildStaticPostMarkdown(post: ExportablePost, target: StaticExportTarget): string {
  const tags = Array.isArray(post.tags)
    ? post.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const category = (post.category || "").trim();
  const excerpt = (post.excerpt || "").trim();
  const coverImage = (post.coverImage || "").trim();
  const created = normalizeIsoDate(post.createdAt);
  const updated = normalizeIsoDate(post.updatedAt);
  const draft = post.published === false;

  const lines: string[] = ["---"];
  lines.push(`title: ${formatYamlString(post.title || post.slug)}`);
  lines.push(`slug: ${formatYamlString(post.slug)}`);

  if (target === "astro") {
    if (created) lines.push(`pubDate: ${formatYamlString(created)}`);
    if (updated) lines.push(`updatedDate: ${formatYamlString(updated)}`);
    if (excerpt) lines.push(`description: ${formatYamlString(excerpt)}`);
    if (coverImage) lines.push(`heroImage: ${formatYamlString(coverImage)}`);
    lines.push(`draft: ${draft ? "true" : "false"}`);
    if (category) lines.push(`category: ${formatYamlString(category)}`);
    lines.push(`tags: ${formatYamlArray(tags)}`);
  } else if (target === "hugo") {
    if (created) lines.push(`date: ${formatYamlString(created)}`);
    if (updated) lines.push(`lastmod: ${formatYamlString(updated)}`);
    if (excerpt) lines.push(`description: ${formatYamlString(excerpt)}`);
    if (coverImage) lines.push(`featured_image: ${formatYamlString(coverImage)}`);
    lines.push(`draft: ${draft ? "true" : "false"}`);
    lines.push(`categories: ${formatYamlArray(category ? [category] : [])}`);
    lines.push(`tags: ${formatYamlArray(tags)}`);
    if (post.seriesSlug) {
      lines.push(`series: ${formatYamlArray([post.seriesSlug])}`);
    }
  } else if (target === "hexo") {
    if (created) lines.push(`date: ${formatYamlString(created.slice(0, 19).replace("T", " "))}`);
    if (updated) lines.push(`updated: ${formatYamlString(updated.slice(0, 19).replace("T", " "))}`);
    if (excerpt) lines.push(`description: ${formatYamlString(excerpt)}`);
    if (coverImage) lines.push(`cover: ${formatYamlString(coverImage)}`);
    if (category) lines.push(`categories: ${formatYamlArray([category])}`);
    lines.push(`tags: ${formatYamlArray(tags)}`);
  } else {
    if (created) lines.push(`createdAt: ${formatYamlString(created)}`);
    if (updated) lines.push(`updatedAt: ${formatYamlString(updated)}`);
    if (excerpt) lines.push(`excerpt: ${formatYamlString(excerpt)}`);
    if (coverImage) lines.push(`coverImage: ${formatYamlString(coverImage)}`);
    lines.push(`published: ${draft ? "false" : "true"}`);
    if (category) lines.push(`category: ${formatYamlString(category)}`);
    lines.push(`tags: ${formatYamlArray(tags)}`);
    if (post.seriesSlug) lines.push(`seriesSlug: ${formatYamlString(post.seriesSlug)}`);
    if (typeof post.seriesOrder === "number" && post.seriesOrder > 0) {
      lines.push(`seriesOrder: ${post.seriesOrder}`);
    }
  }

  lines.push("---", "");
  return `${lines.join("\n")}${(post.content || "").trimEnd()}\n`;
}

export function buildStaticPageMarkdown(page: ExportablePage, target: StaticExportTarget): string {
  const created = normalizeIsoDate(page.createdAt);
  const updated = normalizeIsoDate(page.updatedAt);
  const lines = [
    "---",
    `title: ${formatYamlString(page.title || page.slug)}`,
    `slug: ${formatYamlString(page.slug)}`,
  ];
  if (target === "astro" && created) {
    lines.push(`pubDate: ${formatYamlString(created)}`);
  } else if (target === "hugo" && created) {
    lines.push(`date: ${formatYamlString(created)}`);
    lines.push(`draft: ${page.published === false ? "true" : "false"}`);
  } else if (created) {
    lines.push(`createdAt: ${formatYamlString(created)}`);
  }
  if (updated) lines.push(`updatedAt: ${formatYamlString(updated)}`);
  lines.push("---", "");
  return `${lines.join("\n")}${(page.content || "").trimEnd()}\n`;
}

export function buildStaticNoteMarkdown(note: ExportableNote, target: StaticExportTarget): string {
  const created = normalizeIsoDate(note.createdAt);
  const updated = normalizeIsoDate(note.updatedAt);
  const tags = Array.isArray(note.tags)
    ? note.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const mediaUrls = Array.isArray(note.mediaUrls)
    ? note.mediaUrls.map((url) => String(url).trim()).filter(Boolean)
    : [];
  const linkUrl = (note.linkUrl || "").trim();
  const linkTitle = (note.linkTitle || "").trim();

  const lines = [
    "---",
    `id: ${note.id}`,
    `type: "note"`,
  ];
  if (target === "astro" && created) {
    lines.push(`pubDate: ${formatYamlString(created)}`);
  } else if (target === "hugo" && created) {
    lines.push(`date: ${formatYamlString(created)}`);
    lines.push(`draft: ${note.published === false ? "true" : "false"}`);
  } else if (created) {
    lines.push(`createdAt: ${formatYamlString(created)}`);
  }
  if (updated) lines.push(`updatedAt: ${formatYamlString(updated)}`);
  if (note.pinned) lines.push("pinned: true");
  if (linkUrl) lines.push(`linkUrl: ${formatYamlString(linkUrl)}`);
  if (linkTitle) lines.push(`linkTitle: ${formatYamlString(linkTitle)}`);
  lines.push(`tags: ${formatYamlArray(tags)}`);
  lines.push("---", "");

  const bodyParts = [(note.content || "").trimEnd()];
  if (linkUrl) {
    bodyParts.push("", `[${linkTitle || linkUrl}](${linkUrl})`);
  }
  for (const url of mediaUrls) {
    bodyParts.push("", `![](${url})`);
  }
  return `${lines.join("\n")}${bodyParts.join("\n")}\n`;
}

function extractCdnKey(url: string): string | null {
  const trimmed = url.trim();
  const cdnIndex = trimmed.indexOf("/cdn/");
  if (cdnIndex === -1) return null;
  const candidate = trimmed.slice(cdnIndex + "/cdn/".length).split(/[?#]/)[0];
  return candidate ? decodeURIComponent(candidate) : null;
}

/** 从文章封面与 Markdown 正文中提取所有引用的媒体资源（去重） */
export function buildMediaManifest(
  posts: readonly ExportablePost[],
  pages: readonly ExportablePage[] = [],
  notes: readonly ExportableNote[] = [],
): MediaManifestItem[] {
  const seen = new Set<string>();
  const items: MediaManifestItem[] = [];

  const push = (
    sourceType: "post" | "page" | "note",
    sourceSlug: string,
    field: "cover" | "content",
    rawUrl: string,
  ) => {
    const url = rawUrl.trim();
    if (!url || url.startsWith("data:")) return;
    const dedupeKey = `${sourceType}:${sourceSlug}:${field}:${url}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    const r2Key = extractCdnKey(url);
    items.push({
      sourceType,
      sourceSlug,
      field,
      url,
      isInternalCdn: r2Key !== null,
      r2Key,
    });
  };

  // 线性扫描 Markdown 图片语法 ![alt](url "title")，避免复杂正则回溯
  const extractMarkdownImages = (content: string): string[] => {
    const urls: string[] = [];
    let cursor = 0;
    while (cursor < content.length) {
      const start = content.indexOf("![", cursor);
      if (start === -1) break;
      const mid = content.indexOf("](", start + 2);
      if (mid === -1) break;
      const end = content.indexOf(")", mid + 2);
      if (end === -1) break;
      const target = content.slice(mid + 2, end).trim();
      if (target) {
        const cleanUrl = target.startsWith("<") && target.includes(">")
          ? target.slice(1, target.indexOf(">"))
          : target.split(/\s+/)[0];
        if (cleanUrl) urls.push(cleanUrl);
      }
      cursor = end + 1;
    }
    return urls;
  };

  for (const post of posts) {
    if (post.coverImage) push("post", post.slug, "cover", post.coverImage);
    for (const url of extractMarkdownImages(post.content || "")) {
      push("post", post.slug, "content", url);
    }
  }
  for (const page of pages) {
    for (const url of extractMarkdownImages(page.content || "")) {
      push("page", page.slug, "content", url);
    }
  }
  for (const note of notes) {
    const slug = `note-${note.id}`;
    for (const url of note.mediaUrls || []) {
      push("note", slug, "content", url);
    }
    for (const url of extractMarkdownImages(note.content || "")) {
      push("note", slug, "content", url);
    }
  }
  return items;
}
