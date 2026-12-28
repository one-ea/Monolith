import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

function createEnv(mockD1: unknown) {
  return {
    DB: mockD1,
    BUCKET: {},
    AUTO_SCHEMA_MIGRATION: "false",
    JWT_SECRET: "test-jwt-secret",
    MCP_API_TOKEN: "test-mcp-token",
    SITE_ORIGIN: "https://blog.example.com",
  };
}

describe("post_links index sync, /api/graph lock isolation, and admin rebuild", () => {
  it("syncs post_links on create/update, serves /api/graph from indexed rows, and excludes locked posts", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const env = createEnv(mock.d1);
    const token = env.MCP_API_TOKEN;

    const createPublicA = await app.request(
      "/api/admin/posts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          slug: "alpha-note",
          title: "Alpha Note",
          content: "Link to [[beta-note]] and [[secret-note]].",
          excerpt: "Alpha",
          published: true,
          listed: true,
        }),
      },
      env,
    );
    expect(createPublicA.status).toBe(201);

    const createPublicB = await app.request(
      "/api/admin/posts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          slug: "beta-note",
          title: "Beta Note",
          content: "Simple public note.",
          excerpt: "Beta",
          published: true,
          listed: true,
        }),
      },
      env,
    );
    expect(createPublicB.status).toBe(201);

    const createSecret = await app.request(
      "/api/admin/posts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          slug: "secret-note",
          title: "Secret Note",
          content: "Points to [[alpha-note]].",
          excerpt: "Secret",
          published: true,
          listed: true,
          password: "correct-horse-battery",
        }),
      },
      env,
    );
    expect(createSecret.status).toBe(201);

    const indexedRows = sqlite.prepare("SELECT source_post_id, target_slug FROM post_links ORDER BY source_post_id, target_slug").all() as { source_post_id: number; target_slug: string }[];
    expect(indexedRows.length).toBe(3);

    const graphRes = await app.request("/api/graph", {}, env);
    expect(graphRes.status).toBe(200);
    const graph = (await graphRes.json()) as { nodes: { slug: string; inDegree: number; outDegree: number }[]; edges: { source: string; target: string }[] };
    expect(graph.nodes.map((node) => node.slug).sort()).toEqual(["alpha-note", "beta-note"]);
    expect(graph.edges).toEqual([{ source: "alpha-note", target: "beta-note" }]);
    expect(graph.nodes.find((node) => node.slug === "alpha-note")?.outDegree).toBe(1);
    expect(graph.nodes.find((node) => node.slug === "beta-note")?.inDegree).toBe(1);

    sqlite.exec("DELETE FROM post_links");
    const rebuildRes = await app.request(
      "/api/admin/graph/rebuild",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      env,
    );
    expect(rebuildRes.status).toBe(200);
    const rebuilt = (await rebuildRes.json()) as { indexedPosts: number; totalEdges: number };
    expect(rebuilt.indexedPosts).toBe(3);
    expect(rebuilt.totalEdges).toBe(3);
  });
});
