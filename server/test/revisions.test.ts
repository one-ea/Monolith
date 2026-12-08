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
    // parseInt 会把 `1abc`、`1.5` 当成 1；必须校验整个参数
    assert.equal((await h.request("/api/posts/mine/revisions/abc")).status, 400);
    assert.equal((await h.request("/api/posts/mine/revisions/0")).status, 400);
    await h.adapter.createPostVersion("mine");
    const mine = (await h.adapter.getPostVersions("mine"))[0];
    assert.equal((await h.request(`/api/posts/mine/revisions/${mine.id}`)).status, 200);
    assert.equal((await h.request(`/api/posts/mine/revisions/${mine.id}abc`)).status, 400);
    assert.equal((await h.request(`/api/posts/mine/revisions/${mine.id}.5`)).status, 400);
    assert.equal((await h.request("/api/posts/mine/revisions/9007199254740993")).status, 400);
  } finally {
    await h.dispose();
  }
});

test("snapshots saved within the same second are ordered newest first by id", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({ slug: "burst", title: "T", content: "v0", published: true, listed: true, tags: [], category: "" } as never);
    // 连续存三份快照，时间戳（秒级）相同
    for (const body of ["v1", "v2", "v3"]) {
      await h.adapter.updatePost("burst", { content: body });
      await h.adapter.createPostVersion("burst");
    }
    const all = await h.adapter.getPostVersions("burst");
    assert.equal(all.length, 3);

    const body = await (await h.request("/api/posts/burst/revisions")).json() as {
      currentMatchesLatest: boolean;
      versions: { id: number; delta: number | null }[];
    };
    const ids = body.versions.map((v) => v.id);
    // v1 -> v2 -> v3 各改了一个词：净字数都为 0，只有真正最早的那份没有上一版
    assert.deepEqual(ids, [...all.map((v) => v.id)].sort((a, b) => b - a));
    assert.equal(body.versions[0].delta, 0);
    assert.equal(body.versions[1].delta, 0);
    assert.equal(body.versions[2].delta, null);
    assert.equal(body.currentMatchesLatest, true);
  } finally {
    await h.dispose();
  }
});

test("a post with more snapshots than the display limit still reports the previous version", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({ slug: "many", title: "T", content: "body", published: true, listed: true, tags: [], category: "" } as never);
    for (let i = 0; i < 52; i += 1) await h.adapter.createPostVersion("many");
    const all = (await h.adapter.getPostVersions("many")).sort((a, b) => a.id - b.id);

    const body = await (await h.request("/api/posts/many/revisions")).json() as {
      versions: { id: number; delta: number | null }[];
    };
    assert.equal(body.versions.length, 50);
    // 展示窗口里的最后一份（第 50 新）仍有上一版（第 51 新），不应被标成初版
    assert.equal(body.versions[49].id, all[2].id);
    assert.equal(body.versions[49].delta, 0);
    // 窗口之外的第 51、52 份不提供正文
    assert.equal((await h.request(`/api/posts/many/revisions/${all[1].id}`)).status, 404);
  } finally {
    await h.dispose();
  }
});

test("currentMatchesLatest reflects content equality, not the net character delta", async () => {
  const h = await createHarness();
  try {
    await h.adapter.createPost({ slug: "rewrite", title: "T", content: "内容甲", published: true, listed: true, tags: [], category: "" } as never);
    await h.adapter.createPostVersion("rewrite");
    // 等长改写：净字数为 0，但正文并不一致
    await h.adapter.updatePost("rewrite", { content: "内容乙" });
    const body = await (await h.request("/api/posts/rewrite/revisions")).json() as { currentDelta: number; currentMatchesLatest: boolean };
    assert.equal(body.currentDelta, 0);
    assert.equal(body.currentMatchesLatest, false);

    await h.adapter.updatePost("rewrite", { content: "内容甲" });
    const same = await (await h.request("/api/posts/rewrite/revisions")).json() as { currentDelta: number; currentMatchesLatest: boolean };
    assert.equal(same.currentDelta, 0);
    assert.equal(same.currentMatchesLatest, true);
  } finally {
    await h.dispose();
  }
});
