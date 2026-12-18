import { test } from "vitest";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createDatabase } from "../src/storage/factory.ts";
import { R2Adapter } from "../src/storage/object/r2.ts";
import { app } from "../src/index.ts";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1.ts";

test("createDatabase caches verified D1 schema baseline per binding without sharing cross-request promises", async () => {
  const mock = createTrackingMockD1();

  // 首个请求完成基线校验后写入 WeakSet 缓存
  const db1 = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
  assert.equal(mock.queries.length, 22, "first check should verify 11 tables x 2 queries");

  // 后续并发与串行请求直接命中缓存，零重复查询且返回独立实例
  const [db2, db3, db4] = await Promise.all([
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
  ]);

  assert.notEqual(db1, db2);
  assert.notEqual(db2, db3);
  assert.notEqual(db3, db4);
  assert.equal(mock.queries.length, 22, "subsequent createDatabase calls reuse verified baseline without queries");

  // 冷启动并发请求各自独立完成校验（不跨请求复用未决 Promise，避免 CF Workers 跨请求 Promise 500）
  const coldMock = createTrackingMockD1();
  const [cold1, cold2] = await Promise.all([
    createDatabase({ DB: coldMock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: coldMock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
  ]);
  assert.notEqual(cold1, cold2);
  assert.equal(coldMock.queries.length, 44, "concurrent cold-start calls must verify independently without cross-request promise sharing");

  await createDatabase({ DB: coldMock.d1, AUTO_SCHEMA_MIGRATION: "false" });
  assert.equal(coldMock.queries.length, 44, "warm calls after concurrent cold-start reuse verified baseline");
});

test("failed D1 baseline check evicts from cache so next call retries", async () => {
  const incompleteSqlite = new DatabaseSync(":memory:");
  incompleteSqlite.exec("CREATE TABLE posts (id INTEGER PRIMARY KEY, slug TEXT);");
  const mock = createTrackingMockD1(incompleteSqlite);

  await assert.rejects(
    () => createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    /D1 schema 未就绪/,
  );

  const countAfterFailure = mock.queries.length;
  await assert.rejects(
    () => createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    /D1 schema 未就绪/,
  );
  assert.ok(mock.queries.length > countAfterFailure, "failed check must not remain cached");
});

test("D1Adapter runs zero DDL/PRAGMA ensure queries when AUTO_SCHEMA_MIGRATION=false", async () => {
  const sqlite = createBaselineSqlite();
  sqlite.exec(`
    INSERT INTO posts (id, slug, title, content, excerpt, published, listed)
    VALUES
      (1, 'hello', 'Hello World', 'Full markdown body 1', 'Summary 1', 1, 1),
      (2, 'hello-2', 'Hello Again', 'Full markdown body 2', 'Summary 2', 1, 1);
    INSERT INTO tags (id, name) VALUES (1, 'edge'), (2, 'd1');
    INSERT INTO post_tags (post_id, tag_id) VALUES (1, 1), (2, 2);
  `);
  const mock = createTrackingMockD1(sqlite);

  const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
  mock.queries.length = 0;

  await db.getPublishedPages();
  await db.getViewStats(10);
  await db.incrementViewCount("hello");
  await db.getApprovedComments("hello");
  await db.getApprovedFriendLinks();
  await db.recordVisit({ path: "/posts/hello", country: "US", refererDomain: "", deviceType: "desktop" });
  await db.getAnalytics(7);
  const searchStart = mock.queries.length;
  const searched = await db.searchPosts("Hello", 10);
  const searchQueries = mock.queries.slice(searchStart);
  assert.equal(searched.length, 2);
  // searchPosts 应仅执行 2 次 SQL：1 次查 posts + 1 次通过 post_tags 批量取回全部标签
  assert.equal(searchQueries.length, 2, `Expected 2 queries for searchPosts (1 posts + 1 batch tags), got: ${searchQueries.length}`);

  const recentWithoutContent = await db.getRecentPublishedPosts(10, { includeContent: false });
  const recentWithContent = await db.getRecentPublishedPosts(10);

  const ddlOrPragma = mock.queries.filter((q) =>
    /CREATE TABLE|CREATE INDEX|ALTER TABLE|pragma_table_info/i.test(q),
  );
  assert.deepEqual(ddlOrPragma, [], `Expected zero DDL/PRAGMA queries, got: ${ddlOrPragma.join(" | ")}`);

  assert.equal(recentWithoutContent[0].content, "");
  assert.match(recentWithContent[0].content, /Full markdown body/);
  const noContentSelect = mock.queries.find((q) => /FROM.*posts/i.test(q) && /listed/i.test(q) && !/LIKE/i.test(q));
  assert.ok(noContentSelect);
  assert.equal(/\bcontent\b/i.test(noContentSelect), false, "includeContent:false must omit content column");
});

test("/api/health skips DB init, bots skip view writes, and R2Adapter writes size/etag headers", async () => {
  const sqlite = createBaselineSqlite();
  sqlite.exec("INSERT INTO posts (id, slug, title, content, published, listed, view_count) VALUES (1, 'hello', 'Hello', 'Body', 1, 1, 0);");
  const mock = createTrackingMockD1(sqlite);
  const executionCtx = { waitUntil: (p: Promise<unknown>) => p.catch(() => {}), passThroughOnException: () => {} };

  const healthRes = await app.request("/api/health", undefined, {} as never, executionCtx as never);
  assert.equal(healthRes.status, 200);

  const env = {
    DB: mock.d1,
    BUCKET: {},
    AUTO_SCHEMA_MIGRATION: "false",
  };

  const botRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": "Googlebot/2.1" } },
    env as never,
    executionCtx as never,
  );
  assert.equal(botRes.status, 200);

  const googleOtherRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GoogleOther) Chrome/120.0.0.0 Safari/537.36" } },
    env as never,
    executionCtx as never,
  );
  assert.equal(googleOtherRes.status, 200);

  const prerenderRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": "Mozilla/5.0", "X-Monolith-Prerender": "1" } },
    env as never,
    executionCtx as never,
  );
  assert.equal(prerenderRes.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  const rowAfterBots = sqlite.prepare("SELECT view_count FROM posts WHERE slug = 'hello'").get() as { view_count: number };
  assert.equal(rowAfterBots.view_count, 0);

  const humanRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" } },
    env as never,
    executionCtx as never,
  );
  assert.equal(humanRes.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  const rowAfterHuman = sqlite.prepare("SELECT view_count FROM posts WHERE slug = 'hello'").get() as { view_count: number };
  assert.equal(rowAfterHuman.view_count, 1);

  const inAppUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) MicroMessenger/8.0.50 DingTalk/7.5";
  const inAppHumanRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": inAppUa } },
    env as never,
    executionCtx as never,
  );
  assert.equal(inAppHumanRes.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  const rowAfterInApp = sqlite.prepare("SELECT view_count FROM posts WHERE slug = 'hello'").get() as { view_count: number };
  assert.equal(rowAfterInApp.view_count, 2, "in-app browser readers must still be counted");

  const inAppPrerenderRes = await app.request(
    "/api/posts/hello",
    { headers: { "User-Agent": inAppUa, "X-Monolith-Prerender": "1" } },
    env as never,
    executionCtx as never,
  );
  assert.equal(inAppPrerenderRes.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  const rowAfterInAppPrerender = sqlite.prepare("SELECT view_count FROM posts WHERE slug = 'hello'").get() as { view_count: number };
  assert.equal(rowAfterInAppPrerender.view_count, 2, "prerender requests with in-app UAs must still skip view writes");

  const r2 = new R2Adapter({
    async get() {
      return {
        body: new ReadableStream(),
        size: 1234,
        httpEtag: '"r2-etag-1"',
        httpMetadata: { contentType: "image/webp" },
        writeHttpMetadata(h: Headers) {
          h.set("Content-Type", "image/webp");
        },
      };
    },
  } as unknown as R2Bucket);
  const obj = await r2.get("uploads/demo.webp");
  assert.ok(obj);
  const headers = new Headers();
  obj.writeHeaders(headers);
  assert.equal(headers.get("Content-Length"), "1234");
  assert.equal(headers.get("ETag"), '"r2-etag-1"');
});
