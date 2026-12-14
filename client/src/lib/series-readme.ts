import type { SeriesPost } from "@/lib/api";

/** 判断文章 slug 是否属于系列 README 概览约定（readme 或 *-readme） */
export function isSeriesReadmeSlug(slug: string): boolean {
  return /(?:^|-)readme$/i.test(slug.trim());
}

/**
 * 拆分系列文章列表为可选的 README 导读项与正文有序章节列表。
 */
export function splitSeriesReadme(posts: readonly SeriesPost[]): {
  readmeItem: SeriesPost | null;
  chapters: SeriesPost[];
} {
  const readmeItem = posts.find((item) => isSeriesReadmeSlug(item.slug)) ?? null;
  if (!readmeItem) {
    return { readmeItem: null, chapters: [...posts] };
  }
  const chapters = posts.filter((item) => item.slug !== readmeItem.slug);
  return { readmeItem, chapters };
}

/**
 * 为系列 README 概览生成兜底摘要文本。
 */
export function buildSeriesOverviewSummary(options: {
  seriesTitle: string;
  chapterCount: number;
  leadExcerpt?: string | null;
}): string {
  const trimmed = options.leadExcerpt?.trim();
  if (trimmed) return trimmed;
  return `${options.seriesTitle} 系列文档总览，共收录 ${options.chapterCount} 篇章节，支持按顺序系统阅读。`;
}
