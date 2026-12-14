import { afterAll, test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sign } from "hono/jwt";
import { app } from "../src/index.ts";
import { TursoAdapter } from "../src/storage/db/turso.ts";
import { authenticateAdminBearer } from "../src/security/admin-auth.ts";
import { removeTempDir, flushPendingTempDirs } from "./test-utils.ts";

afterAll(async () => {
  TursoAdapter.closeAllForTests();
  await flushPendingTempDirs();
});

type Harness = {
  directory: string;
  adapter: TursoAdapter;
  jwtSecret: string;
  request: (path: string, init?: RequestInit) => Promise<Response>;
};

async function createHarness(options: {
  mcpApiToken?: string;
  jwtSecret?: string;
  adminPassword?: string;
  turnstileSecret?: string;
} = {}): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), "monolith-mcp-token-"));
  const databaseUrl = `file:${join(directory, "test.db")}`;
  const adapter = new TursoAdapter(databaseUrl);
  await adapter.ensureCoreTables();

  const jwtSecret = options.jwtSecret ?? "test-jwt-secret";
  const env = {
    DB_PROVIDER: "turso",
    TURSO_URL: databaseUrl,
    ADMIN_PASSWORD: options.adminPassword ?? "admin-pass-123",
    JWT_SECRET: jwtSecret,
    MCP_API_TOKEN: options.mcpApiToken,
    TURNSTILE_SECRET: options.turnstileSecret,
    SITE_ORIGIN: "https://test.monolith.local",
    BUCKET: {},
  };
  const executionCtx = { waitUntil: () => {}, passThroughOnException: () => {} };

  const request = (path: string, init?: RequestInit) =>
    app.request(path, init, env as never, executionCtx as never);

  return { directory, adapter, jwtSecret, request };
}

async function disposeHarness(harness: Harness): Promise<void> {
  harness.adapter.close();
  await removeTempDir(harness.directory);
}

test("authenticateAdminBearer treats unset or whitespace-only MCP_API_TOKEN as disabled", async () => {
  const unsetRes = await authenticateAdminBearer("Bearer anything", { JWT_SECRET: "secret" });
  assert.deepEqual(unsetRes, { ok: false, reason: "invalid_token" });

  const blankRes = await authenticateAdminBearer("Bearer    ", { JWT_SECRET: "secret", MCP_API_TOKEN: "   " });
  assert.deepEqual(blankRes, { ok: false, reason: "invalid_token" });

  const emptyJwtRes = await authenticateAdminBearer("Bearer any", { JWT_SECRET: "", MCP_API_TOKEN: "" });
  assert.deepEqual(emptyJwtRes, { ok: false, reason: "invalid_token" });
});

test("authenticateAdminBearer trims configured MCP_API_TOKEN and accepts valid service token without JWT_SECRET", async () => {
  const res = await authenticateAdminBearer("Bearer service-token-xyz", {
    JWT_SECRET: "",
    MCP_API_TOKEN: "  service-token-xyz\n",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.method, "service_token");
    assert.equal(res.payload.sub, "admin");
    assert.equal(res.payload.scope, "admin");
  }

  const wrong = await authenticateAdminBearer("Bearer service-token-wrong", {
    JWT_SECRET: "",
    MCP_API_TOKEN: "service-token-xyz",
  });
  assert.deepEqual(wrong, { ok: false, reason: "invalid_token" });
});

test("MCP_API_TOKEN authenticates /api/admin/* and /api/auth/me even with Turnstile enabled, while preserving JWT auth and rejecting invalid tokens", async () => {
  const h = await createHarness({
    mcpApiToken: "  svc-token-secret-123456  ",
    turnstileSecret: "turnstile-secret-test",
  });

  try {
    await h.adapter.saveSettings({
      turnstile_enabled: "true",
      turnstile_sitekey: "0x4AAAAAAAtestsitekey",
    });
    await h.adapter.createPost({
      slug: "mcp-post",
      title: "MCP Post",
      content: "Hello",
      published: true,
    });

    // 1. Password-only login fails when Turnstile is enabled
    const loginRes = await h.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.10" },
      body: JSON.stringify({ password: "admin-pass-123" }),
    });
    assert.equal(loginRes.status, 400);
    assert.equal((await loginRes.json()).code, "turnstile_required");

    // 2. Missing header -> 401 未认证 / authenticated=false
    const unauthAdmin = await h.request("/api/admin/posts");
    assert.equal(unauthAdmin.status, 401);
    assert.equal((await unauthAdmin.json()).error, "未认证");

    const unauthMe = await h.request("/api/auth/me");
    assert.equal(unauthMe.status, 200);
    assert.deepEqual(await unauthMe.json(), { authenticated: false });

    // 3. Invalid Bearer token -> 401 admin_unauthorized / authenticated=false
    const badAdmin = await h.request("/api/admin/posts", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(badAdmin.status, 401);
    assert.equal((await badAdmin.json()).code, "admin_unauthorized");

    const badMe = await h.request("/api/auth/me", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(badMe.status, 200);
    assert.deepEqual(await badMe.json(), { authenticated: false });

    // 4. Valid MCP_API_TOKEN succeeds across /api/admin/*, /api/auth/me, and admin comment auto-publish
    const okAdmin = await h.request("/api/admin/posts", {
      headers: { Authorization: "Bearer svc-token-secret-123456" },
    });
    assert.equal(okAdmin.status, 200);
    const posts = await okAdmin.json();
    assert.equal(posts.length, 1);

    const okMe = await h.request("/api/auth/me", {
      headers: { Authorization: "Bearer svc-token-secret-123456" },
    });
    assert.equal(okMe.status, 200);
    assert.deepEqual(await okMe.json(), { authenticated: true, user: "admin" });

    const commentRes = await h.request("/api/posts/mcp-post/comments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer svc-token-secret-123456",
      },
      body: JSON.stringify({ content: "Posted via service token" }),
    });
    assert.equal(commentRes.status, 200);
    assert.equal((await commentRes.json()).comment.isAdmin, true);

    // 5. Standard HS256 JWT still works alongside MCP_API_TOKEN; expired JWT is rejected
    const now = Math.floor(Date.now() / 1000);
    const validJwt = await sign({ sub: "admin", scope: "admin", iat: now, exp: now + 3600 }, h.jwtSecret, "HS256");
    const jwtAdmin = await h.request("/api/admin/posts", {
      headers: { Authorization: `Bearer ${validJwt}` },
    });
    assert.equal(jwtAdmin.status, 200);

    const expiredJwt = await sign({ sub: "admin", scope: "admin", iat: now - 7200, exp: now - 3600 }, h.jwtSecret, "HS256");
    const expiredAdmin = await h.request("/api/admin/posts", {
      headers: { Authorization: `Bearer ${expiredJwt}` },
    });
    assert.equal(expiredAdmin.status, 401);
    assert.equal((await expiredAdmin.json()).code, "admin_unauthorized");
  } finally {
    await disposeHarness(h);
  }
});
