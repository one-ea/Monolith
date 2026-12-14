import { buildPageDocument, parseImageSize, renderJsonLdScript, renderSeoHead, resolveOgImage, stripMarkdown, type BreadcrumbRef, type ImageSize, type SiteContext } from "@monolith/seo-core";
import { fetchBackend, hasBackend, type ApiEnv } from "./_shared";
import {
  buildArticleBody,
  buildPostIndexBody,
  buildSeriesIndexBody,
  injectRootHtml,
  pickSeriesLeadItem,
  splitPrerenderSeriesItems,
  stripDefaultSeoTags,
  type PrerenderPostItem,
  type PrerenderSeriesItem,
} from "./_prerender";
import { escapeHtml } from "./_markdown";
import { withSiteTheme } from "./_site-theme";

// Cloudflare Pages Function — 爬虫预渲染中间件
// 拦截社交平台/搜索引擎/AI 抓取器，返回带完整 SEO head 与真实正文的 HTML；
// head 由 @monolith/seo-core 统一生成（与 SPA 的 SeoHead 同一数据源），
// 正文由 _prerender 纯函数构建并注入 #root（_markdown 提供无 DOM 的净化渲染）。
// 普通用户请求不受影响，直接返回 SPA（React 挂载时自然替换预渲染内容）。

const BOT_UA_REGEX =
  /bot|crawl|spider|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Discordbot|Embedly|Quora Link Preview|Showyoubot|outbrain|pinterest|vkShare|W3C_Validator|baiduspider|yandex|sogou|360Spider|MicroMessenger|QQ\/|Weibo|DingTalk|Feishu|Lark|Bytespider|Applebot|BingPreview|GPTBot|OAI-SearchBot|ClaudeBot|PerplexityBot|Google-Extended/i;

interface Env extends ApiEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

// 拉取的公开设置中，构建 head 所需的字段
interface PublicSeoSettings {
  site_title?: string;
  site_description?: string;
  site_og_image?: string;
  author_name?: string;
  author_avatar?: string;
}

type PrerenderContext = Parameters<PagesFunction<Env>>[0];

const appendVary = (headers: Headers, token: string) => {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", token);
    return;
  }
  const parts = existing.split(",").map((p) => p.trim().toLowerCase());
  if (!parts.includes(token.toLowerCase())) {
    headers.set("Vary", `${existing}, ${token}`);
  }
};

const withHsts: PagesFunction<Env> = async (context) => {
  const response = await context.next();
  if (new URL(context.request.url).protocol !== "https:") return response;
  if (response.headers.has("Strict-Transport-Security")) return response;

  // Match the backend policy without overriding headers from downstream handlers.
  const secured = new Response(response.body, response);
  secured.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  return secured;
};

// —— og:image 尺寸探测：只读文件头前 256KB（JPEG SOF 几乎总在头部），1 小时缓存，2 秒超时 ——
const ogImageSizeCache = new Map<string, { size: ImageSize; expires: number }>();

async function probeImageSize(url: string): Promise<ImageSize | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  const cached = ogImageSizeCache.get(url);
  if (cached && cached.expires > Date.now()) return cached.size;
  try {
    const res = await fetch(url, { headers: { Accept: "image/*" }, signal: AbortSignal.timeout(2000) });
    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (received < 262144) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
    }
    try { await reader.cancel(); } catch { /* 连接已结束 */ }

    const head = new Uint8Array(received);
    let pos = 0;
    for (const chunk of chunks) {
      if (pos >= head.length) break;
      head.set(chunk.subarray(0, head.length - pos), pos);
      pos += chunk.length;
    }

    const size = parseImageSize(head);
    if (size) ogImageSizeCache.set(url, { size, expires: Date.now() + 3_600_000 });
    return size;
  } catch {
    return null;
  }
}

/** /posts/:slug.md → 后端 Markdown 输出（AI/Agent 友好内容接口）。
    Pages Functions 的 [param] 动态路由对带扩展名的路径支持不确定，统一在中间件分流最稳 */
