/* ──────────────────────────────────────────────
   PostgreSQL 版 Drizzle Schema
   与 SQLite 版 (db/schema.ts) 功能完全一致
   但使用 PostgreSQL 方言（serial, timestamp 等）
   ────────────────────────────────────────────── */

import { pgTable, serial, text, boolean, integer, bigint, timestamp, primaryKey, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";

/* ── 文章表 ────────────────────────────────── */
export const pgPosts = pgTable("posts", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  excerpt: text("excerpt").default(""),
  coverColor: text("cover_color").default("from-gray-500/20 to-gray-600/20"),
  coverImage: text("cover_image").default(""),
  cardWidth: integer("card_width").notNull().default(100),
  cardHeight: integer("card_height").notNull().default(220),
  published: boolean("published").notNull().default(true),
  listed: boolean("listed").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  viewCount: integer("view_count").notNull().default(0),
  pinned: boolean("pinned").notNull().default(false),
  publishAt: timestamp("publish_at", { withTimezone: true }),
  seriesSlug: text("series_slug"),
  seriesOrder: integer("series_order").notNull().default(0),
  category: text("category").default(""),
}, (table) => ({
  publishedPinnedCreatedIdx: index("pg_posts_published_pinned_created_idx").on(
    table.published,
    table.listed,
    table.pinned,
    table.createdAt,
  ),
}));

/* ── 标签表 ────────────────────────────────── */
export const pgTags = pgTable("tags", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
});

/* ── 文章-标签关联表 ──────────────────────── */
export const pgPostTags = pgTable(
  "post_tags",
  {
    postId: integer("post_id")
      .notNull()
      .references(() => pgPosts.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => pgTags.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.postId, table.tagId] }),
  })
);

/* ── 访问控制 ─────────────────────────────── */
export const pgContentLocks = pgTable(
  "content_locks",
  {
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.kind, table.name] }),
    kindIdx: index("content_locks_kind_idx").on(table.kind),
  })
);

/* ── 解锁失败计数 ─────────────────────────── */
export const pgUnlockAttempts = pgTable(
  "unlock_attempts",
  {
    key: text("key").notNull(),
    // Date.now() 毫秒值远超 PostgreSQL INTEGER 上限，必须用 BIGINT。
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.key, table.windowStart] }),
    windowIdx: index("unlock_attempts_window_idx").on(table.windowStart),
  })
);

/* ── 独立页表 ──────────────────────────────── */
export const pgPages = pgTable("pages", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  published: boolean("published").notNull().default(true),
  showInNav: boolean("show_in_nav").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ── 设置表 ────────────────────────────────── */
export const pgSettings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/* ── 评论表 ──────────────────────────────── */
export const pgComments = pgTable(
  "comments",
  {
    id: serial("id").primaryKey(),
    postId: integer("post_id")
      .notNull()
      .references(() => pgPosts.id, { onDelete: "cascade" }),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email").notNull().default(""),
    content: text("content").notNull(),
    approved: boolean("approved").notNull().default(false),
    parentId: integer("parent_id").references((): AnyPgColumn => pgComments.id, { onDelete: "cascade" }),
    isAdmin: boolean("is_admin").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    postIdIdx: index("pg_comments_post_id_idx").on(table.postId),
    parentIdIdx: index("pg_comments_parent_id_idx").on(table.parentId),
  })
);

/* ── 留言板表 ──────────────────────────────── */
export const pgGuestbookMessages = pgTable(
  "guestbook_messages",
  {
    id: serial("id").primaryKey(),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email").notNull().default(""),
    content: text("content").notNull(),
    approved: boolean("approved").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    approvedIdx: index("pg_guestbook_messages_approved_idx").on(table.approved, table.id),
  })
);

