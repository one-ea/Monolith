import {
  createPlainApiBaseErrorResponse,
  fetchBackend,
  hasBackend,
  type ApiEnv,
} from "../_shared";

const SAFE_FORWARD_HEADERS = ["Accept", "If-None-Match", "If-Modified-Since", "Range"] as const;

// 代理 /cdn/* 到 Workers 后端（仅允许 GET/HEAD，不透传 Cookie/Authorization）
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
  const pathAndSearch = `${url.pathname}${url.search}`;
  const hasRange = context.request.headers.has("Range");
  const isCacheableMedia = method === "GET" && url.pathname.startsWith("/cdn/uploads/") && !hasRange;
  const edgeCache = isCacheableMedia ? (caches as unknown as { default: Cache }).default : null;
  const cacheKey = isCacheableMedia ? new Request(url.toString(), { method: "GET" }) : null;

  if (edgeCache && cacheKey) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set("X-Edge-Cache", "HIT");
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
  }

  const forwardHeaders = new Headers();
  for (const name of SAFE_FORWARD_HEADERS) {
    const val = context.request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }

  const res = await fetchBackend(context.env, url, pathAndSearch, {
    method,
    headers: forwardHeaders,
  });

  if (edgeCache && cacheKey && res.status === 200) {
    const outHeaders = new Headers(res.headers);
    outHeaders.delete("Set-Cookie");
    if (!outHeaders.has("Cache-Control")) {
      outHeaders.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    const response = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: outHeaders,
    });
    context.waitUntil(edgeCache.put(cacheKey, response.clone()));
    response.headers.set("X-Edge-Cache", "MISS");
    return response;
  }

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
};
