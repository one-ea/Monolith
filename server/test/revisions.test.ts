import { afterAll, test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/index.ts";
import { TursoAdapter } from "../src/storage/db/turso.ts";
import { hashPassword } from "../src/security/password.ts";
import { removeTempDir, flushPendingTempDirs } from "./test-utils.ts";

/* 修订历史公开接口：列表不含旧正文、正文只随选定版本返回、访问控制与文章页一致 */

afterAll(async () => {
  TursoAdapter.closeAllForTests();
  await flushPendingTempDirs();
});

async function createHarness() {
  const directory = await mkdtemp(join(tmpdir(), "monolith-revisions-"));
  const databaseUrl = `file:${join(directory, "test.db")}`;
  const adapter = new TursoAdapter(databaseUrl);
  await adapter.ensureCoreTables();
  const env = { DB_PROVIDER: "turso", TURSO_URL: databaseUrl, JWT_SECRET: "test-revisions-secret", SITE_ORIGIN: "https://test.monolith.local", BUCKET: {} };
  const executionCtx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const request = (path: string, init?: RequestInit) => app.request(path, init, env as never, executionCtx as never);
  const dispose = async () => {
    adapter.close();
    await removeTempDir(directory);
  };
  return { adapter, request, dispose };
}

test("revision list omits old bodies and reports deltas against the previous snapshot", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({
      slug: "revised", title: "初稿标题", content: "第一段。", published: true, listed: true, tags: [], category: "",
    } as never);
    // 三份快照：每次保存先落快照，再把正文改成下一版
    await h.adapter.createPostVersion("revised");
    await h.adapter.updatePost("revised", { title: "修订标题", content: "第一段。\n\n新增的第二段。" });
    await h.adapter.createPostVersion("revised");
    await h.adapter.updatePost("revised", { content: "第一段。\n\n新增的第二段。\n\n发布后又补的一段。" });

    const res = await h.request("/api/posts/revised/revisions");
    assert.equal(res.status, 200);
    const body = await res.json() as { current: { chars: number }; currentDelta: number; versions: { id: number; title: string; chars: number; delta: number | null }[] };

    // 快照按时间倒序：最新的一份在前
    assert.equal(body.versions.length, 2);
    assert.equal(body.versions[0].title, "修订标题");
    assert.equal(body.versions[1].title, "初稿标题");
    // 列表里没有任何正文字段
    assert.equal(JSON.stringify(body).includes("新增的第二段"), false);
    // 最新快照相对更早那份是扩写；最早那份没有比较对象
    assert.ok(body.versions[0].delta! > 0);
    assert.equal(body.versions[1].delta, null);
    // 当前正文相对最新快照又多了一段
    assert.ok(body.currentDelta! > 0);
  } finally {
    await h.dispose();
  }
});

test("revision detail returns a paragraph diff against the current body", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({
      slug: "diff", title: "T", content: "开头\n\n旧内容\n\n结尾", published: true, listed: true, tags: [], category: "",
    } as never);
    await h.adapter.createPostVersion("diff");
    await h.adapter.updatePost("diff", { content: "开头\n\n新内容\n\n结尾" });

    const list = await (await h.request("/api/posts/diff/revisions")).json() as { versions: { id: number }[] };
    const res = await h.request(`/api/posts/diff/revisions/${list.versions[0].id}`);
    assert.equal(res.status, 200);
    const detail = await res.json() as { title: string; diff: { added: number; removed: number; unchanged: number; changes: { kind: string; text: string }[] } };
    assert.equal(detail.title, "T");
    // 旧快照 -> 当前正文：旧的被替换为新的
    assert.deepEqual(detail.diff.changes.map((c) => [c.kind, c.text]), [
      ["unchanged", "开头"], ["removed", "旧内容"], ["added", "新内容"], ["unchanged", "结尾"],
    ]);
  } finally {
    await h.dispose();
  }
});

test("revision endpoints hide drafts and locked posts", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({ slug: "draft", title: "D", content: "草稿正文", published: false, listed: true, tags: [], category: "" } as never);
    await h.adapter.createPostVersion("draft");
    await h.adapter.createPost({
      slug: "locked", title: "L", content: "受保护正文", published: true, listed: true, tags: [], category: "",
      passwordHash: await hashPassword("pw", 10_000),
    } as never);
    await h.adapter.createPostVersion("locked");

    assert.equal((await h.request("/api/posts/draft/revisions")).status, 404);
    assert.equal((await h.request("/api/posts/missing/revisions")).status, 404);

    const lockedList = await h.request("/api/posts/locked/revisions");
    assert.equal(lockedList.status, 401);
    // 401 响应不得缓存，否则解锁后仍拿到拒绝结果
    assert.match(lockedList.headers.get("cache-control") ?? "", /no-store/);
    const lockedSnapshot = (await h.adapter.getPostVersions("locked"))[0];
    assert.equal((await h.request(`/api/posts/locked/revisions/${lockedSnapshot.id}`)).status, 401);
  } finally {
    await h.dispose();
  }
});

test("revision detail rejects foreign, unknown and malformed snapshot ids", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({ slug: "mine", title: "A", content: "A 正文", published: true, listed: true, tags: [], category: "" } as never);
    await h.adapter.createPost({ slug: "other", title: "B", content: "B 正文", published: true, listed: true, tags: [], category: "" } as never);
    await h.adapter.createPostVersion("other");
    const foreign = (await h.adapter.getPostVersions("other"))[0];

    assert.equal((await h.request(`/api/posts/mine/revisions/${foreign.id}`)).status, 404);
    assert.equal((await h.request("/api/posts/mine/revisions/99999")).status, 404);
    assert.equal((await h.request("/api/posts/mine/revisions/abc")).status, 400);
    assert.equal((await h.request("/api/posts/mine/revisions/0")).status, 400);
  } finally {
    await h.dispose();
  }
});
