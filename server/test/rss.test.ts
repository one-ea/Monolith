import { parseXML } from "@aws-sdk/xml-builder";
import { afterEach, expect, test, vi } from "vitest";
import { renderRssFeed, RSS_CONTENT_TYPE } from "@monolith/seo-core";
import { onRequest } from "../../client/functions/rss.xml";
import { app } from "../src/index";
import { createTrackingMockD1 } from "./helpers/mock-d1";

const PUBLIC_ORIGIN = "https://blog.example.com";
const WORKER_ORIGIN = "https://api.example.com";
const PUBLISHED_AT = "2026-01-01 10:00:00";

function pagesRequest(env: Parameters<typeof onRequest>[0]["env"], init?: RequestInit) {
  const request = new Request(`${PUBLIC_ORIGIN}/rss.xml`, init);
  return onRequest({ request, env } as Parameters<typeof onRequest>[0]);
}

afterEach(() => vi.unstubAllGlobals());

test("Pages renders nested RSS content with one bulk backend request and no view writes", async () => {
  const { d1, queries, sqlite } = createTrackingMockD1();
  try {
    const body = [
      "## Section",
      "",
      'Full **article** with <div class="raw-html">inline text</div> and $10.',
      "",
      "![Image](/cdn/uploads/a.png) [Archive](/archive?q=a&sort=b)",
      "[Sibling](other-post) [Section](#section) [Update](?mode=print)",
      "[CDN](//cdn.example.net/item) [External](https://external.example.net/path) [Mail](mailto:author@example.com)",
    ].join("\n");
    sqlite.prepare(`INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at)
      VALUES (1, ?, ?, ?, ?, 1, 1, ?), (2, 'empty', 'Empty article', '', 'Empty summary', 1, 1, ?)`)
      .run("第一篇 & notes", "First & <more>", body, "Summary & details", PUBLISHED_AT, "2025-12-31 10:00:00");
    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, published, listed, publish_at, category, series_slug) VALUES
        (3, 'locked-post', 'Locked post', 'PRIVATE BODY', 1, 1, NULL, '', NULL),
        (4, 'locked-tag', 'Locked tag', 'PRIVATE BODY', 1, 1, NULL, '', NULL),
        (5, 'locked-category', 'Locked category', 'PRIVATE BODY', 1, 1, NULL, 'private', NULL),
        (6, 'locked-series', 'Locked series', 'PRIVATE BODY', 1, 1, NULL, '', 'private'),
        (7, 'draft', 'Draft', 'PRIVATE BODY', 0, 1, NULL, '', NULL),
        (8, 'unlisted', 'Unlisted', 'PRIVATE BODY', 1, 0, NULL, '', NULL),
        (9, 'scheduled', 'Scheduled', 'PRIVATE BODY', 1, 1, '2099-01-01 00:00:00', '', NULL);
      INSERT INTO tags (id, name) VALUES (1, 'private');
      INSERT INTO post_tags (post_id, tag_id) VALUES (4, 1);
      INSERT INTO content_locks (kind, name, password_hash, created_at, updated_at) VALUES
        ('post', 'locked-post', 'test-hash', '', ''), ('tag', 'private', 'test-hash', '', ''),
        ('category', 'private', 'test-hash', '', ''), ('series', 'private', 'test-hash', '', '');
    `);

    const env = { DB: d1, BUCKET: {}, AUTO_SCHEMA_MIGRATION: "false" } as never;
    const fetchWorker = vi.fn((input: string, init: RequestInit) => app.request(input, init, env));
    vi.stubGlobal("fetch", fetchWorker);
    const summary = await app.request(`${WORKER_ORIGIN}/rss.xml`, undefined, env);
    expect(summary.status).toBe(200);
    expect(parseXML(await summary.text()).rss.channel.link).toBe(WORKER_ORIGIN);
    expect(queries.at(-1)).not.toMatch(/"content"/);
    queries.length = 0;

    const response = await pagesRequest({ API_BASE: WORKER_ORIGIN }, {
      headers: { Cookie: "monolith_unlock=test", Authorization: "Bearer test" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(RSS_CONTENT_TYPE);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(fetchWorker).toHaveBeenCalledExactlyOnceWith(`${WORKER_ORIGIN}/rss.xml?format=feed-data`, {
      method: "GET",
      headers: { Accept: "application/json, application/rss+xml, application/xml, text/xml" },
    });
    expect(queries).toHaveLength(2);
    expect(queries.filter((sql) => /from "posts"/i.test(sql))).toHaveLength(1);
    expect(queries.every((sql) => /^select/i.test(sql))).toBe(true);

    const xml = await response.text();
    const { rss } = parseXML(xml);
    expect(rss["xmlns:content"]).toBe("http://purl.org/rss/1.0/modules/content/");
    expect(rss.channel.link).toBe(PUBLIC_ORIGIN);
    expect(rss.channel["atom:link"].href).toBe(`${PUBLIC_ORIGIN}/rss.xml`);
    expect(rss.channel).not.toHaveProperty("content:encoded");
    expect(rss.channel.item).toHaveLength(2);
    const [item, empty] = rss.channel.item;
    const postUrl = `${PUBLIC_ORIGIN}/posts/${encodeURIComponent("第一篇 & notes")}`;
    expect(item).toMatchObject({
      title: "First & <more>",
      description: "Summary & details",
      link: postUrl,
      guid: { "#text": postUrl, isPermaLink: "true" },
      pubDate: "Thu, 01 Jan 2026 10:00:00 GMT",
    });
    const html = item["content:encoded"];
    expect(html).toContain("Full <strong>article</strong> with inline text and $10.");
    expect(html).not.toContain("raw-html");
    expect(html).toContain(`src="${PUBLIC_ORIGIN}/cdn/uploads/a.png"`);
    expect(html).toContain(`href="${PUBLIC_ORIGIN}/archive?q=a&amp;sort=b"`);
    expect(html).toContain(`href="${PUBLIC_ORIGIN}/posts/other-post"`);
    expect(html).toContain(`href="${postUrl}#section"`);
    expect(html).toContain(`href="${postUrl}?mode=print"`);
    expect(html).toContain('href="https://cdn.example.net/item"');
    expect(html).toContain('href="https://external.example.net/path"');
    expect(html).toContain('href="mailto:author@example.com"');
    expect(empty).not.toHaveProperty("content:encoded");
    expect(xml).not.toContain("PRIVATE BODY");
  } finally {
    sqlite.close();
  }
});

test("RSS XML preserves CDATA content and escapes metadata", () => {
  const html = "<p>a ]]> b & c</p>";
  const xml = renderRssFeed({
    siteOrigin: PUBLIC_ORIGIN,
    siteTitle: "A & B",
    siteDescription: "<tip>",
    buildDate: PUBLISHED_AT,
    items: [{ slug: "example", title: "Example", excerpt: "\u0000", pubDate: PUBLISHED_AT, markdown: "text" }],
  }, () => html);
  const { channel } = parseXML(xml).rss;
  expect(channel.title).toBe("A & B");
  expect(channel.description).toBe("<tip>");
  expect(channel.item.description).toBe("\uFFFD");
  expect(channel.item["content:encoded"]).toBe(html);
});

test.each(["old Worker", "invalid feed data", "bulk query failure", "transport failure"])(
  "serves summary XML on %s",
  async (scenario) => {
    const xml = "<rss><channel><title>Summary</title></channel></rss>";
    const summary = () => new Response(xml, { headers: { "Content-Type": RSS_CONTENT_TYPE } });
    const fetchWorker = vi.fn(async (input: string) => {
      if (!new URL(input).searchParams.has("format") || scenario === "old Worker") return summary();
      if (scenario === "bulk query failure") return new Response("unavailable", { status: 500 });
      if (scenario === "transport failure") throw new Error("network unavailable");
      return Response.json({});
    });
    const response = await pagesRequest({ API: { fetch: fetchWorker } as never });
    expect(await response.text()).toBe(xml);
    expect(fetchWorker).toHaveBeenCalledTimes(scenario === "old Worker" ? 1 : 2);
  },
);

test("HEAD uses the summary path without reading a response body, and POST is rejected", async () => {
  const fetchWorker = vi.fn(async () => new Response("summary", {
    headers: { "Content-Type": RSS_CONTENT_TYPE, "Content-Length": "7" },
  }));
  const env = { API: { fetch: fetchWorker } as never };
  const head = await pagesRequest(env, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(head.headers.get("Content-Type")).toBe(RSS_CONTENT_TYPE);
  expect(head.headers.has("Content-Length")).toBe(false);
  expect(await head.text()).toBe("");
  expect(fetchWorker).toHaveBeenCalledExactlyOnceWith(`${PUBLIC_ORIGIN}/rss.xml`, {
    method: "HEAD",
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
  });

  const post = await pagesRequest(env, { method: "POST" });
  expect(post.status).toBe(405);
  expect(post.headers.get("Allow")).toBe("GET, HEAD");
  expect(fetchWorker).toHaveBeenCalledTimes(1);
});

test("Pages preserves configured origins and honors RSS being disabled", async () => {
  const { d1, sqlite } = createTrackingMockD1();
  try {
    sqlite.exec("INSERT INTO settings (key, value) VALUES ('site_origin', ' https://custom.example.com/ ')");
    const env = { DB: d1, BUCKET: {}, AUTO_SCHEMA_MIGRATION: "false", SITE_ORIGIN: WORKER_ORIGIN } as never;
    const fetchWorker = vi.fn((input: string, init: RequestInit) => app.request(input, init, env));
    const pagesEnv = { API: { fetch: fetchWorker } as never };
    const response = await pagesRequest(pagesEnv);
    expect(parseXML(await response.text()).rss.channel.link).toBe("https://custom.example.com");

    sqlite.exec("UPDATE settings SET value = 'invalid URL' WHERE key = 'site_origin'");
    const envFallback = await pagesRequest(pagesEnv);
    expect(parseXML(await envFallback.text()).rss.channel.link).toBe(WORKER_ORIGIN);

    sqlite.exec("INSERT INTO settings (key, value) VALUES ('rss_enabled', 'false')");
    fetchWorker.mockClear();
    const disabled = await pagesRequest(pagesEnv);
    expect(disabled.status).toBe(404);
    expect(await disabled.text()).toBe("RSS 未开启");
    expect(fetchWorker).toHaveBeenCalledTimes(1);
  } finally {
    sqlite.close();
  }
});