const markdownProxy: PagesFunction<Env> = async (context) => {
  const { request } = context;
  const mdMatch = new URL(request.url).pathname.match(/^\/posts\/([^/]+)\.md$/);
  if (!mdMatch) return context.next();

  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (!hasBackend(context.env)) return context.next();

  // 不透传客户端 headers，避免泄漏 Cookie / Authorization 给后端代理链路
  const res = await fetchBackend(context.env, request.url, `/posts/${mdMatch[1]}.md`, {
    method,
    headers: { Accept: "text/markdown" },
  });
  return new Response(res.body, {
    status: res.status,
    headers: res.headers,
  });
};

/* ═══════════ 预渲染：head + 真实正文 ═══════════ */

const BACKEND_FETCH_HEADERS = { "User-Agent": "Monolith-Prerender/1.0", "X-Monolith-Prerender": "1" };

// 首页索引的链接发现上限；归档页不设上限（否则超过上限的文章对不执行 JS 的爬虫不可发现）
const HOME_INDEX_LIMIT = 200;

function botHtmlResponse(html: string): Response {
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // 10 分钟窗口：内容编辑后爬虫侧最长延迟一档刷新，避免 24h 陈旧正文
      "Cache-Control": "public, max-age=600, s-maxage=600",
      "X-Robots-Tag": "index, follow",
      "Vary": "User-Agent",
    },
  });
}

/** 回退 SPA 并声明 Vary: User-Agent。
    预渲染路径上的每一个回退都必须经过这里：同一 URL 存在 SPA / 预渲染两种响应，
    缺少 Vary 的回退会让边缘缓存把其中一种混发给另一类 UA。 */
async function spaFallback(context: PrerenderContext): Promise<Response> {
  const spaRes = await context.next();
  const varied = new Response(spaRes.body, spaRes);
  appendVary(varied.headers, "User-Agent");
  return varied;
}

/** 404 页返回真实 404 + noindex 消除 Soft-404 */
async function notFoundResponse(context: PrerenderContext): Promise<Response> {
  const fallback = await spaFallback(context);
  const outHeaders = new Headers(fallback.headers);
  outHeaders.set("X-Robots-Tag", "noindex, nofollow");
  outHeaders.set("Cache-Control", "no-store");
  return new Response(fallback.body, {
    status: 404,
    statusText: "Not Found",
    headers: outHeaders,
  });
}

/** 受保护内容（401 等）：回退 SPA 并标记 noindex */
async function noIndexFallback(context: PrerenderContext): Promise<Response> {
  const fallback = await spaFallback(context);
  const outHeaders = new Headers(fallback.headers);
  outHeaders.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(fallback.body, { status: fallback.status, statusText: fallback.statusText, headers: outHeaders });
}

async function fetchIndexHtml(context: PrerenderContext): Promise<string> {
  // 获取原始 index.html（用根路径请求静态资源）
  const indexUrl = new URL("/", context.request.url);
  const assetRes = await context.env.ASSETS.fetch(new Request(indexUrl.toString()));
  return await assetRes.text();
}

async function fetchPublicSettings(env: Env, url: URL): Promise<PublicSeoSettings> {
  try {
    const res = await fetchBackend(env, url, "/api/settings/public", { headers: BACKEND_FETCH_HEADERS });
    return res.ok ? (await res.json()) as PublicSeoSettings : {};
  } catch {
    return {};
  }
}

function buildSiteContext(url: URL, settings: PublicSeoSettings): SiteContext {
  const siteTitle = settings.site_title?.trim() || "Monolith";
  return {
    origin: url.origin,
    title: siteTitle,
    description: settings.site_description?.trim() || "",
    author: {
      name: settings.author_name?.trim() || siteTitle,
      ...(settings.author_avatar?.trim() ? { avatar: settings.author_avatar.trim() } : {}),
    },
    ...(settings.site_og_image?.trim() ? { ogImageDefault: settings.site_og_image.trim() } : {}),
    locale: "zh-CN",
  };
}

function renderHeadInto(html: string, head: string): string {
  return html.replace("</head>", () => `    ${head}\n  </head>`);
}

interface BackendPostPayload {
  title: string;
  excerpt: string;
  content: string;
  slug: string;
  seriesSlug?: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  coverImage?: string | null;
}

function safeDecodePathParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

async function renderPostDocumentResponse(options: {
  context: PrerenderContext;
  url: URL;
  post: BackendPostPayload;
  settings: PublicSeoSettings;
  indexHtml: string;
  path: string;
  title: string;
  description?: string | null;
  breadcrumbs: BreadcrumbRef[];
}): Promise<Response> {
  const { context, url, post, settings, indexHtml, path, title, description, breadcrumbs } = options;
  const site = buildSiteContext(url, settings);
  const resolvedDesc = description ?? (post.excerpt?.trim() || stripMarkdown(post.content || "").slice(0, 160));

  const doc = buildPageDocument({
    path,
    title,
    type: "article",
    description: resolvedDesc || null,
    contentMarkdown: post.content,
    coverImage: post.coverImage ?? null,
    publishedAt: post.createdAt,
    modifiedAt: post.updatedAt || null,
    tags: post.tags,
    breadcrumbs,
    site,
  });

  // 探测最终 og:image 的真实尺寸（缓存 + 超时兜底，失败则省略尺寸 meta）
  const imageSize = await probeImageSize(resolveOgImage(doc));
  const renderDoc = imageSize ? { ...doc, ogImageSize: imageSize } : doc;

  const metaParts = [post.createdAt?.slice(0, 10)].filter(Boolean) as string[];
  if (settings.author_name?.trim()) metaParts.push(settings.author_name.trim());
  const body = buildArticleBody({
    title: post.title,
    content: post.content || "",
    meta: metaParts.length > 0 ? escapeHtml(metaParts.join(" · ")) : undefined,
  });

  let html = stripDefaultSeoTags(indexHtml);
  html = renderHeadInto(html, `${renderSeoHead(renderDoc)}\n    ${renderJsonLdScript(renderDoc)}`);
  const injected = injectRootHtml(html, body);
  if (!injected) return spaFallback(context);
  return botHtmlResponse(injected);
}

/** /posts/:slug — 完整文章正文 + 文章级 head */
async function prerenderPost(context: PrerenderContext, url: URL, rawSlug: string): Promise<Response> {
  const slug = safeDecodePathParam(rawSlug);
  if (!slug) return notFoundResponse(context);

  // 独立 IO 并发：文章、公开设置、静态 index.html 互不依赖
  const [apiResult, settingsResult, indexHtmlResult] = await Promise.allSettled([
    fetchBackend(context.env, url, `/api/posts/${encodeURIComponent(slug)}`, { headers: BACKEND_FETCH_HEADERS }),
    fetchBackend(context.env, url, "/api/settings/public", { headers: BACKEND_FETCH_HEADERS }),
    fetchIndexHtml(context),
  ]);
  if (apiResult.status === "rejected" || indexHtmlResult.status === "rejected") return spaFallback(context);
  const apiRes = apiResult.value;

  if (!apiRes.ok) {
    // 文章不存在：真实 404 + noindex，消除 Soft-404。
    if (apiRes.status === 404) return notFoundResponse(context);
    // 需要访问密码（401）：不要把受保护内容渲染进 head/正文，并标记 noindex。
    if (apiRes.status === 401) return noIndexFallback(context);
    // 其余（429 / 5xx 等临时故障）：普通 SPA 回退，不带任何收录指令，
    // 否则一次后端抖动就会让搜索引擎把公开文章移出索引。
    return spaFallback(context);
  }

  const post = (await apiRes.json()) as BackendPostPayload;
  const settings: PublicSeoSettings = settingsResult.status === "fulfilled" && settingsResult.value.ok
    ? await settingsResult.value.json()
    : {};

  return renderPostDocumentResponse({
    context,
    url,
    post,
    settings,
    indexHtml: indexHtmlResult.value,
    path: `/posts/${encodeURIComponent(post.slug)}`,
    title: post.title,
    breadcrumbs: [
      { name: "首页", url: "/" },
      { name: post.title, url: `/posts/${encodeURIComponent(post.slug)}` },
    ],
  });
}

