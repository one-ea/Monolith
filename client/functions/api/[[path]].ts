import {
  createApiBaseErrorResponse,
  fetchBackend,
  hasBackend,
  type ApiEnv,
} from "../_shared";

// Cloudflare Pages Function — 反向代理所有 /api/* 请求到 Workers 后端
export const onRequest: PagesFunction<ApiEnv> = async (context) => {
  // 直接处理 CORS 预检请求，不转发
  if (context.request.method === "OPTIONS") {
    const origin = context.request.headers.get("Origin") || "*";
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
      },
    });
  }

  if (!hasBackend(context.env)) {
    const origin = context.request.headers.get("Origin") || "*";
    return createApiBaseErrorResponse({
      "Access-Control-Allow-Origin": origin,
      "Vary": "Origin",
    });
  }

  const url = new URL(context.request.url);
  const pathAndSearch = `${url.pathname}${url.search}`;

  const res = await fetchBackend(context.env, url, pathAndSearch, {
    method: context.request.method,
    headers: context.request.headers,
    body: context.request.method !== "GET" && context.request.method !== "HEAD"
      ? context.request.body
      : undefined,
    redirect: "manual", // 不跟随重定向，原样返回 30x
  });

  const origin = context.request.headers.get("Origin") || "*";
  const responseHeaders = new Headers(res.headers);
  responseHeaders.set("Access-Control-Allow-Origin", origin);
  // 保留后端为解锁响应设置的 Vary: Cookie, Authorization，再追加 Origin（去重）。
  const varyList = (responseHeaders.get("Vary") || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!varyList.some((item) => item.toLowerCase() === "origin")) {
    varyList.push("Origin");
  }
  responseHeaders.set("Vary", varyList.join(", "));

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: responseHeaders,
  });
};
