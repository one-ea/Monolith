import { parseFriendFeedXml } from "@monolith/seo-core";
import { safeOutboundFetch } from "./security/safe-fetch";
import type { FriendLink, IDatabase } from "./storage/interfaces";

const MAX_FEED_BYTES = 512 * 1024;
const MAX_ITEMS_PER_FRIEND = 10;
const FEED_TIMEOUT_MS = 5000;

export interface FriendFeedSyncResult {
  friendId: number;
  name: string;
  status: "updated" | "not_modified" | "skipped" | "error";
  added: number;
  error?: string;
}

export async function syncSingleFriendFeed(
  db: IDatabase,
  friend: FriendLink,
  options?: { fetchImpl?: typeof fetch },
): Promise<FriendFeedSyncResult> {
  const feedUrl = (friend.feedUrl || "").trim();
  if (!feedUrl || friend.status !== "approved" || !friend.feedEnabled) {
    return { friendId: friend.id, name: friend.name, status: "skipped", added: 0 };
  }

  const headers: Record<string, string> = {
    Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
  };
  if (friend.feedEtag) headers["If-None-Match"] = friend.feedEtag;
  if (friend.feedLastModified) headers["If-Modified-Since"] = friend.feedLastModified;

  const response = await safeOutboundFetch(feedUrl, {
    method: "GET",
    headers,
    timeoutMs: FEED_TIMEOUT_MS,
    maxRedirects: 3,
    maxBytes: MAX_FEED_BYTES,
    allowedContentTypes: ["xml", "rss", "atom", "text/plain"],
    fetchImpl: options?.fetchImpl,
  });

  const nowIso = new Date().toISOString();

  if (!response.ok) {
    await db.updateFriendLink(friend.id, {
      feedLastFetchedAt: nowIso,
      feedLastError: response.message.slice(0, 200),
    });
    return {
      friendId: friend.id,
      name: friend.name,
      status: "error",
      added: 0,
      error: response.message,
    };
  }

  if (response.status === 304) {
    await db.updateFriendLink(friend.id, {
      feedLastFetchedAt: nowIso,
      feedLastError: "",
    });
    return { friendId: friend.id, name: friend.name, status: "not_modified", added: 0 };
  }

  if (response.status < 200 || response.status >= 300) {
    const errorMsg = `HTTP ${response.status}`;
    await db.updateFriendLink(friend.id, {
      feedLastFetchedAt: nowIso,
      feedLastError: errorMsg,
    });
    return { friendId: friend.id, name: friend.name, status: "error", added: 0, error: errorMsg };
  }

  const parsedItems = parseFriendFeedXml(response.text(), MAX_ITEMS_PER_FRIEND);
  const upserted = parsedItems.length > 0
    ? await db.upsertFriendFeedItems(
      parsedItems.map((item) => ({
        friendId: friend.id,
        guid: item.guid,
        title: item.title,
        url: item.url,
        summary: item.summary,
        publishedAt: item.publishedAt,
      })),
    )
    : 0;

  await db.updateFriendLink(friend.id, {
    feedLastFetchedAt: nowIso,
    feedLastError: "",
    feedEtag: (response.headers.get("etag") || "").slice(0, 128),
    feedLastModified: (response.headers.get("last-modified") || "").slice(0, 128),
  });

  return {
    friendId: friend.id,
    name: friend.name,
    status: "updated",
    added: upserted,
  };
}

/** 并发处理最久未抓取的一批友链 RSS（单轮默认最多 5 站，遵守 Workers subrequest 预算） */
export async function syncDueFriendFeeds(
  db: IDatabase,
  batchSize = 5,
  options?: { fetchImpl?: typeof fetch },
): Promise<FriendFeedSyncResult[]> {
  const candidates = await db.getFeedFetchCandidates(batchSize);
  if (candidates.length === 0) return [];
  const settled = await Promise.allSettled(
    candidates.map((friend) => syncSingleFriendFeed(db, friend, options)),
  );
  return settled.map((result, idx) => {
    if (result.status === "fulfilled") return result.value;
    const friend = candidates[idx];
    return {
      friendId: friend.id,
      name: friend.name,
      status: "error",
      added: 0,
      error: result.reason instanceof Error ? result.reason.message : "抓取失败",
    };
  });
}