/** /docs/:seriesSlug — 文档系列目录（及默认导读正文）+ collection 级 head */
async function prerenderDocsSeries(context: PrerenderContext, url: URL, rawSeriesSlug: string): Promise<Response> {
  const seriesSlug = safeDecodePathParam(rawSeriesSlug);
  if (!seriesSlug) return notFoundResponse(context);

  const [seriesResult, settingsResult, indexHtmlResult] = await Promise.allSettled([
    fetchBackend(context.env, url, `/api/series/${encodeURIComponent(seriesSlug)}`, { headers: BACKEND_FETCH_HEADERS }),
    fetchBackend(context.env, url, "/api/settings/public", { headers: BACKEND_FETCH_HEADERS }),
    fetchIndexHtml(context),
  ]);
  if (seriesResult.status === "rejected" || indexHtmlResult.status === "rejected") return spaFallback(context);

  const seriesRes = seriesResult.value;
  if (!seriesRes.ok) {
    if (seriesRes.status === 404) return notFoundResponse(context);
    if (seriesRes.status === 401) return noIndexFallback(context);
    return spaFallback(context);
  }

  const items = (await seriesRes.json()) as PrerenderSeriesItem[];
  if (!Array.isArray(items) || items.length === 0) return notFoundResponse(context);

  const settings: PublicSeoSettings = settingsResult.status === "fulfilled" && settingsResult.value.ok
    ? await settingsResult.value.json()
    : {};

  const { readmeItem, chapters } = splitPrerenderSeriesItems(items);
  // 只有匹配 README 约定的文章才渲染为概览正文；普通首章仅提取摘要与封面元数据（与客户端 docs.tsx 对齐）
  let metaPost: BackendPostPayload | null = null;
  const fetchSlug = readmeItem?.slug ?? chapters[0]?.slug ?? pickSeriesLeadItem(items)?.slug ?? null;
  if (fetchSlug) {
    try {
      const leadRes = await fetchBackend(
        context.env,
        url,
        `/api/posts/${encodeURIComponent(fetchSlug)}`,
        { headers: BACKEND_FETCH_HEADERS },
      );
      if (leadRes.ok) {
        const candidate = (await leadRes.json()) as BackendPostPayload;
        if ((candidate.seriesSlug || "") === seriesSlug) {
          metaPost = candidate;
        }
      }
    } catch {
      /* 导读拉取失败不影响目录页正常预渲染 */
    }
  }
  const readmePost = readmeItem ? metaPost : null;

  const encodedSeries = encodeURIComponent(seriesSlug);
  const seriesPath = `/docs/${encodedSeries}`;
  const fallbackList = chapters.length > 0 ? chapters : items;
  const fallbackDesc = `文档系列「${seriesSlug}」，共 ${chapters.length} 篇：${fallbackList.slice(0, 5).map((item) => item.title).join("、")}`;
  const description = metaPost
    ? (metaPost.excerpt?.trim() || stripMarkdown(metaPost.content || "").slice(0, 160) || fallbackDesc)
    : fallbackDesc;

  const doc = buildPageDocument({
    path: seriesPath,
    title: `${seriesSlug} 文档系列`,
    type: "collection",
    description,
    coverImage: metaPost?.coverImage ?? null,
    breadcrumbs: [
      { name: "首页", url: "/" },
      { name: seriesSlug, url: seriesPath },
    ],
    site: buildSiteContext(url, settings),
  });

  const imageSize = doc.coverImage ? await probeImageSize(resolveOgImage(doc)) : null;
  const renderDoc = imageSize ? { ...doc, ogImageSize: imageSize } : doc;

  const readmeMeta = readmePost
    ? [readmePost.createdAt?.slice(0, 10), settings.author_name?.trim()].filter(Boolean).join(" · ")
    : "";
  const body = buildSeriesIndexBody({
    seriesSlug,
    title: `${seriesSlug} 文档系列`,
    items,
    leadArticle: readmePost
      ? {
          title: readmePost.title,
          content: readmePost.content || "",
          meta: readmeMeta ? escapeHtml(readmeMeta) : undefined,
        }
      : null,
  });

  let html = stripDefaultSeoTags(indexHtmlResult.value);
  html = renderHeadInto(html, `${renderSeoHead(renderDoc)}\n    ${renderJsonLdScript(renderDoc)}`);
  const injected = injectRootHtml(html, body);
  if (!injected) return spaFallback(context);
  return botHtmlResponse(injected);
}

