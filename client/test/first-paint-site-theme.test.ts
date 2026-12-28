import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { withSiteTheme } from "../functions/_site-theme";

it("supplies the saved site theme to the bootstrap script before React starts", async () => {
  const remoteSettings = vi.fn(async () => Response.json({ site_theme_mode: "dark", site_theme_design: "pixel" }));
  const next = vi.fn(async (_request?: Request) => new Response(html, {
    headers: { "Content-Type": "text/html", ETag: '"shell"' },
  }));
  const request = new Request("https://example.test/posts/a", {
    headers: { "Sec-Fetch-Dest": "document", "If-None-Match": '"shell"' },
  });
  const response = await withSiteTheme({ request, next, env: { API: { fetch: remoteSettings } } } as unknown as Parameters<typeof withSiteTheme>[0]);
  const setAttribute = vi.fn();
  const scope = {
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      cookie: "",
      documentElement: { setAttribute, removeAttribute() {}, classList: { remove() {} } },
      querySelector: () => null,
    },
    localStorage: { removeItem() {} },
  };
  for (const script of (await response.text()).matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
    runInNewContext(script[1], scope);
  }
  expect(next.mock.calls[0][0]?.headers.has("If-None-Match")).toBe(false);
  expect(response.headers.has("ETag")).toBe(false);
  expect(setAttribute).toHaveBeenCalledWith("data-mode", "dark");
  expect(setAttribute).toHaveBeenCalledWith("data-theme", "pixel");
});

it("supports voxel theme in Pages Functions bootstrap", async () => {
  const response = await withSiteTheme({
    request: new Request("https://voxel.example.test/", { headers: { "Sec-Fetch-Dest": "document" } }),
    next: async () => new Response(html, { headers: { "Content-Type": "text/html" } }),
    env: { API: { fetch: async () => Response.json({ site_theme_mode: "light", site_theme_design: "voxel" }) } },
  } as unknown as Parameters<typeof withSiteTheme>[0]);
  const attrs: Record<string, string> = {};
  const scope = {
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      cookie: "",
      documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute() {}, classList: { remove() {} } },
      querySelector: () => null,
    },
    localStorage: { removeItem() {} },
  };
  for (const script of (await response.text()).matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
    runInNewContext(script[1], scope);
  }
  expect(attrs).toMatchObject({ "data-mode": "light", "data-theme": "voxel" });
});

it("serves the static bootstrap when settings are unavailable", async () => {
  const request = new Request("https://unavailable.example.test/", { headers: { Accept: "text/html" } });
  const response = await withSiteTheme({
    request,
    next: async () => new Response(html, { headers: { "Content-Type": "text/html" } }),
    env: { API: { fetch: async () => new Response(null, { status: 503 }) } },
  } as unknown as Parameters<typeof withSiteTheme>[0]);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(html.replace("<!-- site-theme-bootstrap -->", ""));
});
