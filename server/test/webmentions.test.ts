import { afterEach, describe, expect, it, vi } from "vitest";
import assert from "node:assert/strict";
import { createDatabase } from "../src/storage/factory";
import {
  receiveWebmention,
  sendWebmentionsForPost,
  WEBMENTION_ENABLED_KEY,
} from "../src/webmentions";
import { app } from "../src/index";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

afterEach(() => {
  vi.restoreAllMocks();
});

function createEnv(mockD1: unknown) {
  return {
    DB: mockD1,
    BUCKET: {},
    AUTO_SCHEMA_MIGRATION: "false",
    JWT_SECRET: "test-jwt-secret-webmention-123456",
    MCP_API_TOKEN: "test-mcp-webmention-token-654321",
    SITE_ORIGIN: "https://blog.example.com",
  };
}

describe("Webmention receive, moderation, SSRF guard, and outbound dispatch", () => {
  it("blocks disabled endpoint, SSRF source, locked targets, missing backlinks, verifies valid form POST, preserves rejected status, and filters public GET", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
    const env = createEnv(mock.d1);

    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, updated_at)
      VALUES
        (1, 'edge-stele', 'Edge Stele', 'Hello', 'Summary', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (2, 'locked-post', 'Locked Post', 'Secret', '', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00');
      INSERT INTO content_locks (kind, name, password_hash, created_at, updated_at)
      VALUES ('post', 'locked-post', 'hash1', '2026-12-20 00:00:00', '2026-12-20 00:00:00');
    `);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://alice.example.com/mention") {
        return new Response(
          `<html><head><title><b>Alice</b> Note</title><meta name="author" content="Alice"><meta name="description" content="Quoted &amp; loved"></head><body><a href="https://blog.example.com/posts/edge-stele#intro">Stele</a></body></html>`,
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }
      if (url === "https://nolink.example.com/post") {
        return new Response(
          `<html><head><title>No Link</title></head><body><p>Nothing here</p></body></html>`,
          { status: 200, headers: { "Content-Type": "text/html" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    // Disabled -> 403
    const disabled = await app.request(
      "/api/webmentions",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "10.1.0.1" },
        body: "source=https://alice.example.com/mention&target=https://blog.example.com/posts/edge-stele",
      },
      env as never,
    );
    assert.equal(disabled.status, 403);

    await db.saveSettings({ [WEBMENTION_ENABLED_KEY]: "true" });

    // SSRF source -> 400 without calling fetch
    const ssrf = await app.request(
      "/api/webmentions",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "10.1.0.2" },
        body: "source=https://127.0.0.1/secret&target=https://blog.example.com/posts/edge-stele",
      },
      env as never,
    );
    assert.equal(ssrf.status, 400);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Locked target -> generic 400 without calling fetch
    const lockedTarget = await receiveWebmention(db, {
      source: "https://alice.example.com/mention",
      target: "https://blog.example.com/posts/locked-post",
      siteOrigin: env.SITE_ORIGIN,
    });
    expect(lockedTarget.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Source missing backlink -> 400
    const missingLink = await app.request(
      "/api/webmentions",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "10.1.0.3" },
        body: "source=https://nolink.example.com/post&target=https://blog.example.com/posts/edge-stele",
      },
      env as never,
    );
    assert.equal(missingLink.status, 400);

    // Valid webmention -> 202 pending, stripped plain text metadata
    const valid = await app.request(
      "/api/webmentions",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "10.1.0.4" },
        body: "source=https://alice.example.com/mention&target=https://blog.example.com/posts/edge-stele",
      },
      env as never,
    );
    assert.equal(valid.status, 202);
    const validBody = (await valid.json()) as { id: number; status: string };
    expect(validBody.status).toBe("pending");

    // Public GET hides pending webmentions and blocks locked posts (401)
    const pubPending = await app.request("/api/posts/edge-stele/webmentions", {}, env as never);
    assert.equal(pubPending.status, 200);
    expect(await pubPending.json()).toEqual([]);

    const pubLocked = await app.request("/api/posts/locked-post/webmentions", {}, env as never);
    assert.equal(pubLocked.status, 401);

    // Unauthenticated admin -> 401
    assert.equal((await app.request("/api/admin/webmentions", {}, env as never)).status, 401);

    const authHeaders = {
      Authorization: `Bearer ${env.MCP_API_TOKEN}`,
      "Content-Type": "application/json",
    };

    // Approve -> visible publicly with stripped HTML metadata
    const approveRes = await app.request(
      `/api/admin/webmentions/${validBody.id}/approve`,
      { method: "POST", headers: authHeaders },
      env as never,
    );
    assert.equal(approveRes.status, 200);

    const pubApproved = await app.request("/api/posts/edge-stele/webmentions", {}, env as never);
    assert.equal(pubApproved.status, 200);
    const pubList = (await pubApproved.json()) as Array<{ sourceTitle: string; authorName: string; excerpt: string }>;
    expect(pubList).toHaveLength(1);
    expect(pubList[0]).toMatchObject({
      sourceTitle: "Alice Note",
      authorName: "Alice",
      excerpt: "Quoted & loved",
    });

    // Reject -> hidden again, and re-submission preserves rejected status without duplicating rows
    const rejectRes = await app.request(
      `/api/admin/webmentions/${validBody.id}/reject`,
      { method: "POST", headers: authHeaders },
      env as never,
    );
    assert.equal(rejectRes.status, 200);

    const replay = await app.request(
      "/api/webmentions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.1.0.5" },
        body: JSON.stringify({
          source: "https://alice.example.com/mention",
          target: "https://blog.example.com/posts/edge-stele",
        }),
      },
      env as never,
    );
    assert.equal(replay.status, 202);
    const allAdmin = await db.listWebmentions();
    expect(allAdmin).toHaveLength(1);
    expect(allAdmin[0].status).toBe("rejected");

    // Delete via admin API
    const delRes = await app.request(
      `/api/admin/webmentions/${validBody.id}`,
      { method: "DELETE", headers: authHeaders },
      env as never,
    );
    assert.equal(delRes.status, 200);
    expect(await db.listWebmentions()).toHaveLength(0);
  });

  it("blocks outbound send for locked/draft posts and records sent/no_endpoint/SSRF-failed outbox items", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, updated_at)
      VALUES
        (1, 'public-out', 'Public Out', 'Links: [H](https://hdr.example.com/p), [M](https://html.example.com/p), [N](https://none.example.com/p), [B](https://badep.example.com/p)', '', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (2, 'locked-out', 'Locked Out', '[H](https://hdr.example.com/p)', '', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (3, 'draft-out', 'Draft Out', '[H](https://hdr.example.com/p)', '', 0, 0, '2026-12-20 00:00:00', '2026-12-20 00:00:00');
      INSERT INTO content_locks (kind, name, password_hash, created_at, updated_at)
      VALUES ('post', 'locked-out', 'hash', '2026-12-20 00:00:00', '2026-12-20 00:00:00');
    `);

    const lockedRes = await sendWebmentionsForPost(db, "locked-out", { siteOrigin: "https://blog.example.com" });
    expect(lockedRes).toMatchObject({ ok: false, status: 403 });

    const draftRes = await sendWebmentionsForPost(db, "draft-out", { siteOrigin: "https://blog.example.com" });
    expect(draftRes).toMatchObject({ ok: false, status: 400 });

    const posted: Array<{ url: string; body: string }> = [];
    const sent = await sendWebmentionsForPost(db, "public-out", {
      siteOrigin: "https://blog.example.com",
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (method === "POST") {
          posted.push({ url, body: String(init?.body || "") });
          return new Response("accepted", { status: 202 });
        }
        if (url === "https://hdr.example.com/p") {
          return new Response("<html></html>", {
            status: 200,
            headers: {
              "Content-Type": "text/html",
              Link: '<https://hdr.example.com/webmention>; rel="webmention"',
            },
          });
        }
        if (url === "https://html.example.com/p") {
          return new Response('<html><head><link rel="webmention" href="/wm"></head></html>', {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url === "https://none.example.com/p") {
          return new Response("<html><body>No endpoint</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url === "https://badep.example.com/p") {
          return new Response('<html><head><link rel="webmention" href="https://127.0.0.1/wm"></head></html>', {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`);
      },
    });

    expect(sent.ok).toBe(true);
    if (sent.ok) {
      expect(sent.scanned).toBe(4);
      expect(sent.sent).toBe(2);
      expect(sent.noEndpoint).toBe(1);
      expect(sent.failed).toBe(1);
    }
    expect(posted.map((p) => p.url).sort()).toEqual([
      "https://hdr.example.com/webmention",
      "https://html.example.com/wm",
    ]);
    expect(posted.some((p) => p.url.includes("127.0.0.1"))).toBe(false);
    expect(await db.listWebmentionOutbox()).toHaveLength(4);
  });
});
