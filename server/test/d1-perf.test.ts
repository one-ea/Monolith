import { test } from "vitest";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createDatabase } from "../src/storage/factory.ts";
import { R2Adapter } from "../src/storage/object/r2.ts";
import { app } from "../src/index.ts";

function createBaselineSqlite(): DatabaseSync {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE posts (
      id INTEGER PRIMARY KEY, slug TEXT, title TEXT, content TEXT, excerpt TEXT, cover_color TEXT,
      published INTEGER, listed INTEGER, created_at TEXT, updated_at TEXT, view_count INTEGER DEFAULT 0,
      pinned INTEGER DEFAULT 0, publish_at TEXT, series_slug TEXT, series_order INTEGER DEFAULT 0,
      category TEXT DEFAULT '', cover_image TEXT DEFAULT '', card_width INTEGER DEFAULT 100, card_height INTEGER DEFAULT 220
    );
    CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT UNIQUE);
    CREATE TABLE post_tags (post_id INTEGER, tag_id INTEGER, PRIMARY KEY (post_id, tag_id));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE pages (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, content TEXT, sort_order INTEGER, published INTEGER, show_in_nav INTEGER, created_at TEXT, updated_at TEXT);
    CREATE TABLE comments (id INTEGER PRIMARY KEY, post_id INTEGER, author_name TEXT, author_email TEXT, content TEXT, approved INTEGER, parent_id INTEGER, is_admin INTEGER, created_at TEXT);
    CREATE TABLE guestbook_messages (id INTEGER PRIMARY KEY, author_name TEXT, author_email TEXT, content TEXT, approved INTEGER, created_at TEXT);
    CREATE TABLE friend_links (id INTEGER PRIMARY KEY, name TEXT, url TEXT, description TEXT, avatar_url TEXT, owner_name TEXT, owner_email TEXT, status TEXT, source TEXT, sort_order INTEGER, created_at TEXT, updated_at TEXT, reviewed_at TEXT);
    CREATE TABLE post_versions (id INTEGER PRIMARY KEY, post_id INTEGER, title TEXT, content TEXT, excerpt TEXT, created_at TEXT);
    CREATE TABLE reactions (id INTEGER PRIMARY KEY, post_slug TEXT, type TEXT, ip_hash TEXT, created_at TEXT);
    CREATE TABLE visits (id INTEGER PRIMARY KEY, path TEXT, country TEXT, referer_domain TEXT, device_type TEXT, created_at TEXT);
    CREATE TABLE content_locks (kind TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (kind, name));
    CREATE TABLE unlock_attempts (key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (key, window_start));
    CREATE TABLE daily_views (date TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0);
  `);
  return sqlite;
}

function createTrackingMockD1(sqlite: DatabaseSync = createBaselineSqlite()) {
  const queries: string[] = [];

  const d1 = {
    prepare(query: string) {
      return {
        _query: query,
        _params: [] as unknown[],
        bind(...params: unknown[]) {
          this._params = params;
          return this;
        },
        async run() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const results = stmt.all(...(this._params as never[]));
          return { results, success: true, meta: { changes: 0 } };
        },
        async all() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const results = stmt.all(...(this._params as never[]));
          return { results, success: true, meta: { changes: 0 } };
        },
        async raw() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const rows = stmt.all(...(this._params as never[])) as Record<string, unknown>[];
          return rows.map((row) => Object.values(row));
        },
      };
    },
  };

  return { d1, queries, sqlite };
}

test("createDatabase caches D1 schema baseline per binding and single-flights concurrent checks", async () => {
  const mock = createTrackingMockD1();

  const [db1, db2, db3, db4] = await Promise.all([
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
    createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" }),
  ]);

  assert.notEqual(db1, db2);
  assert.notEqual(db2, db3);
  assert.notEqual(db3, db4);
  assert.equal(mock.queries.length, 22, "11 tables x 2 queries should single-flight to 22 queries");

  const db5 = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
  assert.ok(db5);
  assert.equal(mock.queries.length, 22, "subsequent createDatabase calls reuse cached baseline");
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
