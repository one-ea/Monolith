import {
  extractAuditUrls,
  extractTargetPostSlug,
  extractWebmentionMetadata,
  parseWebmentionEndpoint,
  verifySourceLinksTarget,
} from "@monolith/seo-core";
import { isSafeOutboundHttpsUrl } from "./security/outbound-url";
import { safeOutboundFetch } from "./security/safe-fetch";
import type {
  IDatabase,
  Webmention,
  WebmentionOutboxItem,
} from "./storage/interfaces";

/* ═══════════════════════════════════════════════════════════════════
   IndieWeb Webmention 收发引擎（P2.5）
   - 接收：逐跳 SSRF 校验 source，校验正文真实包含 target 链接，纯文本入库待审
   - 发送：仅允许公开无锁文章，逐跳发现 rel="webmention" 端点并安全 POST
   ═══════════════════════════════════════════════════════════════════ */

export const WEBMENTION_ENABLED_KEY = "webmention_enabled";
export const WEBMENTION_OUTBOUND_ENABLED_KEY = "webmention_outbound_enabled";
export const MAX_OUTBOUND_WEBMENTIONS = 10;
export const OUTBOUND_CONCURRENCY = 3;

const RECEIVE_MAX_BYTES = 256 * 1024;
const DISCOVER_MAX_BYTES = 128 * 1024;
const SEND_MAX_BYTES = 16 * 1024;

export type ReceiveWebmentionResult =
  | { ok: true; status: 202; webmention: Webmention }
  | { ok: false; status: 400; error: string };

export async function receiveWebmention(
  db: IDatabase,
  input: {
    source: string;
    target: string;
    siteOrigin: string;
    fetchImpl?: typeof fetch;
  },
): Promise<ReceiveWebmentionResult> {
  const source = input.source.trim();
  const target = input.target.trim();
  if (!source || !target) {
    return { ok: false, status: 400, error: "缺少 source 或 target 参数" };
  }
  if (source.length > 1000 || target.length > 1000) {
    return { ok: false, status: 400, error: "URL 长度超出限制" };
  }
  if (source === target) {
    return { ok: false, status: 400, error: "source 与 target 不能相同" };
  }
  if (!isSafeOutboundHttpsUrl(source)) {
    return { ok: false, status: 400, error: "source 地址未通过 HTTPS / SSRF 安全校验" };
  }

  const postSlug = extractTargetPostSlug(target, input.siteOrigin);
  if (!postSlug) {
    return { ok: false, status: 400, error: "target 并非本站可接收 Webmention 的公开文章" };
  }

  const access = await db.getPostAccess(postSlug);
  const now = Date.now();
  const publishMs = access?.post.publishAt ? Date.parse(access.post.publishAt) : NaN;
  // 统一返回模糊 400，防止探测文章是否存在或是否受访问锁保护
  if (
    !access
    || !access.post.published
    || !access.post.listed
    || access.locks.length > 0
    || (Number.isFinite(publishMs) && publishMs > now)
  ) {
    return { ok: false, status: 400, error: "target 并非本站可接收 Webmention 的公开文章" };
  }

  const fetched = await safeOutboundFetch(source, {
    method: "GET",
    timeoutMs: 5000,
    maxRedirects: 3,
    maxBytes: RECEIVE_MAX_BYTES,
    allowedContentTypes: ["text/html", "application/xhtml+xml"],
    fetchImpl: input.fetchImpl,
  });

  if (!fetched.ok) {
    return { ok: false, status: 400, error: `无法校验来源页面：${fetched.message}` };
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    return { ok: false, status: 400, error: `来源页面返回 HTTP ${fetched.status}` };
  }

  const html = fetched.text();
  const origin = input.siteOrigin.replace(/\/+$/, "");
  const canonicalTarget = `${origin}/posts/${encodeURIComponent(access.post.slug)}`;
  if (!verifySourceLinksTarget(html, target) && !verifySourceLinksTarget(html, canonicalTarget)) {
    return { ok: false, status: 400, error: "来源页面正文中未检测到指向目标文章的有效链接" };
  }

  const meta = extractWebmentionMetadata(html, fetched.finalUrl);
  const webmention = await db.upsertWebmention({
    postSlug: access.post.slug,
    sourceUrl: fetched.finalUrl,
    targetUrl: canonicalTarget,
    sourceTitle: meta.sourceTitle,
    authorName: meta.authorName,
    excerpt: meta.excerpt,
    verifiedAt: new Date().toISOString(),
  });

  return { ok: true, status: 202, webmention };
}

export type SendWebmentionsResult =
  | {
      ok: true;
      postSlug: string;
      scanned: number;
      sent: number;
      noEndpoint: number;
      failed: number;
      items: WebmentionOutboxItem[];
    }
  | {
      ok: false;
      status: 400 | 403 | 404;
      error: string;
    };

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const count = Math.min(Math.max(1, limit), items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) break;
        await worker(items[index]);
      }
    }),
  );
}

