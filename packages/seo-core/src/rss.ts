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
