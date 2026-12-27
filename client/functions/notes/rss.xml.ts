import {
  createPlainApiBaseErrorResponse,
  fetchBackend,
  hasBackend,
  type ApiEnv,
} from "../_shared";

// 代理 /notes/rss.xml 到 Workers 后端（匿名 GET/HEAD，不透传 Cookie / Authorization）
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
  const res = await fetchBackend(context.env, url, "/notes/rss.xml", {
    method,
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
  });
  return new Response(method === "HEAD" ? null : res.body, {
    status: res.status,
    headers: res.headers,
  });
};
