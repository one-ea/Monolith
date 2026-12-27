import { describe, expect, it } from "vitest";
import assert from "node:assert/strict";
import { createDatabase } from "../src/storage/factory";
import { syncDueFriendFeeds, syncSingleFriendFeed } from "../src/friend-feeds";
import { app } from "../src/index";
import { createBaselineSqlite, createTrackingMockD1 } from "./helpers/mock-d1";

describe("friend feeds SSRF guard, sync, and /api/friends/feed", () => {
  it("blocks private feedUrl, handles 304 and errors per site, and caps 3 items per friend", async () => {
    const sqlite = createBaselineSqlite();
    const mock = createTrackingMockD1(sqlite);
    const db = await createDatabase({ DB: mock.d1, AUTO_SCHEMA_MIGRATION: "false" });

    const okFriend = await db.createFriendLink({
      name: "Alice Blog",
      url: "https://alice.example.com",
      status: "approved",
      feedUrl: "https://alice.example.com/rss.xml",
      feedEnabled: true,
    });
    const badFriend = await db.createFriendLink({
      name: "Evil SSRF",
      url: "https://evil.example.com",
      status: "approved",
      feedUrl: "https://127.0.0.1/secret.xml",
      feedEnabled: true,
    });
    const pendingFriend = await db.createFriendLink({
      name: "Pending Site",
      url: "https://pending.example.com",
      status: "pending",
      feedUrl: "https://pending.example.com/rss.xml",
      feedEnabled: true,
    });

    const rssXml = `<rss version="2.0"><channel>
      <item><guid>1</guid><title>Post 1</title><link>https://alice.example.com/1</link><description><b>One</b></description><pubDate>Mon, 28 Dec 2026 04:00:00 GMT</pubDate></item>
      <item><guid>2</guid><title>Post 2</title><link>https://alice.example.com/2</link><description>Two</description><pubDate>Mon, 28 Dec 2026 03:00:00 GMT</pubDate></item>
      <item><guid>3</guid><title>Post 3</title><link>https://alice.example.com/3</link><description>Three</description><pubDate>Mon, 28 Dec 2026 02:00:00 GMT</pubDate></item>
      <item><guid>4</guid><title>Post 4</title><link>https://alice.example.com/4</link><description>Four</description><pubDate>Mon, 28 Dec 2026 01:00:00 GMT</pubDate></item>
    </channel></rss>`;

    let fetchCount = 0;
    const results = await syncDueFriendFeeds(db, 5, {
      fetchImpl: async (input) => {
        fetchCount += 1;
        const url = String(input);
        if (url === "https://alice.example.com/rss.xml") {
          return new Response(rssXml, {
            status: 200,
            headers: { "Content-Type": "application/rss+xml", ETag: '"etag-v1"' },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
    });

    // pendingFriend 不应被抓取，badFriend 被 safeOutboundFetch 拦截不触发 fetch
    expect(fetchCount).toBe(1);
    const aliceResult = results.find((r) => r.friendId === okFriend.id);
    const evilResult = results.find((r) => r.friendId === badFriend.id);
    expect(aliceResult).toMatchObject({ status: "updated", added: 4 });
    expect(evilResult?.status).toBe("error");
    expect(results.find((r) => r.friendId === pendingFriend.id)).toBeUndefined();

    // 304 Not Modified 正常记录且不报错
    const updatedAlice = (await db.getAllFriendLinks()).find((f) => f.id === okFriend.id)!;
    const notMod = await syncSingleFriendFeed(db, updatedAlice, {
      fetchImpl: async () => new Response(null, { status: 304 }),
    });
    expect(notMod.status).toBe("not_modified");

    // 公开 /api/friends/feed 限制每站最多 3 条且剥离 HTML
    const res = await app.request("/api/friends/feed", {}, { DB: mock.d1, BUCKET: {}, AUTO_SCHEMA_MIGRATION: "false" } as never);
    assert.equal(res.status, 200);
    const payload = (await res.json()) as { items: Array<{ title: string; summary: string }> };
    expect(payload.items).toHaveLength(3);
    expect(payload.items[0]).toMatchObject({ title: "Post 1", summary: "One" });
  });
});