/** /docs/:seriesSlug/:slug — 文档章节正文 + 文章级 head（校验系列归属与锁状态） */
async function prerenderDocsArticle(
  context: PrerenderContext,
  url: URL,
  rawSeriesSlug: string,
  rawSlug: string,
): Promise<Response> {
  const seriesSlug = safeDecodePathParam(rawSeriesSlug);
  const slug = safeDecodePathParam(rawSlug);
  if (!seriesSlug || !slug) return notFoundResponse(context);

  const [apiResult, settingsResult, indexHtmlResult] = await Promise.allSettled([
    fetchBackend(context.env, url, `/api/posts/${encodeURIComponent(slug)}`, { headers: BACKEND_FETCH_HEADERS }),
    fetchBackend(context.env, url, "/api/settings/public", { headers: BACKEND_FETCH_HEADERS }),
    fetchIndexHtml(context),
  ]);
  if (apiResult.status === "rejected" || indexHtmlResult.status === "rejected") return spaFallback(context);
  const apiRes = apiResult.value;

  if (!apiRes.ok) {
    if (apiRes.status === 404) return notFoundResponse(context);
    if (apiRes.status === 401) return noIndexFallback(context);
    return spaFallback(context);
  }

  const post = (await apiRes.json()) as BackendPostPayload;
  if ((post.seriesSlug || "") !== seriesSlug) {
    return notFoundResponse(context);
  }

  const settings: PublicSeoSettings = settingsResult.status === "fulfilled" && settingsResult.value.ok
    ? await settingsResult.value.json()
    : {};

  const encodedSeries = encodeURIComponent(seriesSlug);
  const articlePath = `/docs/${encodedSeries}/${encodeURIComponent(post.slug)}`;
  const fallbackDesc = post.excerpt?.trim() || stripMarkdown(post.content || "").slice(0, 160) || `${seriesSlug} 文档系列`;

  return renderPostDocumentResponse({
    context,
    url,
    post,
    settings,
    indexHtml: indexHtmlResult.value,
    path: articlePath,
    title: `${seriesSlug} · ${post.title}`,
    description: fallbackDesc,
    breadcrumbs: [
      { name: "首页", url: "/" },
      { name: "文档", url: `/docs/${encodedSeries}` },
      { name: post.title, url: articlePath },
    ],
  });
}