/* ── 碎碎念表（/notes · /now）──────────────── */
export const pgNotes = pgTable(
  "notes",
  {
    id: serial("id").primaryKey(),
    content: text("content").notNull(),
    mediaUrls: text("media_urls").notNull().default("[]"),
    linkUrl: text("link_url").notNull().default(""),
    linkTitle: text("link_title").notNull().default(""),
    tags: text("tags").notNull().default("[]"),
    pinned: boolean("pinned").notNull().default(false),
    published: boolean("published").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    publishedPinnedCreatedIdx: index("pg_notes_published_pinned_created_idx").on(
      table.published,
      table.pinned,
      table.id,
    ),
  })
);

/* ── 友链表 ──────────────────────────────── */
export const pgFriendLinks = pgTable(
  "friend_links",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    avatarUrl: text("avatar_url").notNull().default(""),
    ownerName: text("owner_name").notNull().default(""),
    ownerEmail: text("owner_email").notNull().default(""),
    status: text("status").notNull().default("pending"),
    source: text("source").notNull().default("manual"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    feedUrl: text("feed_url").notNull().default(""),
    feedEnabled: boolean("feed_enabled").notNull().default(false),
    feedLastFetchedAt: timestamp("feed_last_fetched_at", { withTimezone: true }),
    feedLastError: text("feed_last_error").notNull().default(""),
    feedEtag: text("feed_etag").notNull().default(""),
    feedLastModified: text("feed_last_modified").notNull().default(""),
  },
  (table) => ({
    urlIdx: uniqueIndex("pg_friend_links_url_idx").on(table.url),
    statusIdx: index("pg_friend_links_status_idx").on(table.status),
  })
);

/* ── 友链 RSS 聚合条目表 ───────────────────── */
export const pgFriendFeedItems = pgTable(
  "friend_feed_items",
  {
    id: serial("id").primaryKey(),
    friendId: integer("friend_id")
      .notNull()
      .references(() => pgFriendLinks.id, { onDelete: "cascade" }),
    itemGuid: text("item_guid").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    summary: text("summary").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    guidIdx: uniqueIndex("pg_friend_feed_items_guid_idx").on(table.friendId, table.itemGuid),
    publishedIdx: index("pg_friend_feed_items_published_idx").on(table.publishedAt),
  })
);

/* ── 表情反应表 ────────────────────────────── */
export const pgReactions = pgTable("reactions", {
  id: serial("id").primaryKey(),
  postSlug: text("post_slug")
    .notNull()
    .references(() => pgPosts.slug, { onDelete: "cascade" }),
  type: text("type").notNull(),
  ipHash: text("ip_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniq: uniqueIndex("pg_reactions_post_type_ip_idx").on(table.postSlug, table.type, table.ipHash)
}));

/* ── 访客记录表 ────────────────────────────── */
export const pgVisits = pgTable(
  "visits",
  {
    id: serial("id").primaryKey(),
    path: text("path").notNull(),
    country: text("country").notNull().default("XX"),
    refererDomain: text("referer_domain").notNull().default(""),
    deviceType: text("device_type").notNull().default("desktop"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pathIdx: index("pg_visits_path_idx").on(table.path),
    createdAtIdx: index("pg_visits_created_at_idx").on(table.createdAt),
  })
);

/* ── 文章版本历史表 ────────────────────────── */
export const pgPostVersions = pgTable("post_versions", {
  id: serial("id").primaryKey(),
  postId: integer("post_id")
    .notNull()
    .references(() => pgPosts.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  excerpt: text("excerpt").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  postCreatedIdx: index("pg_post_versions_post_created_idx").on(table.postId, table.createdAt),
}));

