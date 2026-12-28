import { buildCustomThemeCss, validateCustomThemeJson } from "@monolith/seo-core";
import { fetchBackend, hasBackend, type ApiEnv } from "./_shared";

const THEME_MARKER = "<!-- site-theme-bootstrap -->";
let cachedTheme: { origin: string; script: string; expires: number } | undefined;

async function loadSiteTheme(env: ApiEnv, url: URL): Promise<string> {
  if (cachedTheme?.origin === url.origin && cachedTheme.expires > Date.now()) {
    return cachedTheme.script;
  }
  try {
    const response = await fetchBackend(env, url, "/api/settings/public", {
      signal: AbortSignal.timeout(500),
    });
    if (!response.ok) return "";
    const {
      site_theme_mode: mode,
      site_theme_design: design,
      custom_theme_json: customThemeJson,
      site_theme_accent: accentRaw,
    } = await response.json() as Record<string, unknown>;
    if (mode !== "light" && mode !== "dark" && mode !== "system") return "";
    if (design !== "classic" && design !== "apple" && design !== "pixel" && design !== "voxel") return "";
    const accent = typeof accentRaw === "string" && /^\d{1,3}$/.test(accentRaw) && Number(accentRaw) <= 360
      ? Number(accentRaw) % 360
      : undefined;
    let styleTag = "";
    if (typeof customThemeJson === "string" && customThemeJson.trim()) {
      const validated = validateCustomThemeJson(customThemeJson);
      if (validated.ok) {
        const css = buildCustomThemeCss(validated.theme);
        if (css) styleTag = `<style id="monolith-custom-theme">${css}</style>`;
      }
    }
    const script = `<script>window.__MONOLITH_SITE_THEME__=${JSON.stringify({ mode, design, accent })};</script>${styleTag}`;
    cachedTheme = { origin: url.origin, script, expires: Date.now() + 15_000 };
    return script;
  } catch {
    return "";
  }
}

export const withSiteTheme: PagesFunction<ApiEnv> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const dest = request.headers.get("Sec-Fetch-Dest");
  const navigation = dest ? dest === "document" : request.headers.get("Accept")?.includes("text/html");
  if (request.method !== "GET" || !navigation || !hasBackend(env)
    || url.pathname.startsWith("/api/") || url.pathname.startsWith("/cdn/")) {
    return context.next();
  }

  // Validators on the static shell predate the injected settings.
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  const response = await context.next(new Request(request, { headers }));
  if (response.status !== 200 || !response.headers.get("Content-Type")?.includes("text/html")) {
    return response;
  }

  const html = await response.text();
  const hasMarker = html.includes(THEME_MARKER);
  const script = hasMarker ? await loadSiteTheme(env, url) : "";
  const outHeaders = new Headers(response.headers);
  if (hasMarker) {
    outHeaders.set("Cache-Control", "no-store");
    outHeaders.delete("ETag");
    outHeaders.delete("Last-Modified");
  }
  for (const name of ["Content-Length", "Content-Encoding"]) {
    outHeaders.delete(name);
  }
  return new Response(html.replace(THEME_MARKER, () => script), {
    status: response.status,
    headers: outHeaders,
  });
};
