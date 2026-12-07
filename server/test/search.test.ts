import { test } from "vitest";
import assert from "node:assert/strict";
import { createDatabase } from "../src/storage/factory.ts";
import { buildSearchSnippet, escapeLikePattern } from "../src/storage/db/search-snippet.ts";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1.ts";
import { app } from "../src/index.ts";

/* 全文搜索：title / excerpt / content / category / tags，排序、摘要、可见性与 LIKE 转义 */

function createSeededMock() {
  const sqlite = createBaselineSqlite();
  sqlite.exec(`
    INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, category) VALUES
      (1, 'edge-runtime', '黎明之前',
        '# 边缘运行时\n\n在传统架构里每一次用户请求都要跋涉千里才能获得响应，而边缘计算把这一切倒转过来，让计算靠近用户，而不是让用户靠近计算，这是一种彻底的范式转移。\n\n\`\`\`ts\nctx.waitUntil(incrementView(slug));\n\`\`\`\n\n这仅仅是架构选择，wait_until 由调用方决定。',
        '摘要一', 1, 1, '2026-04-01 10:00:00', '边缘计算'),
      (2, 'design-system', '设计系统哲学', '正文与查询词无关。', '摘要里提到 waitUntil 的用法', 1, 1, '2026-05-01 10:00:00', ''),
      (3, 'draft-secret', 'waitUntil 草稿', 'waitUntil 草稿正文', '', 0, 1, '2026-06-01 10:00:00', ''),
      (4, 'locked', 'waitUntil 加密', 'waitUntil 受保护正文', '', 1, 1, '2026-06-02 10:00:00', ''),
      (5, 'percent', '100% 可靠', '不含量词的正文', '', 1, 1, '2026-03-01 10:00:00', ''),
      (6, 'unlisted', 'waitUntil 隐藏', 'waitUntil 未列出正文', '', 1, 0, '2026-06-03 10:00:00', ''),
      (7, 'titled', 'waitUntil 实战', '正文', '', 1, 1, '2026-01-01 10:00:00', '');
    INSERT INTO tags (id, name) VALUES (1, 'cloudflare');
    INSERT INTO post_tags (post_id, tag_id) VALUES (2, 1);
    INSERT INTO content_locks (kind, name, password_hash, created_at, updated_at)
      VALUES ('post', 'locked', 'hash', '2026-01-01', '2026-01-01');
  `);
  return createTrackingMockD1(sqlite);
}

test("searchPosts matches title, excerpt, content, category and tags; excludes drafts, unlisted and locked posts", async () => {
  const mock = createSeededMock();
  const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

  const results = await db.searchPosts("waitUntil");

  // 标题命中优先（即使更旧）> 摘要命中 > 仅正文命中（按时间倒序）
  assert.deepEqual(
    results.map((r) => r.slug),
    ["titled", "design-system", "edge-runtime"],
  );

  const [titled, excerptHit, contentHit] = results;
  assert.equal(titled.snippet, undefined, "title-only hit has no content snippet");
  assert.equal(excerptHit.snippet, undefined, "excerpt-only hit has no content snippet");
  assert.ok(contentHit.snippet, "content hit carries a snippet");
  assert.match(contentHit.snippet!, /waitUntil/);
  assert.doesNotMatch(contentHit.snippet!, /\n/, "snippet is a single line");
  assert.ok(contentHit.snippet!.startsWith("…"), "snippet starts with an ellipsis when the window is cut");

  assert.deepEqual(results.map((r) => r.id), [7, 2, 1], "locked / draft / unlisted posts never leak into search");
  assert.ok(!("content" in results[0]), "search results never carry full content");
});

test("searchPosts matches category and tag names", async () => {
  const mock = createSeededMock();
  const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

  const byCategory = await db.searchPosts("边缘计算");
  assert.deepEqual(byCategory.map((r) => r.slug), ["edge-runtime"]);
  assert.deepEqual(byCategory[0].tags, []);

  const byTag = await db.searchPosts("cloudflare");
  assert.deepEqual(byTag.map((r) => r.slug), ["design-system"]);
  assert.deepEqual(byTag[0].tags, ["cloudflare"]);
});

test("searchPosts treats LIKE wildcards in the query literally", async () => {
  const mock = createSeededMock();
  const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

  assert.deepEqual((await db.searchPosts("100%")).map((r) => r.slug), ["percent"]);
  assert.deepEqual((await db.searchPosts("%")).map((r) => r.slug), ["percent"], "a bare % must not match everything");
  assert.deepEqual(await db.searchPosts("   "), []);
});

test("searchPosts keeps code identifiers intact in snippets", async () => {
  const mock = createSeededMock();
  const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

  const [hit] = await db.searchPosts("wait_until");
  assert.equal(hit.slug, "edge-runtime");
  assert.match(hit.snippet!, /wait_until/, "snake_case identifier is not mangled by emphasis stripping");
});

test("/api/search returns snippets for content hits", async () => {
  const mock = createSeededMock();
  const executionCtx = { waitUntil: (p: Promise<unknown>) => p.catch(() => {}), passThroughOnException: () => {} };
  const res = await app.request(
    "/api/search?q=waitUntil&limit=10",
    undefined,
    { DB: mock.d1, BUCKET: {}, AUTO_SCHEMA_MIGRATION: "false" } as never,
    executionCtx as never,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { slug: string; snippet?: string }[];
  assert.deepEqual(body.map((r) => r.slug), ["titled", "design-system", "edge-runtime"]);
  assert.ok(body[2].snippet, "route passes the content snippet through");
});

test("buildSearchSnippet and escapeLikePattern helpers", () => {
  assert.equal(escapeLikePattern("100%_a\\b"), "100\\%\\_a\\\\b");

  const md = "# 标题\n\n正文 **加粗** 与 `waitUntil` 以及 [链接](https://x.y) ![图](a.png)\n\n```ts\nctx.waitUntil(x)\n```\n";
  const snippet = buildSearchSnippet("waituntil", md);
  assert.match(snippet, /waitUntil/);
  assert.doesNotMatch(snippet, /```|\*\*|\]\(/, "markdown structure markers are stripped");
  assert.equal(buildSearchSnippet("不存在", md), "");
  assert.equal(buildSearchSnippet("  ", md), "");
  assert.equal(buildSearchSnippet("x", ""), "");

  const short = buildSearchSnippet("中", "首中尾");
  assert.equal(short, "首中尾", "no ellipses when the window covers the whole content");

  // 窗口切在成对标记中间时，残留的单个 `**` / 反引号也要清掉
  assert.equal(buildSearchSnippet("目标", `${"A".repeat(80)}**加粗目标**`, 2), "…加粗目标");
  assert.equal(buildSearchSnippet("目标", `${"A".repeat(80)}\`目标\``, 1), "…目标");
});
