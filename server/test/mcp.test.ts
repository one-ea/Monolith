import { describe, expect, it, vi } from "vitest";
import {
  handleMcpHttpRequest,
  MCP_MAX_BODY_BYTES,
  MCP_TOOL_COUNT,
  MCP_TOOLS,
  type McpDeps,
} from "../src/mcp";
import { authenticateAdminBearer } from "../src/security/admin-auth";
import type { IDatabase, Note, Post } from "../src/storage/interfaces";

function createFakeDeps() {
  const posts = new Map<string, Post & { tags: string[] }>();
  const notes = new Map<number, Note>();
  const settings: Record<string, string> = {
    site_title: "Monolith",
    site_tagline: "Edge Journal",
    site_theme_design: "classic",
    site_theme_mode: "dark",
    custom_secret_token: "should-never-leak",
    unlisted_internal_flag: "hidden",
  };
  let nextNoteId = 1;
  let versionSnapshots = 0;
  let syncedLinks: { postId: number; slugs: string[] }[] = [];
  const postMutations: { slug: string; action: string; isLocked: boolean }[] = [];

  const db = {
    getAllPosts: vi.fn(async () => Array.from(posts.values())),
    getPostBySlug: vi.fn(async (slug: string) => posts.get(slug) ?? null),
    getPostAccess: vi.fn(async (slug: string) => {
      const post = posts.get(slug);
      if (!post) return null;
      return { post, locks: [{ kind: "post" as const, key: slug, passwordHash: "pbkdf2$secret" }] };
    }),
    searchPosts: vi.fn(async (query: string) =>
      Array.from(posts.values())
        .filter((p) => p.title.includes(query) || p.content.includes(query))
        .map((p) => ({
          id: p.id,
          slug: p.slug,
          title: p.title,
          excerpt: p.excerpt,
          coverColor: p.coverColor,
          coverImage: p.coverImage,
          cardWidth: p.cardWidth,
          cardHeight: p.cardHeight,
          createdAt: p.createdAt,
          tags: p.tags,
          pinned: p.pinned,
          publishAt: p.publishAt,
          seriesSlug: p.seriesSlug,
          category: p.category,
        })),
    ),
    createPost: vi.fn(async (input) => {
      const post: Post & { tags: string[] } = {
        id: posts.size + 1,
        slug: input.slug,
        title: input.title,
        content: input.content,
        excerpt: input.excerpt ?? "",
        coverColor: input.coverColor ?? "",
        coverImage: input.coverImage ?? "",
        cardWidth: input.cardWidth ?? 50,
        cardHeight: input.cardHeight ?? 220,
        published: Boolean(input.published),
        listed: input.listed ?? true,
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:00:00Z",
        viewCount: 0,
        pinned: Boolean(input.pinned),
        publishAt: input.publishAt ?? null,
        seriesSlug: input.seriesSlug ?? null,
        seriesOrder: input.seriesOrder ?? 0,
        category: input.category ?? "",
        tags: input.tags ?? [],
      };
      posts.set(post.slug, post);
      return post;
    }),
    updatePost: vi.fn(async (slug: string, patch) => {
      const existing = posts.get(slug);
      if (!existing) return null;
      const updated = { ...existing, ...patch, tags: patch.tags ?? existing.tags };
      posts.set(slug, updated);
      return updated;
    }),
    deletePost: vi.fn(async (slug: string) => posts.delete(slug)),
    createPostVersion: vi.fn(async () => {
      versionSnapshots += 1;
      return true;
    }),
    getPostVersions: vi.fn(async () => []),
    syncPostLinks: vi.fn(async (postId: number, slugs: string[]) => {
      syncedLinks.push({ postId, slugs });
    }),
    getRecentPublishedPosts: vi.fn(async () =>
      Array.from(posts.values())
        .filter((p) => p.published)
        .map((p) => ({
          slug: p.slug,
          title: p.title,
          excerpt: p.excerpt,
          content: p.content,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })),
    ),
    getAllNotes: vi.fn(async () => Array.from(notes.values())),
    getPublishedNotes: vi.fn(async () => Array.from(notes.values()).filter((n) => n.published)),
    createNote: vi.fn(async (input) => {
      const note: Note = {
        id: nextNoteId++,
        content: input.content,
        mediaUrls: input.mediaUrls ?? [],
        linkUrl: input.linkUrl ?? "",
        linkTitle: input.linkTitle ?? "",
        tags: input.tags ?? [],
        pinned: Boolean(input.pinned),
        published: input.published ?? true,
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:00:00Z",
      };
      notes.set(note.id, note);
      return note;
    }),
    updateNote: vi.fn(async (id: number, patch) => {
      const existing = notes.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch };
      notes.set(id, updated);
      return updated;
    }),
    deleteNote: vi.fn(async (id: number) => notes.delete(id)),
    getAllPages: vi.fn(async () => []),
    getPageBySlug: vi.fn(async () => null),
    upsertPage: vi.fn(async () => ({ action: "created" as const })),
    deletePage: vi.fn(async () => true),
    getAllComments: vi.fn(async () => [
      {
        id: 1,
        postId: 1,
        postSlug: "hello",
        postTitle: "Hello",
        authorName: "Alice",
        authorEmail: "alice@secret.example",
        content: "Nice post",
        approved: false,
        parentId: null,
        isAdmin: false,
        createdAt: "2026-12-29T00:00:00Z",
      },
    ]),
    approveComment: vi.fn(async (id: number) =>
      id === 1 ? { found: true, becameApproved: true } : { found: false, becameApproved: false },
    ),
    deleteComment: vi.fn(async (id: number) => id === 1),
    getAllGuestbookMessages: vi.fn(async () => [
      {
        id: 1,
        authorName: "Bob",
        authorEmail: "bob@secret.example",
        content: "Hi",
        approved: true,
        createdAt: "2026-12-29T00:00:00Z",
      },
    ]),
    getAllFriendLinks: vi.fn(async () => [
      {
        id: 1,
        name: "Friend",
        url: "https://friend.example",
        description: "Desc",
        avatarUrl: "",
        ownerName: "Owner",
        ownerEmail: "owner@secret.example",
        status: "approved" as const,
        source: "manual" as const,
        sortOrder: 0,
        createdAt: "2026-12-29T00:00:00Z",
        updatedAt: "2026-12-29T00:00:00Z",
        reviewedAt: null,
      },
    ]),
    getAllTags: vi.fn(async () => [{ id: 1, name: "Edge" }]),
    getCategories: vi.fn(async () => [{ name: "工程", count: 1 }]),
    getViewStats: vi.fn(async () => ({ totalViews: 100, topPosts: [] })),
    getTotalViews: vi.fn(async () => 100),
    getDailyViews: vi.fn(async () => [{ date: "2026-12-29", count: 10 }]),
    getAuditRunWithIssues: vi.fn(async () => null),
    getSettings: vi.fn(async () => ({ ...settings })),
    saveSettings: vi.fn(async (patch: Record<string, string>) => {
      Object.assign(settings, patch);
    }),
  } as unknown as IDatabase;

  const deps: McpDeps = {
    db,
    siteOrigin: "https://blog.example",
    normalizeSettings: (input) => (input && typeof input === "object" ? (input as Record<string, string>) : undefined),
    validateHomeLayoutJson: (value) => {
      if (typeof value !== "string") return { ok: false, error: "must be string" };
      if (!value.trim()) return { ok: true, value: "" };
      try {
        const parsed = JSON.parse(value);
        if (parsed.version !== 1) return { ok: false, error: "bad version" };
        return { ok: true, value: JSON.stringify(parsed) };
      } catch {
        return { ok: false, error: "invalid json" };
      }
    },
    extractFirstImage: (md) => {
      const m = md.match(/!\[[^\]]*\]\(([^)]+)\)/);
      return m ? m[1] : "";
    },
    onPostMutated: (post, action, isLocked) => {
      postMutations.push({ slug: post.slug, action, isLocked });
    },
  };

  return {
    deps,
    settings,
    getVersionSnapshots: () => versionSnapshots,
    getSyncedLinks: () => syncedLinks,
    postMutations,
  };
}