/** /page/:slug — 独立页正文 + page 级 head */
async function prerenderPage(context: PrerenderContext, url: URL, slug: string): Promise<Response> {
  // 独立 IO 并发：页面内容、公开设置、静态 index.html 互不依赖
  const [apiRes, settings, indexHtml] = await Promise.all([
    fetchBackend(context.env, url, `/api/pages/${slug}`, { headers: BACKEND_FETCH_HEADERS }),
    fetchPublicSettings(context.env, url),
    fetchIndexHtml(context),
  ]);
  if (!apiRes.ok) {
    if (apiRes.status === 404) return notFoundResponse(context);
    return spaFallback(context);
  }

  const page = (await apiRes.json()) as {
    slug: string;
    title: string;
    content: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const site = buildSiteContext(url, settings);
  const description = stripMarkdown(page.content || "").slice(0, 160);

  const doc = buildPageDocument({
    path: `/page/${page.slug}`,
    title: page.title,
    type: "page",
    description: description || null,
    contentMarkdown: page.content,
    modifiedAt: page.updatedAt || page.createdAt || null,
    breadcrumbs: [
      { name: "首页", url: "/" },
      { name: page.title, url: `/page/${page.slug}` },
    ],
    site,
  });

  const date = (page.updatedAt || page.createdAt || "").slice(0, 10);
  const body = buildArticleBody({
    title: page.title,
    content: page.content || "",
    meta: date ? escapeHtml(date) : undefined,
  });

  let html = stripDefaultSeoTags(indexHtml);
  html = renderHeadInto(html, `${renderSeoHead(doc)}\n    ${renderJsonLdScript(doc)}`);
  const injected = injectRootHtml(html, body);
  if (!injected) return spaFallback(context);
  return botHtmlResponse(injected);
}

/** / 与 /archive — 索引型正文：站内文章链接的发现入口 */
async function prerenderIndex(context: PrerenderContext, url: URL, pathname: string): Promise<Response> {
  const isArchive = pathname === "/archive";
  // 独立 IO 并发：文章列表、归档页所需的公开设置、静态 index.html 互不依赖
  const [postsRes, settings, indexHtml] = await Promise.all([
    fetchBackend(context.env, url, "/api/posts", { headers: BACKEND_FETCH_HEADERS }),
    isArchive ? fetchPublicSettings(context.env, url) : Promise.resolve({} as PublicSeoSettings),
    fetchIndexHtml(context),
  ]);
  if (!postsRes.ok) return spaFallback(context);
  const posts = (await postsRes.json()) as PrerenderPostItem[];
  if (!Array.isArray(posts)) return spaFallback(context);

  // 归档页列出全部文章：它是超过首页上限后唯一的站内发现入口
  const body = buildPostIndexBody(isArchive ? "归档" : "最新文章", posts, isArchive ? posts.length : HOME_INDEX_LIMIT);

  let html = indexHtml;
  if (isArchive) {
    const siteTitle = settings.site_title?.trim() || "Monolith";
    const doc = buildPageDocument({
      path: "/archive",
      title: `归档 · ${siteTitle}`,
      type: "collection",
      description: `共 ${posts.length} 篇已发布文章，按时间倒序排列。`,
      breadcrumbs: [
        { name: "首页", url: "/" },
        { name: "归档", url: "/archive" },
      ],
      site: buildSiteContext(url, settings),
    });
    html = stripDefaultSeoTags(html);
    html = renderHeadInto(html, `${renderSeoHead(doc)}\n    ${renderJsonLdScript(doc)}`);
  }
  // 首页保留静态默认 head（含站点级 og 标签），只注入正文

  const injected = injectRootHtml(html, body);
  if (!injected) return spaFallback(context);
  return botHtmlResponse(injected);
}

const prerender: PagesFunction<Env> = async (context) => {
  const { request } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;

  // 预渲染覆盖的内容路由；其余路径直接放行
  const postMatch = pathname.match(/^\/posts\/([^/]+)$/);
  const pageMatch = pathname.match(/^\/page\/([^/]+)$/);
  const docsArticleMatch = pathname.match(/^\/docs\/([^/]+)\/([^/]+)$/);
  const docsSeriesMatch = pathname.match(/^\/docs\/([^/]+)$/);
  const isArchive = pathname === "/archive";
  const isHome = pathname === "/";
  if (!postMatch && !pageMatch && !docsArticleMatch && !docsSeriesMatch && !isArchive && !isHome) {
    return context.next();
  }

  // 普通访客 → 直接返回 SPA；Vary: User-Agent 避免边缘把 SPA/预渲染混用缓存
  const ua = request.headers.get("user-agent") || "";
  if (!BOT_UA_REGEX.test(ua)) {
    return spaFallback(context);
  }

  // 爬虫请求 → 从后端获取数据并渲染完整 head + 正文
  if (!hasBackend(context.env)) {
    return spaFallback(context);
  }

  try {
    if (postMatch) return await prerenderPost(context, url, postMatch[1]);
    if (pageMatch) return await prerenderPage(context, url, pageMatch[1]);
    if (docsArticleMatch) return await prerenderDocsArticle(context, url, docsArticleMatch[1], docsArticleMatch[2]);
    if (docsSeriesMatch) return await prerenderDocsSeries(context, url, docsSeriesMatch[1]);
    return await prerenderIndex(context, url, pathname);
  } catch {
    // 后端请求失败，回退到 SPA
    return spaFallback(context);
  }
};

const themeForReaders: PagesFunction<Env> = (context) =>
  BOT_UA_REGEX.test(context.request.headers.get("User-Agent") || "")
    ? context.next()
    : withSiteTheme(context);

export const onRequest = [withHsts, markdownProxy, themeForReaders, prerender];
