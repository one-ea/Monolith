import { isSafeOutboundHttpsUrl } from "./outbound-url";

/* ═══════════════════════════════════════════════════════════════════
   受控出站 HTTPS 抓取基元（Workers 兼容，零 Node 内置模块）
   在 outbound-url.ts 的域名/IPv4/IPv6 SSRF 校验之上，补齐：
     - 强制 redirect: "manual"，逐跳复验 Location（防 302 跳进内网）
     - 限制最大跳转次数（默认 3）
     - AbortController 超时（默认 5000ms）
     - 流式字节上限读取（防大响应体打爆 Workers 内存）
     - 可选 Content-Type 前缀白名单
   服务对象：友链 RSS 聚合、石碑风化报告死链巡检、Webmention 收发。
   ═══════════════════════════════════════════════════════════════════ */

export interface SafeOutboundFetchOptions {
  method?: "GET" | "HEAD" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  allowedContentTypes?: readonly string[];
  userAgent?: string;
  fetchImpl?: typeof fetch;
}

export interface SafeOutboundResult {
  ok: true;
  status: number;
  finalUrl: string;
  contentType: string;
  headers: Headers;
  bytes: Uint8Array;
  text: () => string;
}

export interface SafeOutboundFailure {
  ok: false;
  reason:
    | "blocked_url"
    | "too_many_redirects"
    | "invalid_redirect"
    | "timeout"
    | "network_error"
    | "unsupported_content_type"
    | "body_too_large";
  status?: number;
  message: string;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_USER_AGENT = "MonolithBot/3 (+https://monolith-client.pages.dev)";

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function readBodyWithLimit(
  response: Response,
  maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false }> {
  const declaredLength = Number(response.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false };
  }
  if (!response.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

export async function safeOutboundFetch(
  initialUrl: string,
  options: SafeOutboundFetchOptions = {},
): Promise<SafeOutboundResult | SafeOutboundFailure> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const method = options.method ?? "GET";

  let currentUrl = initialUrl.trim();
  if (!isSafeOutboundHttpsUrl(currentUrl)) {
    return { ok: false, reason: "blocked_url", message: "目标地址未通过 HTTPS / SSRF 安全校验" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      let response: Response;
      try {
        response = await fetchFn(currentUrl, {
          method,
          headers: {
            "User-Agent": options.userAgent ?? DEFAULT_USER_AGENT,
            ...options.headers,
          },
          body: method === "GET" || method === "HEAD" ? undefined : options.body,
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          return { ok: false, reason: "timeout", message: `请求超时（>${timeoutMs}ms）` };
        }
        return {
          ok: false,
          reason: "network_error",
          message: err instanceof Error ? err.message : "网络请求失败",
        };
      }

      if (isRedirectStatus(response.status)) {
        if (method === "POST" && response.status !== 307 && response.status !== 308) {
          return {
            ok: false,
            reason: "invalid_redirect",
            status: response.status,
            message: `POST 请求不支持跟随 HTTP ${response.status} 重定向`,
          };
        }
        if (hop >= maxRedirects) {
          return {
            ok: false,
            reason: "too_many_redirects",
            status: response.status,
            message: `重定向次数超过上限（${maxRedirects}）`,
          };
        }
        const location = response.headers.get("location");
        if (!location) {
          return {
            ok: false,
            reason: "invalid_redirect",
            status: response.status,
            message: "重定向响应缺少 Location 头",
          };
        }
        let nextUrl: string;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          return {
            ok: false,
            reason: "invalid_redirect",
            status: response.status,
            message: "重定向 Location 无效",
          };
        }
        if (!isSafeOutboundHttpsUrl(nextUrl)) {
          return {
            ok: false,
            reason: "blocked_url",
            status: response.status,
            message: "重定向目标未通过 HTTPS / SSRF 安全校验",
          };
        }
        currentUrl = nextUrl;
        continue;
      }

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      if (options.allowedContentTypes && options.allowedContentTypes.length > 0 && contentType) {
        const matched = options.allowedContentTypes.some((prefix) =>
          contentType.includes(prefix.toLowerCase()),
        );
        if (!matched) {
          return {
            ok: false,
            reason: "unsupported_content_type",
            status: response.status,
            message: `不支持的响应类型：${contentType}`,
          };
        }
      }

      if (method === "HEAD") {
        return {
          ok: true,
          status: response.status,
          finalUrl: currentUrl,
          contentType,
          headers: response.headers,
          bytes: new Uint8Array(0),
          text: () => "",
        };
      }

      const bodyResult = await readBodyWithLimit(response, maxBytes);
      if (!bodyResult.ok) {
        return {
          ok: false,
          reason: "body_too_large",
          status: response.status,
          message: `响应体超过上限（${maxBytes} 字节）`,
        };
      }

      const decoder = new TextDecoder("utf-8", { fatal: false });
      return {
        ok: true,
        status: response.status,
        finalUrl: currentUrl,
        contentType,
        headers: response.headers,
        bytes: bodyResult.bytes,
        text: () => decoder.decode(bodyResult.bytes),
      };
    }

    return { ok: false, reason: "too_many_redirects", message: `重定向次数超过上限（${maxRedirects}）` };
  } finally {
    clearTimeout(timer);
  }
}
