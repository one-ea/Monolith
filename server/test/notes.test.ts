import { describe, expect, it } from "vitest";
import assert from "node:assert/strict";
import { app } from "../src/index";
import { parseCreateNoteInput } from "../src/note-input";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

describe("note input validation", () => {
  it("accepts valid content, https/cdn media, tags and linkUrl", () => {
    const res = parseCreateNoteInput({
      content: "  一条新的碎碎念  ",
      mediaUrls: ["/cdn/uploads/a.png", "https://img.example.com/b.webp", "/cdn/uploads/a.png"],
      linkUrl: "https://example.com/article",
      linkTitle: "参考文章",
      tags: ["Edge", "Edge", "Monolith"],
      pinned: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toEqual({
      content: "一条新的碎碎念",
      mediaUrls: ["/cdn/uploads/a.png", "https://img.example.com/b.webp"],
      linkUrl: "https://example.com/article",
      linkTitle: "参考文章",
      tags: ["Edge", "Monolith"],
      pinned: true,
      published: true,
    });
  });

  it("rejects empty content, oversized text, and javascript: URLs", () => {
    expect(parseCreateNoteInput({ content: "   " }).ok).toBe(false);
    expect(parseCreateNoteInput({ content: "a".repeat(1001) }).ok).toBe(false);
    expect(parseCreateNoteInput({ content: "ok", linkUrl: "javascript:alert(1)" }).ok).toBe(false);
    expect(parseCreateNoteInput({ content: "ok", mediaUrls: ["data:text/html,<script>"] }).ok).toBe(false);
  });
});

describe("notes routes & MCP_API_TOKEN publishing", () => {
  it("supports creating, pinning, listing, updating, and deleting notes while hiding drafts", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const env = {
      DB: mock.d1,
      BUCKET: {},
      AUTO_SCHEMA_MIGRATION: "false",
      ADMIN_PASSWORD: "test-password",
      JWT_SECRET: "test-jwt-secret",
      MCP_API_TOKEN: "mcp-secret-token-xyz",
    } as never;

    // 未鉴权请求管理接口应返回 401
    const unauth = await app.request("/api/admin/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "unauthorized" }),
    }, env);
    assert.equal(unauth.status, 401);

    const authHeaders = {
      Authorization: "Bearer mcp-secret-token-xyz",
      "Content-Type": "application/json",
    };

    // 发布一条普通动态
    const create1 = await app.request("/api/admin/notes", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ content: "第一条公开动态", tags: ["随笔"] }),
    }, env);
    assert.equal(create1.status, 201);
    const note1 = (await create1.json()) as { id: number };

    // 发布一条草稿
    const createDraft = await app.request("/api/admin/notes", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ content: "仅后台可见草稿", published: false }),
    }, env);
    assert.equal(createDraft.status, 201);

    // 发布一条置顶动态
    const createPinned = await app.request("/api/admin/notes", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ content: "置顶近况", pinned: true, tags: ["now"] }),
    }, env);
    assert.equal(createPinned.status, 201);

    // 公开接口仅返回已发布条目且置顶排在最前
    const pubRes = await app.request("/api/notes", {}, env);
    assert.equal(pubRes.status, 200);
    const pubData = (await pubRes.json()) as { items: Array<{ content: string; pinned: boolean }> };
    assert.equal(pubData.items.length, 2);
    assert.equal(pubData.items[0].content, "置顶近况");
    assert.equal(pubData.items[0].pinned, true);
    assert.equal(pubData.items[1].content, "第一条公开动态");

    // 更新与删除
    const updRes = await app.request(`/api/admin/notes/${note1.id}`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ content: "更新后的动态" }),
    }, env);
    assert.equal(updRes.status, 200);
    const updated = (await updRes.json()) as { content: string };
    assert.equal(updated.content, "更新后的动态");

    const delRes = await app.request(`/api/admin/notes/${note1.id}`, {
      method: "DELETE",
      headers: authHeaders,
    }, env);
    assert.equal(delRes.status, 200);

    const pubAfter = (await (await app.request("/api/notes", {}, env)).json()) as { items: Array<{ content: string }> };
    assert.equal(pubAfter.items.length, 1);

    // 独立碎碎念 RSS 源仅含已发布动态，并包含正确自引用链接
    const rssRes = await app.request("/notes/rss.xml", {}, env);
    assert.equal(rssRes.status, 200);
    assert.match(rssRes.headers.get("Content-Type") || "", /application\/xml/);
    const rssXml = await rssRes.text();
    expect(rssXml).toContain("置顶近况");
    expect(rssXml).toContain("/notes/rss.xml");
    expect(rssXml).not.toContain("仅后台可见草稿");

    // sitemap.xml 收录 /notes、/circle、/colophon；未开启订阅时不含 /newsletter
    const sitemapRes = await app.request("/sitemap.xml", {}, env);
    assert.equal(sitemapRes.status, 200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("/notes</loc>");
    expect(sitemapXml).toContain("/circle</loc>");
    expect(sitemapXml).toContain("/colophon</loc>");
    expect(sitemapXml).not.toContain("/newsletter</loc>");
  });
});