function postRpc(body: unknown, deps: McpDeps) {
  return handleMcpHttpRequest(
    new Request("https://blog.example/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    deps,
  );
}

describe("built-in Streamable HTTP MCP server", () => {
  it("supports HTTP method contracts (GET 405, DELETE 204)", async () => {
    const { deps } = createFakeDeps();
    const getRes = await handleMcpHttpRequest(new Request("https://blog.example/api/mcp", { method: "GET" }), deps);
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toContain("POST");

    const delRes = await handleMcpHttpRequest(new Request("https://blog.example/api/mcp", { method: "DELETE" }), deps);
    expect(delRes.status).toBe(204);
  });

  it("handles initialize, notification, ping, and tools/list", async () => {
    const { deps } = createFakeDeps();

    const initRes = await postRpc(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      deps,
    );
    const initJson = await initRes.json() as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(initRes.status).toBe(200);
    expect(initJson.result.protocolVersion).toBe("2025-06-18");
    expect(initJson.result.serverInfo.name).toBe("monolith-blog");

    const fallbackRes = await postRpc(
      { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } },
      deps,
    );
    const fallbackJson = await fallbackRes.json() as { result: { protocolVersion: string } };
    expect(fallbackJson.result.protocolVersion).toBe("2025-03-26");

    const notifyRes = await postRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, deps);
    expect(notifyRes.status).toBe(202);

    const listRes = await postRpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }, deps);
    const listJson = await listRes.json() as { result: { tools: typeof MCP_TOOLS } };
    expect(listJson.result.tools).toHaveLength(MCP_TOOL_COUNT);
    expect(new Set(listJson.result.tools.map((t) => t.name)).size).toBe(MCP_TOOL_COUNT);
    for (const tool of listJson.result.tools) {
      if (tool.name.startsWith("delete_")) {
        expect(tool.annotations.destructiveHint).toBe(true);
      }
    }
  });

  it("creates drafts by default, blocks unsafe slugs, extracts cover, syncs wikilinks, and snapshots updates", async () => {
    const { deps, getVersionSnapshots, getSyncedLinks, postMutations } = createFakeDeps();

    const badSlugRes = await postRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "create_post", arguments: { slug: "../oops", title: "Bad", content: "x" } },
      },
      deps,
    );
    const badSlugJson = await badSlugRes.json() as { result: { isError?: boolean } };
    expect(badSlugJson.result.isError).toBe(true);

    const createRes = await postRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "create_post",
          arguments: {
            slug: "mcp-test",
            title: "MCP Test",
            content: "![cover](https://cdn.example/a.png)\n\nSee [[other-post|Other]].",
          },
        },
      },
      deps,
    );
    const createJson = await createRes.json() as { result: { content: { text: string }[] } };
    const created = JSON.parse(createJson.result.content[0].text) as { post: Post };
    expect(created.post.published).toBe(false);
    expect(created.post.coverImage).toBe("https://cdn.example/a.png");
    expect(getSyncedLinks()).toEqual([{ postId: 1, slugs: ["other-post"] }]);
    expect(postMutations).toEqual([{ slug: "mcp-test", action: "created", isLocked: true }]);

    const getRes = await postRpc(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_post", arguments: { slug: "mcp-test" } } },
      deps,
    );
    const getText = ((await getRes.json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(getText).not.toContain("pbkdf2$secret");
    expect(JSON.parse(getText).hasPassword).toBe(true);

    const updRes = await postRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "update_post", arguments: { slug: "mcp-test", content: "Updated body" } },
      },
      deps,
    );
    const updData = JSON.parse(
      ((await updRes.json()) as { result: { content: { text: string }[] } }).result.content[0].text,
    );
    expect(updData.snapshotCreated).toBe(true);
    expect(getVersionSnapshots()).toBe(1);
  });

  it("strips emails from comments, guestbook, and friends, and validates approve_comment", async () => {
    const { deps } = createFakeDeps();

    const commentsText = ((await (await postRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_comments", arguments: {} } },
      deps,
    )).json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(commentsText).not.toContain("alice@secret.example");

    const guestbookText = ((await (await postRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_guestbook", arguments: {} } },
      deps,
    )).json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(guestbookText).not.toContain("bob@secret.example");

    const friendsText = ((await (await postRpc(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_friends", arguments: {} } },
      deps,
    )).json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(friendsText).not.toContain("owner@secret.example");

    const okApprove = ((await (await postRpc(
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "approve_comment", arguments: { id: 1 } } },
      deps,
    )).json()) as { result: { isError?: boolean; content: { text: string }[] } }).result;
    expect(okApprove.isError).toBeUndefined();
    expect(JSON.parse(okApprove.content[0].text).approved).toBe(true);

    const missApprove = ((await (await postRpc(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "approve_comment", arguments: { id: 99 } } },
      deps,
    )).json()) as { result: { isError?: boolean } }).result;
    expect(missApprove.isError).toBe(true);
  });

  it("redacts non-allowlisted/secret settings and validates layout and theme JSON updates", async () => {
    const { deps, settings } = createFakeDeps();

    const readText = ((await (await postRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_site_settings", arguments: {} } },
      deps,
    )).json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(readText).not.toContain("should-never-leak");
    expect(readText).not.toContain("unlisted_internal_flag");
    expect(JSON.parse(readText).site_title).toBe("Monolith");

    const badKey = ((await (await postRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "update_site_settings", arguments: { settings: { admin_password: "hack" } } },
      },
      deps,
    )).json()) as { result: { isError?: boolean } }).result;
    expect(badKey.isError).toBe(true);

    const badLayout = ((await (await postRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "update_site_settings", arguments: { settings: { home_layout_json: "{not-json" } } },
      },
      deps,
    )).json()) as { result: { isError?: boolean } }).result;
    expect(badLayout.isError).toBe(true);

    const badTheme = ((await (await postRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "update_site_settings", arguments: { settings: { custom_theme_json: "{\"schemaVersion\":99}" } } },
      },
      deps,
    )).json()) as { result: { isError?: boolean } }).result;
    expect(badTheme.isError).toBe(true);

    const goodUpdate = ((await (await postRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "update_site_settings", arguments: { settings: { site_title: "Updated Monolith" } } },
      },
      deps,
    )).json()) as { result: { isError?: boolean } }).result;
    expect(goodUpdate.isError).toBeUndefined();
    expect(settings.site_title).toBe("Updated Monolith");
  });

  it("handles notes CRUD, resources, batch requests, and payload size limit", async () => {
    const { deps } = createFakeDeps();

    const createdNote = JSON.parse(
      ((await (await postRpc(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "create_note", arguments: { content: "Shipped MCP", tags: ["edge"] } },
        },
        deps,
      )).json()) as { result: { content: { text: string }[] } }).result.content[0].text,
    );
    expect(createdNote.note.id).toBe(1);

    const updNote = await postRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "update_note", arguments: { id: 1, pinned: true } },
      },
      deps,
    );
    expect(updNote.status).toBe(200);

    const delNote = await postRpc(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "delete_note", arguments: { id: 1 } } },
      deps,
    );
    expect(delNote.status).toBe(200);

    const resList = ((await (await postRpc({ jsonrpc: "2.0", id: 4, method: "resources/list" }, deps)).json()) as {
      result: { resources: { uri: string }[] };
    }).result.resources;
    expect(resList.map((r) => r.uri)).toContain("monolith://site/summary");

    const sumRes = ((await (await postRpc(
      { jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "monolith://site/summary" } },
      deps,
    )).json()) as { result: { contents: { text: string }[] } }).result.contents[0].text;
    expect(JSON.parse(sumRes).title).toBe("Monolith");

    const missRes = ((await (await postRpc(
      { jsonrpc: "2.0", id: 6, method: "resources/read", params: { uri: "monolith://nope" } },
      deps,
    )).json()) as { error: { code: number } }).error;
    expect(missRes.code).toBe(-32002);

    const batch = await (await postRpc(
      [
        { jsonrpc: "2.0", id: 10, method: "ping" },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 11, method: "ping" },
      ],
      deps,
    )).json() as { id: number }[];
    expect(batch).toHaveLength(2);

    const huge = await handleMcpHttpRequest(
      new Request("https://blog.example/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "a".repeat(MCP_MAX_BODY_BYTES + 16),
      }),
      deps,
    );
    expect(huge.status).toBe(413);
  });

  it("authenticates MCP_API_TOKEN via constant-time helper", async () => {
    const ok = await authenticateAdminBearer("Bearer test-token-123", { MCP_API_TOKEN: "test-token-123" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.method).toBe("service_token");

    const bad = await authenticateAdminBearer("Bearer wrong", { MCP_API_TOKEN: "test-token-123" });
    expect(bad.ok).toBe(false);
  });
});