export async function sendWebmentionsForPost(
  db: IDatabase,
  slug: string,
  options: {
    siteOrigin: string;
    maxTargets?: number;
    fetchImpl?: typeof fetch;
  },
): Promise<SendWebmentionsResult> {
  const trimmedSlug = slug.trim();
  if (!trimmedSlug) return { ok: false, status: 400, error: "缺少文章 slug" };

  const access = await db.getPostAccess(trimmedSlug);
  if (!access) return { ok: false, status: 404, error: "文章不存在" };
  if (!access.post.published || !access.post.listed) {
    return { ok: false, status: 400, error: "仅支持为已发布且公开列出的文章发送 Webmention" };
  }
  if (access.post.publishAt) {
    const publishMs = Date.parse(access.post.publishAt);
    if (Number.isFinite(publishMs) && publishMs > Date.now()) {
      return { ok: false, status: 400, error: "定时文章尚未到达发布时间" };
    }
  }
  if (access.locks.length > 0) {
    return { ok: false, status: 403, error: "受访问锁保护的文章严禁对外发送 Webmention" };
  }

  const origin = options.siteOrigin.replace(/\/+$/, "");
  let originHost = "";
  try {
    originHost = new URL(origin).origin;
  } catch {
    originHost = "";
  }
  const sourcePostUrl = `${origin}/posts/${encodeURIComponent(access.post.slug)}`;
  const maxTargets = Math.max(1, Math.min(30, options.maxTargets ?? MAX_OUTBOUND_WEBMENTIONS));

  const extracted = extractAuditUrls(access.post.content || "");
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const rawLink of extracted.links) {
    const url = rawLink.startsWith("//") ? `https:${rawLink}` : rawLink;
    if (!isSafeOutboundHttpsUrl(url)) continue;
    try {
      const parsed = new URL(url);
      if (originHost && parsed.origin === originHost) continue;
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    targets.push(url);
    if (targets.length >= maxTargets) break;
  }

  const recorded: WebmentionOutboxItem[] = [];
  let sent = 0;
  let noEndpoint = 0;
  let failed = 0;

  await runWithConcurrency(targets, OUTBOUND_CONCURRENCY, async (targetUrl) => {
    const discovered = await safeOutboundFetch(targetUrl, {
      method: "GET",
      timeoutMs: 4500,
      maxRedirects: 3,
      maxBytes: DISCOVER_MAX_BYTES,
      allowedContentTypes: ["text/html", "application/xhtml+xml"],
      fetchImpl: options.fetchImpl,
    });

    if (!discovered.ok) {
      failed += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: "",
        status: "failed",
        httpStatus: discovered.status ?? null,
        detail: discovered.message.slice(0, 200),
      }));
      return;
    }

    if (discovered.status < 200 || discovered.status >= 300) {
      failed += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: "",
        status: "failed",
        httpStatus: discovered.status,
        detail: `目标页面返回 HTTP ${discovered.status}`,
      }));
      return;
    }

    const endpoint = parseWebmentionEndpoint({
      linkHeader: discovered.headers.get("link"),
      html: discovered.text(),
      baseUrl: discovered.finalUrl,
    });

    if (!endpoint) {
      noEndpoint += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: "",
        status: "no_endpoint",
        httpStatus: discovered.status,
        detail: "未发现 rel=\"webmention\" 接收端点",
      }));
      return;
    }

    if (!isSafeOutboundHttpsUrl(endpoint)) {
      failed += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: endpoint,
        status: "failed",
        httpStatus: null,
        detail: "发现的端点未通过 HTTPS / SSRF 安全校验",
      }));
      return;
    }

    const postBody = new URLSearchParams({ source: sourcePostUrl, target: targetUrl }).toString();
    const sentRes = await safeOutboundFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: postBody,
      timeoutMs: 4500,
      maxRedirects: 2,
      maxBytes: SEND_MAX_BYTES,
      fetchImpl: options.fetchImpl,
    });

    if (!sentRes.ok) {
      failed += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: endpoint,
        status: "failed",
        httpStatus: sentRes.status ?? null,
        detail: sentRes.message.slice(0, 200),
      }));
      return;
    }

    if (sentRes.status >= 200 && sentRes.status < 300) {
      sent += 1;
      recorded.push(await db.upsertWebmentionOutbox({
        postSlug: access.post.slug,
        targetUrl,
        endpointUrl: endpoint,
        status: "sent",
        httpStatus: sentRes.status,
        detail: `HTTP ${sentRes.status}`,
      }));
      return;
    }

    failed += 1;
    recorded.push(await db.upsertWebmentionOutbox({
      postSlug: access.post.slug,
      targetUrl,
      endpointUrl: endpoint,
      status: "failed",
      httpStatus: sentRes.status,
      detail: `接收端点返回 HTTP ${sentRes.status}`,
    }));
  });

  return {
    ok: true,
    postSlug: access.post.slug,
    scanned: targets.length,
    sent,
    noEndpoint,
    failed,
    items: recorded,
  };
}
