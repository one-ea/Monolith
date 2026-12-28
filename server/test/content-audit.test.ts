import { describe, expect, it } from "vitest";
import assert from "node:assert/strict";
import { createDatabase } from "../src/storage/factory";
import {
  AUDIT_DIGEST_EMAIL_KEY,
  AUDIT_DIGEST_ENABLED_KEY,
  AUDIT_IGNORE_DOMAINS_KEY,
  runContentAudit,
  sendAuditWeeklyDigest,
} from "../src/content-audit";
import { app } from "../src/index";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

describe("content-audit runner, retention, and admin API", () => {
  it("detects broken links/images, review links (403/429/SSRF/HTTP), HEAD 405->GET fallback, static issues, skips drafts & ignored domains, and prunes old runs", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

    await db.saveSettings({ [AUDIT_IGNORE_DOMAINS_KEY]: "skip.example.com" });

    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, updated_at)
      VALUES
        (
          1,
          'legacy-post',
          'Legacy Post',
          'Check [Dead](https://dead.example.com/404), [Gate](https://waf.example.com/doc), [Limit](https://rate.example.com/api), [NoHead](https://nohead.example.com/ok), [Ignored](https://sub.skip.example.com/x), [Plain](http://plain.example.com/a), [Local](https://127.0.0.1/secret), [MissingWiki]([[ghost-slug]]). Also ![](https://img.example.com/missing.png)',
          '',
          1,
          1,
          '2024-01-01 00:00:00',
          '2024-01-01 00:00:00'
        ),
        (
          2,
          'draft-only',
          'Draft Post',
          '[ShouldNotProbe](https://draft.example.com/never)',
          '',
          0,
          0,
          '2020-01-01 00:00:00',
          '2020-01-01 00:00:00'
        );
    `);

    const calledUrls: string[] = [];
    const result = await runContentAudit(db, {
      trigger: "cron",
      staleDays: 365,
      now: Date.parse("2026-12-28T00:00:00Z"),
      keepLatest: 2,
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        calledUrls.push(`${method} ${url}`);
        if (url === "https://dead.example.com/404") return new Response(null, { status: 404 });
        if (url === "https://img.example.com/missing.png") return new Response(null, { status: 410 });
        if (url === "https://waf.example.com/doc") return new Response(null, { status: 403 });
        if (url === "https://rate.example.com/api") return new Response(null, { status: 429 });
        if (url === "https://nohead.example.com/ok") {
          return method === "HEAD"
            ? new Response(null, { status: 405 })
            : new Response("ok", { status: 206 });
        }
        throw new Error(`Unexpected outbound fetch: ${method} ${url}`);
      },
    });

    // Ignored domain, SSRF, plain HTTP, and draft links must never hit fetch
    expect(calledUrls.some((u) => u.includes("skip.example.com"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("127.0.0.1"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("plain.example.com"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("draft.example.com"))).toBe(false);
    // HEAD 405 falls back to GET 206 and succeeds without emitting an issue
    expect(calledUrls).toContain("HEAD https://nohead.example.com/ok");
    expect(calledUrls).toContain("GET https://nohead.example.com/ok");
    expect(result.issues.some((i) => i.target === "https://nohead.example.com/ok")).toBe(false);

    const byKey = new Map(result.issues.map((i) => [`${i.type}:${i.target}`, i]));
    expect(byKey.has("broken_link:https://dead.example.com/404")).toBe(true);
    expect(byKey.has("broken_image:https://img.example.com/missing.png")).toBe(true);
    expect(byKey.has("review_link:https://waf.example.com/doc")).toBe(true);
    expect(byKey.has("review_link:https://rate.example.com/api")).toBe(true);
    expect(byKey.has("review_link:http://plain.example.com/a")).toBe(true);
    expect(byKey.has("review_link:https://127.0.0.1/secret")).toBe(true);
    expect(byKey.has("broken_wikilink:ghost-slug")).toBe(true);
    expect(byKey.has("stale_post:legacy-post")).toBe(true);
    expect(byKey.has("missing_excerpt:legacy-post")).toBe(true);
    expect(byKey.has("missing_image_alt:https://img.example.com/missing.png")).toBe(true);
    expect(result.issues.some((i) => i.postSlug === "draft-only")).toBe(false);

    // Retention keeps only the latest 2 runs
    await db.createAuditRun({
      trigger: "manual",
      totalPosts: 1,
      checkedUrls: 0,
      brokenCount: 0,
      reviewCount: 0,
      staleCount: 0,
      keepLatest: 2,
    });
    await db.createAuditRun({
      trigger: "manual",
      totalPosts: 1,
      checkedUrls: 0,
      brokenCount: 0,
      reviewCount: 0,
      staleCount: 0,
      keepLatest: 2,
    });
    const remainingRuns = await db.listAuditRuns(10);
    expect(remainingRuns).toHaveLength(2);
    expect(remainingRuns.some((r) => r.id === result.run.id)).toBe(false);
  });

  it("enforces admin auth (401 without token) and supports MCP_API_TOKEN CRUD on /api/admin/audit*", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const env = {
      DB: mock.d1,
      BUCKET: {},
      AUTO_SCHEMA_MIGRATION: "false",
      MCP_API_TOKEN: "test-mcp-audit-token-123456",
    };

    const unauth = await app.request("/api/admin/audit", {}, env as never);
    assert.equal(unauth.status, 401);

    const authHeaders = {
      Authorization: `Bearer ${env.MCP_API_TOKEN}`,
      "Content-Type": "application/json",
    };

    const putDomains = await app.request(
      "/api/admin/audit/ignore-domains",
      {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ domains: ["*.Example.COM.", "github.com"] }),
      },
      env as never,
    );
    assert.equal(putDomains.status, 200);
    const domainBody = (await putDomains.json()) as { ignoreDomains: string[] };
    expect(domainBody.ignoreDomains).toEqual(["example.com", "github.com"]);

    sqlite.exec(`
      INSERT INTO posts (id, slug, title, content, excerpt, published, listed, created_at, updated_at)
      VALUES (1, 'solo', 'Solo', 'No links here', '', 1, 1, '2026-12-20 00:00:00', '2026-12-20 00:00:00');
    `);

    const runRes = await app.request(
      "/api/admin/audit/run",
      { method: "POST", headers: authHeaders, body: JSON.stringify({}) },
      env as never,
    );
    assert.equal(runRes.status, 200);
    const runBody = (await runRes.json()) as {
      run: { id: number; staleCount: number };
      issues: Array<{ id: number; type: string; ignored: boolean }>;
      ignoreDomains: string[];
    };
    expect(runBody.run.staleCount).toBe(1);
    expect(runBody.issues).toHaveLength(1);
    expect(runBody.issues[0].type).toBe("missing_excerpt");

    const ignoreRes = await app.request(
      `/api/admin/audit/issues/${runBody.issues[0].id}/ignore`,
      { method: "POST", headers: authHeaders, body: JSON.stringify({ ignored: true }) },
      env as never,
    );
    assert.equal(ignoreRes.status, 200);
    const ignoreBody = (await ignoreRes.json()) as { issue: { ignored: boolean } };
    expect(ignoreBody.issue.ignored).toBe(true);

    const getRes = await app.request(`/api/admin/audit?runId=${runBody.run.id}`, { headers: authHeaders }, env as never);
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      runs: Array<{ id: number }>;
      current: { issues: Array<{ ignored: boolean }> };
      ignoreDomains: string[];
    };
    expect(getBody.runs).toHaveLength(1);
    expect(getBody.current.issues[0].ignored).toBe(true);
    expect(getBody.ignoreDomains).toEqual(["example.com", "github.com"]);
  });

  it("sends aggregate-only weekly audit digest via Resend and HTTPS webhook while blocking SSRF webhook URLs", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, body: String(init?.body ?? "") });
      return new Response(JSON.stringify({ id: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await sendAuditWeeklyDigest(
      {
        run: {
          id: 7,
          trigger: "cron",
          status: "completed",
          totalPosts: 12,
          checkedUrls: 9,
          brokenCount: 2,
          reviewCount: 1,
          staleCount: 3,
          summaryJson: JSON.stringify({ brokenWikilinks: 1, stalePosts: 2, missingExcerpt: 1, missingImageAlt: 0 }),
          startedAt: "2026-12-28T04:00:00.000Z",
          finishedAt: "2026-12-28T04:00:02.000Z",
        },
        issues: [
          {
            id: 1,
            runId: 7,
            type: "broken_link",
            postSlug: "private-draft-should-not-leak",
            postTitle: "Private Draft",
            target: "https://broken.example.com",
            statusCode: 404,
            detail: "HTTP 404",
            ignored: false,
            createdAt: "2026-12-28T04:00:01.000Z",
          },
        ],
      },
      {
        settings: {
          site_title: "Monolith",
          [AUDIT_DIGEST_ENABLED_KEY]: "true",
          [AUDIT_DIGEST_EMAIL_KEY]: "admin@example.com",
          webhook_urls: "https://hooks.example.com/audit\nhttps://127.0.0.1/ssrf",
        },
        env: {
          RESEND_API_KEY: "re_test_key",
          RESEND_FROM: "Monolith <news@example.com>",
        },
        siteOrigin: "https://blog.example.com",
        fetchImpl: mockFetch,
      },
    );

    expect(result.emailSent).toBe(true);
    expect(result.webhookSent).toBe(1);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain("api.resend.com");
    expect(calls[0].body).not.toContain("private-draft-should-not-leak");
    expect(calls[1].url).toBe("https://hooks.example.com/audit");
    expect(calls[1].body).not.toContain("private-draft-should-not-leak");
  });
});
