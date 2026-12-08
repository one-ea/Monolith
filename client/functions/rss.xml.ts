import {
  normalizeRssOrigin,
  renderRssFeed,
  RSS_CACHE_CONTROL,
  RSS_CONTENT_TYPE,
  RSS_DATA_FORMAT,
  type RssFeed,
} from "@monolith/seo-core";
import { renderBotMarkdown } from "./_markdown";
import {
  createPlainApiBaseErrorResponse,
  fetchBackend,
  hasBackend,
  type ApiEnv,
} from "./_shared";

const RSS_ACCEPT = "application/rss+xml, application/xml, text/xml";

// 由 Workers 批量读取公开文章，Pages 复用预渲染的 Markdown 渲染器。
// 仅允许 GET/HEAD，避免成为开放 method 转发器
export const onRequest: PagesFunction<ApiEnv> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (!hasBackend(context.env)) {
    return createPlainApiBaseErrorResponse();
  }

  const url = new URL(context.request.url);
  // RSS 永远匿名：不透传 Cookie / Authorization，避免解锁内容进入 public 缓存。
  const summarySearch = new URLSearchParams(url.search);
  summarySearch.delete("format");
  const summaryPath = summarySearch.size ? `${url.pathname}?${summarySearch}` : url.pathname;
  const summary = () => fetchBackend(context.env, url, summaryPath, {
    method,
    headers: { Accept: RSS_ACCEPT },
  });

  if (method === "HEAD") {
    const res = await summary();
    const headers = new Headers(res.headers);
    headers.delete("Content-Length");
    return new Response(null, { status: res.status, headers });
  }

  const dataSearch = new URLSearchParams(summarySearch);
  dataSearch.set("format", RSS_DATA_FORMAT);
  try {
    const upstream = await fetchBackend(context.env, url, `${url.pathname}?${dataSearch}`, {
      method,
      headers: { Accept: `application/json, ${RSS_ACCEPT}` },
    });
    if (upstream.status >= 500) {
      await upstream.body?.cancel();
    } else {
      // Preserve status responses and the XML returned by older Workers.
      const contentType = upstream.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
      if (!upstream.ok || contentType !== "application/json") return upstream;

      const feed = await upstream.json<RssFeed>();
      feed.siteOrigin = normalizeRssOrigin(feed.siteOrigin) ?? url.origin;
      const xml = renderRssFeed(feed, renderBotMarkdown);
      const headers = new Headers(upstream.headers);
      for (const name of ["Content-Length", "Content-Encoding", "ETag", "Last-Modified"]) headers.delete(name);
      headers.set("Content-Type", RSS_CONTENT_TYPE);
      headers.set("Cache-Control", RSS_CACHE_CONTROL);
      return new Response(xml, { status: upstream.status, headers });
    }
  } catch {
    // Fall back to the summary feed if the bulk response cannot be fetched or rendered.
  }
  return summary();
};
