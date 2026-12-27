import { afterEach, describe, expect, it, vi } from "vitest";
import assert from "node:assert/strict";
import { createDatabase } from "../src/storage/factory";
import {
  createUnsubscribeToken,
  hashNewsletterToken,
  NEWSLETTER_ENABLED_KEY,
  NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE,
  NEWSLETTER_TURNSTILE_KEY,
} from "../src/newsletter";
import { app } from "../src/index";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

afterEach(() => {
  vi.restoreAllMocks();
});

function createEnv(mockD1: unknown, extra: Record<string, unknown> = {}) {
  return {
    DB: mockD1,
    BUCKET: {},
    AUTO_SCHEMA_MIGRATION: "false",
    JWT_SECRET: "test-jwt-secret-for-newsletter-123456",
    MCP_API_TOKEN: "test-mcp-newsletter-token-987654",
    RESEND_API_KEY: "re_test_key",
    RESEND_FROM: "Monolith <news@example.com>",
    SITE_ORIGIN: "https://blog.example.com",
    ...extra,
  };
}

describe("newsletter double opt-in, unsubscribe, lock isolation, and admin GDPR API", () => {
  it("handles disabled state, invalid email, honeypot trap, double opt-in hashing, anti-enumeration, and one-click unsubscribe", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
    const env = createEnv(mock.d1);

    const sentPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://api.resend.com/")) {
        sentPayloads.push({
          url,
          body: JSON.parse(String(init?.body || "{}")),
        });
        return new Response(JSON.stringify({ id: "email-1" }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    // 1) Disabled -> 403
    const disabledRes = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.1.1" },
        body: JSON.stringify({ email: "reader@example.com" }),
      },
      env as never,
    );
    assert.equal(disabledRes.status, 403);

    await db.saveSettings({ [NEWSLETTER_ENABLED_KEY]: "true" });

    // 2) Honeypot -> silent 200, no DB row, no email
    const honeyRes = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.1.2" },
        body: JSON.stringify({ email: "bot@example.com", website: "https://spam.example" }),
      },
      env as never,
    );
    assert.equal(honeyRes.status, 200);
    expect(await db.getSubscriberByEmail("bot@example.com")).toBeNull();
    expect(sentPayloads).toHaveLength(0);

    // 3) Invalid email -> 400
    const badEmail = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.1.3" },
        body: JSON.stringify({ email: "not-an-email" }),
      },
      env as never,
    );
    assert.equal(badEmail.status, 400);

    // 4) Valid subscribe -> stores only SHA-256 hash and sends confirm link
    const subRes = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.1.4" },
        body: JSON.stringify({ email: "  Alice@Example.COM " }),
      },
      env as never,
    );
    assert.equal(subRes.status, 200);
    const subBody = (await subRes.json()) as { message: string };
    expect(subBody.message).toBe(NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE);
    expect(sentPayloads).toHaveLength(1);

    const html = String(sentPayloads[0].body.html || "");
    const match = html.match(/token=([^"&]+)/);
    assert.ok(match, "confirm email must contain token query param");
    const rawToken = decodeURIComponent(match[1]);

    const stored = await db.getSubscriberByEmail("alice@example.com");
    assert.ok(stored);
    expect(stored.status).toBe("pending");
    expect(stored.tokenHash).not.toBe(rawToken);
    expect(stored.tokenHash).toBe(await hashNewsletterToken(rawToken));

    // 5) Confirm flips pending -> active and clears tokenHash
    const confirmRes = await app.request(
      "/api/newsletter/confirm",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      },
      env as never,
    );
    assert.equal(confirmRes.status, 200);
    const confirmed = await db.getSubscriberByEmail("alice@example.com");
    expect(confirmed?.status).toBe("active");
    expect(confirmed?.tokenHash).toBe("");

    // Re-confirming same token fails 400
    const replayRes = await app.request(
      "/api/newsletter/confirm",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      },
      env as never,
    );
    assert.equal(replayRes.status, 400);

    // 6) Anti-enumeration: re-subscribing active email returns identical 200 without emailing
    const dupRes = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.1.5" },
        body: JSON.stringify({ email: "alice@example.com" }),
      },
      env as never,
    );
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as { message: string };
    expect(dupBody.message).toBe(NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE);
    expect(sentPayloads).toHaveLength(1);

    // 7) Tampered unsubscribe token -> 400; valid RFC 8058 POST -> 200 unsubscribed
    const validUnsub = await createUnsubscribeToken(env.JWT_SECRET, confirmed!);
    const badUnsubRes = await app.request(
      `/api/newsletter/unsubscribe?token=${encodeURIComponent(`${validUnsub}x`)}`,
      { method: "POST" },
      env as never,
    );
    assert.equal(badUnsubRes.status, 400);

    const goodUnsubRes = await app.request(
      `/api/newsletter/unsubscribe?token=${encodeURIComponent(validUnsub)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      },
      env as never,
    );
    assert.equal(goodUnsubRes.status, 200);
    const afterUnsub = await db.getSubscriberByEmail("alice@example.com");
    expect(afterUnsub?.status).toBe("unsubscribed");
  });

  it("enforces rate limit (429) and optional Turnstile verification", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
    await db.saveSettings({
      [NEWSLETTER_ENABLED_KEY]: "true",
      [NEWSLETTER_TURNSTILE_KEY]: "true",
      turnstile_sitekey: "0x4AAAAAAA_test",
    });

    const env = createEnv(mock.d1, { TURNSTILE_SECRET: "secret-ts" });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("challenges.cloudflare.com")) {
        return new Response(JSON.stringify({ success: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: "ok" }), { status: 200 });
    });

    const missingTs = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.2.1" },
        body: JSON.stringify({ email: "ts@example.com" }),
      },
      env as never,
    );
    assert.equal(missingTs.status, 400);

    const invalidTs = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.2.1" },
        body: JSON.stringify({ email: "ts@example.com", turnstile_token: "bad-tok" }),
      },
      env as never,
    );
    assert.equal(invalidTs.status, 403);

    // Exhaust default limit (5) for IP 10.0.2.9
    await db.saveSettings({ [NEWSLETTER_TURNSTILE_KEY]: "false" });
    for (let i = 0; i < 5; i += 1) {
      const res = await app.request(
        "/api/newsletter/subscribe",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.2.9" },
          body: JSON.stringify({ email: "invalid" }),
        },
        env as never,
      );
      assert.equal(res.status, 400);
    }
    const limited = await app.request(
      "/api/newsletter/subscribe",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.2.9" },
        body: JSON.stringify({ email: "ok@example.com" }),
      },
      env as never,
    );
    assert.equal(limited.status, 429);
  });

  it("blocks locked/draft/unlisted posts from dispatch, sends batch with List-Unsubscribe, prevents dupes, and supports admin GDPR delete", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });
    const env = createEnv(mock.d1);

    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, updated_at)
      VALUES
        (1, 'public-post', 'Public Post', 'Body', 'Nice excerpt', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (2, 'locked-post', 'Locked Post', 'Secret', 'Secret excerpt', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (3, 'tag-locked-post', 'Tag Locked', 'Secret2', 'Hidden', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        (4, 'draft-post', 'Draft Post', 'WIP', '', 0, 0, '2026-12-20 00:00:00', '2026-12-20 00:00:00');
      INSERT INTO tags (id, name) VALUES (1, 'private-tag');
      INSERT INTO post_tags (post_id, tag_id) VALUES (3, 1);
      INSERT INTO content_locks (kind, name, password_hash, created_at, updated_at)
      VALUES
        ('post', 'locked-post', 'hash1', '2026-12-20 00:00:00', '2026-12-20 00:00:00'),
        ('tag', 'private-tag', 'hash2', '2026-12-20 00:00:00', '2026-12-20 00:00:00');
    `);

    const subActive = await db.upsertPendingSubscriber("active@example.com", "h1");
    await db.confirmSubscriber(subActive.id, "2026-12-21T00:00:00Z");
    const subUnsub = await db.upsertPendingSubscriber("gone@example.com", "h2");
    await db.confirmSubscriber(subUnsub.id, "2026-12-21T00:00:00Z");
    await db.unsubscribeSubscriber(subUnsub.id, "2026-12-22T00:00:00Z");
    await db.upsertPendingSubscriber("pending@example.com", "h3");

    const batchCalls: Array<Array<{ to: string[]; headers: Record<string, string> }>> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === "https://api.resend.com/emails/batch") {
        batchCalls.push(JSON.parse(String(init?.body || "[]")));
        return new Response(JSON.stringify({ data: [{ id: "b1" }] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    // Unauthenticated admin endpoint -> 401
    assert.equal((await app.request("/api/admin/newsletter", {}, env as never)).status, 401);

    const authHeaders = {
      Authorization: `Bearer ${env.MCP_API_TOKEN}`,
      "Content-Type": "application/json",
    };

    // GET /api/admin/newsletter excludes locked & draft posts from eligiblePosts
    const getRes = await app.request("/api/admin/newsletter", { headers: authHeaders }, env as never);
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      stats: { active: number; pending: number; unsubscribed: number; total: number };
      eligiblePosts: Array<{ slug: string }>;
    };
    expect(getBody.stats).toMatchObject({ active: 1, pending: 1, unsubscribed: 1, total: 3 });
    expect(getBody.eligiblePosts.map((p) => p.slug)).toEqual(["public-post"]);

    // Locked post -> 403; tag-locked post -> 403; draft -> 400
    assert.equal(
      (await app.request("/api/admin/newsletter/send", { method: "POST", headers: authHeaders, body: JSON.stringify({ slug: "locked-post" }) }, env as never)).status,
      403,
    );
    assert.equal(
      (await app.request("/api/admin/newsletter/send", { method: "POST", headers: authHeaders, body: JSON.stringify({ slug: "tag-locked-post" }) }, env as never)).status,
      403,
    );
    assert.equal(
      (await app.request("/api/admin/newsletter/send", { method: "POST", headers: authHeaders, body: JSON.stringify({ slug: "draft-post" }) }, env as never)).status,
      400,
    );

    // Public unlocked post -> sends only to active subscriber with List-Unsubscribe header
    const sendRes = await app.request(
      "/api/admin/newsletter/send",
      { method: "POST", headers: authHeaders, body: JSON.stringify({ slug: "public-post" }) },
      env as never,
    );
    assert.equal(sendRes.status, 200);
    const sendBody = (await sendRes.json()) as { sentCount: number; failedCount: number };
    expect(sendBody).toMatchObject({ sentCount: 1, failedCount: 0 });
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(1);
    expect(batchCalls[0][0].to).toEqual(["active@example.com"]);
    expect(batchCalls[0][0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(batchCalls[0][0].headers["List-Unsubscribe"]).toContain("/api/newsletter/unsubscribe?token=");

    // Second send without force -> 409
    assert.equal(
      (await app.request("/api/admin/newsletter/send", { method: "POST", headers: authHeaders, body: JSON.stringify({ slug: "public-post" }) }, env as never)).status,
      409,
    );

    // Toggle settings via MCP_API_TOKEN
    const settingsRes = await app.request(
      "/api/admin/newsletter/settings",
      { method: "PUT", headers: authHeaders, body: JSON.stringify({ newsletter_enabled: true, newsletter_turnstile_enabled: false }) },
      env as never,
    );
    assert.equal(settingsRes.status, 200);
    expect(await db.getSetting(NEWSLETTER_ENABLED_KEY)).toBe("true");

    // GDPR hard delete
    const delRes = await app.request(
      `/api/admin/subscribers/${subActive.id}`,
      { method: "DELETE", headers: authHeaders },
      env as never,
    );
    assert.equal(delRes.status, 200);
    expect(await db.getSubscriberById(subActive.id)).toBeNull();
  });
});
