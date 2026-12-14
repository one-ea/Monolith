import { escapeHtml, renderBotMarkdown } from "./_markdown";

/* ═══════════════════════════════════════════════════════════════════
   Bot 预渲染正文构建器 —— 纯函数，无 Workers 运行时依赖，可单测。
   输出为语义化 HTML 片段（h1/p/a/time/li），供 _middleware 注入 #root：
   搜索引擎 / AI 抓取器 / 稍后读工具不执行 JS 也能读到完整正文与站内链接。
   ═══════════════════════════════════════════════════════════════════ */

/** 清掉 index.html 里的默认 SEO 标签（title / description / canonical / og:* / twitter:*），
    由统一渲染器输出的完整片段替换；正则按标签类别匹配，不与具体值耦合 */
export function stripDefaultSeoTags(html: string): string {
  return html
    .replace(/<title>[^<]*<\/title>\s*/i, "")
    .replace(/<meta\s+(?:property|name)=["'](?:og:[^"']+|twitter:[^"']+|description)["']\s+content=[^>]*>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["']\s+href=[^>]*>\s*/gi, "");
}

const ROOT_DIV_RE = /<div id="root"[^>]*><\/div>/;

/** 把预渲染正文注入 index.html 的 #root 容器；找不到容器时返回 null（调用方回退 SPA）。
    两层 replace 都用回调形式：正文里的 `$$x$$`、`$&` 等若走字符串替换会被当成替换模式吃掉 */
export function injectRootHtml(html: string, rootHtml: string): string | null {
  if (!ROOT_DIV_RE.test(html)) return null;
  return html.replace(ROOT_DIV_RE, (match: string) =>
    match.replace(/<\/div>$/, () => `${rootHtml}</div>`),
  );
}

export interface PrerenderPostItem {
  slug: string;
  title: string;
  excerpt?: string | null;
  createdAt?: string | null;
}

/** 首页 / 归档的索引型正文：全站文章链接发现入口 */
export function buildPostIndexBody(heading: string, posts: PrerenderPostItem[], limit = 200): string {
  const items = posts
    .slice(0, limit)
    .map((post) => {
      const date = typeof post.createdAt === "string" ? post.createdAt.slice(0, 10) : "";
      return [
        "<li>",
        `<a href="/posts/${encodeURIComponent(post.slug)}">${escapeHtml(post.title)}</a>`,
        date ? `<time>${escapeHtml(date)}</time>` : "",
        post.excerpt ? `<p>${escapeHtml(post.excerpt)}</p>` : "",
        "</li>",
      ]
        .filter(Boolean)
        .join("");
    })
    .join("");

  const more = posts.length > limit
    ? `<p><a href="/archive">共 ${posts.length} 篇，查看全部归档</a></p>`
    : "";

  return `<section aria-label="${escapeHtml(heading)}"><h1>${escapeHtml(heading)}</h1><ul>${items}</ul>${more}</section>`;
}

export interface PrerenderArticleInput {
  title: string;
  content: string;
  /** 已转义的 meta 行（日期 · 作者），由调用方拼装 */
  meta?: string;
}

/** 文章 / 独立页的内容型正文：标题 + meta + 净化后的 Markdown HTML */
export function buildArticleBody({ title, content, meta }: PrerenderArticleInput): string {
  const metaHtml = meta ? `<p>${meta}</p>` : "";
  return `<article><h1>${escapeHtml(title)}</h1>${metaHtml}<div>${renderBotMarkdown(content)}</div></article>`;
}

export interface PrerenderSeriesItem {
  slug: string;
  title: string;
  seriesOrder?: number;
}

export interface PrerenderSeriesInput {
  seriesSlug: string;
  title: string;
  items: PrerenderSeriesItem[];
  leadArticle?: PrerenderArticleInput | null;
}

/** 判断文章 slug 是否属于系列 README 约定（readme 或 *-readme） */
export function isPrerenderReadmeSlug(slug: string): boolean {
  return /(?:^|-)readme$/i.test(slug.trim());
}

/** 拆分系列文章为可选 README 导读与普通章节（排除 README，顺序沿用后端 seriesOrder 排序） */
export function splitPrerenderSeriesItems(items: PrerenderSeriesItem[]): {
  readmeItem: PrerenderSeriesItem | null;
  chapters: PrerenderSeriesItem[];
} {
  const readmeItem = items.find((item) => isPrerenderReadmeSlug(item.slug)) ?? null;
  if (!readmeItem) return { readmeItem: null, chapters: [...items] };
  return {
    readmeItem,
    chapters: items.filter((item) => item.slug !== readmeItem.slug),
  };
}

/** 选出系列索引页的默认导读文章（优先 readme 约定 slug，否则回退首篇） */
export function pickSeriesLeadItem(items: PrerenderSeriesItem[]): PrerenderSeriesItem | null {
  if (items.length === 0) return null;
  const { readmeItem, chapters } = splitPrerenderSeriesItems(items);
  return readmeItem ?? chapters[0] ?? null;
}

/** 文档系列索引页正文：系列标题 + 有序章节目录（排除 README，1-based 序号）+ 可选专属导读正文 */
export function buildSeriesIndexBody({ seriesSlug, title, items, leadArticle }: PrerenderSeriesInput): string {
  const encodedSeries = encodeURIComponent(seriesSlug);
  const { chapters } = splitPrerenderSeriesItems(items);
  const listItems = chapters
    .map((item, idx) => {
      const href = `/docs/${encodedSeries}/${encodeURIComponent(item.slug)}`;
      return `<li><a href="${href}">${escapeHtml(String(idx + 1).padStart(2, "0"))} · ${escapeHtml(item.title)}</a></li>`;
    })
    .join("");

  const directory = listItems ? `<nav aria-label="${escapeHtml(title)} 目录"><ol>${listItems}</ol></nav>` : "";
  const lead = leadArticle ? buildArticleBody(leadArticle) : "";
  return `<section aria-label="${escapeHtml(title)}"><h1>${escapeHtml(title)}</h1>${directory}${lead}</section>`;
}
