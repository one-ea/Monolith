import {
  buildMediaManifest,
  buildStaticNoteMarkdown,
  buildStaticPageMarkdown,
  buildStaticPostMarkdown,
  sanitizeExportFilename,
  type ExportableNote,
  type ExportablePage,
  type ExportablePost,
  type StaticExportTarget,
} from "@monolith/seo-core";
import { buildZipArchive, type ZipEntry } from "./zip-store";

export interface ContentLockEntry {
  kind: "post" | "tag" | "category" | "series";
  name: string;
}

export interface StaticBackupInput {
  posts?: Array<ExportablePost & { id?: number }>;
  tags?: Array<{ id: number; name: string }>;
  postTags?: Array<{ postId: number; tagId: number }>;
  pages?: ExportablePage[];
  notes?: ExportableNote[];
  locks?: ContentLockEntry[];
}

export interface StaticExportOptions {
  target: StaticExportTarget;
  publicOnly: boolean;
  now?: Date;
}

export interface StaticExportResult {
  archive: Uint8Array;
  postCount: number;
  pageCount: number;
  noteCount: number;
  mediaCount: number;
  filename: string;
}

const TARGET_LABELS: Record<StaticExportTarget, string> = {
  markdown: "通用 Markdown",
  hugo: "Hugo",
  astro: "Astro",
  hexo: "Hexo",
};

function attachTagsToPosts(input: StaticBackupInput): ExportablePost[] {
  const tagMap = new Map<number, string>();
  for (const tag of input.tags || []) {
    tagMap.set(tag.id, tag.name);
  }
  const postTagNames = new Map<number, string[]>();
  for (const rel of input.postTags || []) {
    const name = tagMap.get(rel.tagId);
    if (!name) continue;
    const list = postTagNames.get(rel.postId) || [];
    list.push(name);
    postTagNames.set(rel.postId, list);
  }

  return (input.posts || []).map((post) => ({
    ...post,
    tags:
      Array.isArray(post.tags) && post.tags.length > 0
        ? post.tags
        : post.id !== undefined
          ? postTagNames.get(post.id) || []
          : [],
  }));
}

function isLockedByRules(post: ExportablePost, locks: readonly ContentLockEntry[]): boolean {
  if (post.hasPassword) return true;
  if (locks.length === 0) return false;
  const tagSet = new Set((post.tags || []).map((tag) => tag.trim()));
  for (const lock of locks) {
    if (lock.kind === "post" && lock.name === post.slug) return true;
    if (lock.kind === "tag" && tagSet.has(lock.name)) return true;
    if (lock.kind === "category" && (post.category || "").trim() === lock.name) return true;
    if (lock.kind === "series" && (post.seriesSlug || "").trim() === lock.name) return true;
  }
  return false;
}

export function buildStaticExportZip(
  input: StaticBackupInput,
  options: StaticExportOptions,
): StaticExportResult {
  const now = options.now ?? new Date();
  const hydratedPosts = attachTagsToPosts(input);
  const locks = input.locks || [];
  const selectedPosts = options.publicOnly
    ? hydratedPosts.filter((post) => post.published !== false && post.listed !== false && !isLockedByRules(post, locks))
    : hydratedPosts;
  const selectedPages = options.publicOnly
    ? (input.pages || []).filter((page) => page.published !== false)
    : input.pages || [];
  const selectedNotes = options.publicOnly
    ? (input.notes || []).filter((note) => note.published !== false)
    : input.notes || [];

  const entries: ZipEntry[] = [];
  const usedNames = new Set<string>();

  const uniqueSlugName = (folder: string, rawSlug: string, fallback: string) => {
    const base = sanitizeExportFilename(rawSlug, fallback);
    let candidate = `${folder}/${base}.md`;
    let counter = 2;
    while (usedNames.has(candidate)) {
      candidate = `${folder}/${base}-${counter}.md`;
      counter += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  for (let i = 0; i < selectedPosts.length; i++) {
    const post = selectedPosts[i];
    entries.push({
      path: uniqueSlugName("posts", post.slug, `post-${i + 1}`),
      content: buildStaticPostMarkdown(post, options.target),
    });
  }

  for (let i = 0; i < selectedPages.length; i++) {
    const page = selectedPages[i];
    entries.push({
      path: uniqueSlugName("pages", page.slug, `page-${i + 1}`),
      content: buildStaticPageMarkdown(page, options.target),
    });
  }

  for (let i = 0; i < selectedNotes.length; i++) {
    const note = selectedNotes[i];
    entries.push({
      path: uniqueSlugName("notes", `note-${note.id}`, `note-${i + 1}`),
      content: buildStaticNoteMarkdown(note, options.target),
    });
  }

  const mediaManifest = buildMediaManifest(selectedPosts, selectedPages, selectedNotes);
  entries.push({
    path: "media-manifest.json",
    content: JSON.stringify(
      {
        exportedAt: now.toISOString(),
        target: options.target,
        publicOnly: options.publicOnly,
        count: mediaManifest.length,
        items: mediaManifest,
      },
      null,
      2,
    ),
  });

  const readmeLines = [
    `# Monolith 静态 Markdown 导出包（${TARGET_LABELS[options.target]}）`,
    "",
    `- 导出时间：${now.toISOString()}`,
    `- 目标格式：${TARGET_LABELS[options.target]} (\`${options.target}\`)`,
    `- 导出范围：${options.publicOnly ? "仅公开且未加密内容" : "全部内容（含草稿与私密文章）"}`,
    `- 文章数量：${selectedPosts.length}`,
    `- 独立页数量：${selectedPages.length}`,
    `- 碎碎念数量：${selectedNotes.length}`,
    `- 引用媒体数：${mediaManifest.length}`,
    "",
    "## 目录结构",
    "",
    "- `posts/` — 文章 Markdown 文件与规范化 YAML Frontmatter",
    "- `pages/` — 独立页面 Markdown 文件",
    "- `notes/` — 碎碎念（`/notes`）Markdown 文件",
    "- `media-manifest.json` — 正文与封面引用的所有图片/附件清单（含 R2 对象键）",
    "",
    "## 迁移提示",
    "",
    "- 如需连同图片一起离线保存，可根据 `media-manifest.json` 中的 `url` 或 `r2Key` 批量拉取至新站点静态资源目录。",
    "- 导出的 YAML 字符串均已转义引号与换行，可直接导入 Hugo / Astro / Hexo 或任意静态博客生成器。",
  ];

  entries.push({
    path: "README.md",
    content: `${readmeLines.join("\n")}\n`,
  });

  const dateStamp = now.toISOString().slice(0, 10);
  return {
    archive: buildZipArchive(entries, now),
    postCount: selectedPosts.length,
    pageCount: selectedPages.length,
    noteCount: selectedNotes.length,
    mediaCount: mediaManifest.length,
    filename: `monolith-${options.target}-${options.publicOnly ? "public-" : ""}${dateStamp}.zip`,
  };
}