/* ── 内容风化巡检表（P3.1）────────────────── */
export const pgAuditRuns = pgTable("audit_runs", {
  id: serial("id").primaryKey(),
  trigger: text("trigger").notNull().default("manual"),
  status: text("status").notNull().default("completed"),
  totalPosts: integer("total_posts").notNull().default(0),
  checkedUrls: integer("checked_urls").notNull().default(0),
  brokenCount: integer("broken_count").notNull().default(0),
  reviewCount: integer("review_count").notNull().default(0),
  staleCount: integer("stale_count").notNull().default(0),
  summaryJson: text("summary_json").notNull().default("{}"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => ({
  startedIdx: index("pg_audit_runs_started_idx").on(table.startedAt, table.id),
}));

export const pgAuditIssues = pgTable("audit_issues", {
  id: serial("id").primaryKey(),
  runId: integer("run_id")
    .notNull()
    .references(() => pgAuditRuns.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  postSlug: text("post_slug").notNull(),
  postTitle: text("post_title").notNull().default(""),
  target: text("target").notNull(),
  statusCode: integer("status_code"),
  detail: text("detail").notNull().default(""),
  ignored: boolean("ignored").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  runIdx: index("pg_audit_issues_run_idx").on(table.runId, table.ignored, table.id),
}));

/* ── 邮件订阅与推送记录（P2.4）──────────────── */
export const pgSubscribers = pgTable("subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  status: text("status").notNull().default("pending"),
  tokenHash: text("token_hash").notNull().default(""),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  statusIdx: index("pg_subscribers_status_idx").on(table.status, table.id),
  tokenHashIdx: index("pg_subscribers_token_hash_idx").on(table.tokenHash),
}));

export const pgPostNewsletterDispatches = pgTable("post_newsletter_dispatches", {
  id: serial("id").primaryKey(),
  postId: integer("post_id")
    .notNull()
    .references(() => pgPosts.id, { onDelete: "cascade" }),
  postSlug: text("post_slug").notNull(),
  postTitle: text("post_title").notNull().default(""),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  postIdx: uniqueIndex("pg_post_newsletter_dispatches_post_idx").on(table.postId),
  sentIdx: index("pg_post_newsletter_dispatches_sent_idx").on(table.sentAt, table.id),
}));

/* ── IndieWeb Webmention（P2.5）────────────── */
export const pgWebmentions = pgTable("webmentions", {
  id: serial("id").primaryKey(),
  postSlug: text("post_slug")
    .notNull()
    .references(() => pgPosts.slug, { onDelete: "cascade" }),
  sourceUrl: text("source_url").notNull(),
  targetUrl: text("target_url").notNull(),
  sourceTitle: text("source_title").notNull().default(""),
  authorName: text("author_name").notNull().default(""),
  excerpt: text("excerpt").notNull().default(""),
  status: text("status").notNull().default("pending"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  sourceTargetIdx: uniqueIndex("pg_webmentions_source_target_idx").on(table.sourceUrl, table.targetUrl),
  postStatusIdx: index("pg_webmentions_post_status_idx").on(table.postSlug, table.status, table.id),
}));

export const pgWebmentionOutbox = pgTable("webmention_outbox", {
  id: serial("id").primaryKey(),
  postSlug: text("post_slug")
    .notNull()
    .references(() => pgPosts.slug, { onDelete: "cascade" }),
  targetUrl: text("target_url").notNull(),
  endpointUrl: text("endpoint_url").notNull().default(""),
  status: text("status").notNull().default("sent"),
  httpStatus: integer("http_status"),
  detail: text("detail").notNull().default(""),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  postTargetIdx: uniqueIndex("pg_webmention_outbox_post_target_idx").on(table.postSlug, table.targetUrl),
  sentIdx: index("pg_webmention_outbox_sent_idx").on(table.sentAt, table.id),
}));

/* ── 双向链接索引表（P2.2）──────────────────── */
export const pgPostLinks = pgTable("post_links", {
  id: serial("id").primaryKey(),
  sourcePostId: integer("source_post_id")
    .notNull()
    .references(() => pgPosts.id, { onDelete: "cascade" }),
  targetSlug: text("target_slug").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  sourceTargetIdx: uniqueIndex("pg_post_links_source_target_idx").on(table.sourcePostId, table.targetSlug),
  targetSlugIdx: index("pg_post_links_target_slug_idx").on(table.targetSlug),
}));
