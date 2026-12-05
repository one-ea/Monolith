import {
  createPlainApiBaseErrorResponse,
  fetchBackend,
  hasBackend,
  type ApiEnv,
} from "./_shared";

// 代理 /rss.xml 到 Workers 后端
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
  const res = await fetchBackend(context.env, url, `${url.pathname}${url.search}`, {
    method,
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
  });
  return new Response(res.body, {
    status: res.status,
    headers: res.headers,
  });
};
