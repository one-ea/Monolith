export const RSS_DATA_FORMAT = "feed-data";
export const RSS_CONTENT_TYPE = "application/xml; charset=utf-8";
export const RSS_CACHE_CONTROL = "public, max-age=3600";

export interface RssFeed {
  siteTitle: string;
  siteDescription: string;
  siteOrigin: string;
  buildDate: string;
  items: {
    slug: string;
    title: string;
    excerpt: string;
    pubDate: string;
    markdown?: string;
  }[];
}

export function normalizeRssOrigin(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.origin;
    }
  } catch {
    return undefined;
  }
}

function xmlText(value: string): string {
  // XML 1.0 allows tabs, line breaks, and the scalar ranges below.
  return value.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "\uFFFD");
}

function escapeXml(value: string): string {
  return xmlText(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function toCdata(html: string): string {
  return `<![CDATA[${xmlText(html).split("]]>").join("]]]]><![CDATA[>")}]]>`;
}

export function renderRssFeed(feed: RssFeed, renderMarkdown?: (markdown: string, postUrl: string) => string): string {
  let hasContent = false;
  const items = feed.items.map((item) => {
    const postUrl = `${feed.siteOrigin}/posts/${encodeURIComponent(xmlText(item.slug))}`;
    const html = item.markdown?.trim() ? renderMarkdown?.(item.markdown, postUrl) : undefined;
    const content = html?.trim() ? `\n      <content:encoded>${toCdata(html)}</content:encoded>` : "";
    hasContent ||= Boolean(content);

    return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(postUrl)}</link>
      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>
      <description>${escapeXml(item.excerpt)}</description>
      <pubDate>${escapeXml(item.pubDate)}</pubDate>${content}
    </item>`;
  }).join("\n");
  const contentNamespace = hasContent ? ' xmlns:content="http://purl.org/rss/1.0/modules/content/"' : "";
  const siteOrigin = escapeXml(feed.siteOrigin);

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"${contentNamespace}>
  <channel>
    <title>${escapeXml(feed.siteTitle)}</title>
    <link>${siteOrigin}</link>
    <description>${escapeXml(feed.siteDescription)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${escapeXml(feed.buildDate)}</lastBuildDate>
    <atom:link href="${siteOrigin}/rss.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>`;
}

export interface NotesRssFeed {
  siteTitle: string;
  siteDescription: string;
  siteOrigin: string;
  buildDate: string;
  items: {
    id: number;
    content: string;
    linkUrl?: string;
    linkTitle?: string;
    mediaUrls?: string[];
    tags?: string[];
    pubDate: string;
  }[];
}

function summarizeNoteTitle(content: string, id: number): string {
  const firstLine = (content || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).find(Boolean) || "";
  if (!firstLine) return `碎碎念 #${id}`;
  return firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
}

/** 渲染碎碎念独立 RSS 源（/notes/rss.xml），仅输出纯文本与转义后的外链 */
export function renderNotesRssFeed(feed: NotesRssFeed): string {
  const origin = escapeXml(feed.siteOrigin);
  const channelLink = `${origin}/notes`;
  const items = feed.items.map((item) => {
    const itemUrl = `${feed.siteOrigin}/notes#note-${item.id}`;
    const title = summarizeNoteTitle(item.content, item.id);
    const descParts = [item.content.trim()];
    if (item.linkUrl) {
      descParts.push(item.linkTitle ? `${item.linkTitle}: ${item.linkUrl}` : item.linkUrl);
    }
    const categories = (item.tags || [])
      .filter((tag) => tag.trim())
      .map((tag) => `\n      <category>${escapeXml(tag.trim())}</category>`)
      .join("");
    return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(itemUrl)}</link>
      <guid isPermaLink="false">${escapeXml(`note-${item.id}`)}</guid>
      <description>${escapeXml(descParts.filter(Boolean).join("\n\n"))}</description>
      <pubDate>${escapeXml(item.pubDate)}</pubDate>${categories}
    </item>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${feed.siteTitle} · 碎碎念`)}</title>
    <link>${channelLink}</link>
    <description>${escapeXml(feed.siteDescription || `${feed.siteTitle} 的轻量动态流与近况记录。`)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${escapeXml(feed.buildDate)}</lastBuildDate>
    <atom:link href="${origin}/notes/rss.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>`;
}
