import { sqliteTable, text, integer, primaryKey, uniqueIndex, index, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

/* ── 文章表 ────────────────────────────────── */
export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  excerpt: text("excerpt").default(""),
  coverColor: text("cover_color").default("from-gray-500/20 to-gray-600/20"),
  coverImage: text("cover_image").default(""),
  cardWidth: integer("card_width").notNull().default(100),
  cardHeight: integer("card_height").notNull().default(220),
  published: integer("published", { mode: "boolean" }).notNull().default(true),
  listed: integer("listed", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  viewCount: integer("view_count").notNull().default(0),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  publishAt: text("publish_at"),
  seriesSlug: text("series_slug"),
  seriesOrder: integer("series_order").notNull().default(0),
  category: text("category").default(""),
}, (table) => ({
  publishedPinnedCreatedIdx: index("posts_published_pinned_created_idx").on(
    table.published,
    table.listed,
    table.pinned,
    table.createdAt,
  ),
}));

/* ── 标签表 ────────────────────────────────── */
export const tags = sqliteTable("tags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
});

/* ── 文章-标签关联表 ──────────────────────── */
export const postTags = sqliteTable(
  "post_tags",
  {
    postId: integer("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.postId, table.tagId] })
  })
);

/* ── 访问控制 ─────────────────────────────── */
// 统一存放文章、标签、分类、系列的访问密码哈希。
// kind = post/tag/category/series；name 为 slug / 标签名 / 分类名 / 系列 slug。
export const contentLocks = sqliteTable(
  "content_locks",
  {
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.kind, table.name] }),
    kindIdx: index("content_locks_kind_idx").on(table.kind),
  })
);

/* ── 解锁失败计数（跨 isolate 的限流兜底） ── */
export const unlockAttempts = sqliteTable(
  "unlock_attempts",
  {
    key: text("key").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.key, table.windowStart] }),
    windowIdx: index("unlock_attempts_window_idx").on(table.windowStart),
  })
);

/* ── 独立页表 ──────────────────────────────── */
export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  published: integer("published", { mode: "boolean" }).notNull().default(true),
  showInNav: integer("show_in_nav", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

/* ── 评论表 ──────────────────────────────── */
export const comments = sqliteTable(
  "comments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email").notNull().default(""),
    content: text("content").notNull(),
    approved: integer("approved", { mode: "boolean" }).notNull().default(false),
    parentId: integer("parent_id").references((): AnySQLiteColumn => comments.id, { onDelete: "cascade" }),
    isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    postIdIdx: index("comments_post_id_idx").on(table.postId),
    parentIdIdx: index("comments_parent_id_idx").on(table.parentId),
  })
);

/* ── 留言板表 ──────────────────────────────── */
export const guestbookMessages = sqliteTable(
  "guestbook_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email").notNull().default(""),
    content: text("content").notNull(),
    approved: integer("approved", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    approvedIdx: index("guestbook_messages_approved_idx").on(table.approved, table.id),
  })
);

/* ── 碎碎念表（/notes · /now）──────────────── */
export const notes = sqliteTable(
  "notes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    content: text("content").notNull(),
    mediaUrls: text("media_urls").notNull().default("[]"),
    linkUrl: text("link_url").notNull().default(""),
    linkTitle: text("link_title").notNull().default(""),
    tags: text("tags").notNull().default("[]"),
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    published: integer("published", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    publishedPinnedCreatedIdx: index("notes_published_pinned_created_idx").on(
      table.published,
      table.pinned,
      table.id,
    ),
  })
);

/* ── 友链表 ──────────────────────────────── */
export const friendLinks = sqliteTable(
  "friend_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    avatarUrl: text("avatar_url").notNull().default(""),
    ownerName: text("owner_name").notNull().default(""),
    ownerEmail: text("owner_email").notNull().default(""),
    status: text("status").notNull().default("pending"),
    source: text("source").notNull().default("manual"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    reviewedAt: text("reviewed_at"),
    feedUrl: text("feed_url").notNull().default(""),
    feedEnabled: integer("feed_enabled", { mode: "boolean" }).notNull().default(false),
    feedLastFetchedAt: text("feed_last_fetched_at"),
    feedLastError: text("feed_last_error").notNull().default(""),
    feedEtag: text("feed_etag").notNull().default(""),
    feedLastModified: text("feed_last_modified").notNull().default(""),
  },
  (table) => ({
    urlIdx: uniqueIndex("friend_links_url_idx").on(table.url),
    statusIdx: index("friend_links_status_idx").on(table.status),
  })
);

/* ── 友链 RSS 聚合条目表 ───────────────────── */
export const friendFeedItems = sqliteTable(
  "friend_feed_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    friendId: integer("friend_id")
      .notNull()
      .references(() => friendLinks.id, { onDelete: "cascade" }),
    itemGuid: text("item_guid").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    summary: text("summary").notNull().default(""),
    publishedAt: text("published_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    fetchedAt: text("fetched_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    guidIdx: uniqueIndex("friend_feed_items_guid_idx").on(table.friendId, table.itemGuid),
    publishedIdx: index("friend_feed_items_published_idx").on(table.publishedAt),
  })
);

/* ── 表情反应表 ────────────────────────────── */
export const reactions = sqliteTable("reactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postSlug: text("post_slug")
    .notNull()
    .references(() => posts.slug, { onDelete: "cascade" }),
  type: text("type").notNull(), // like, heart, celebrate, think
  ipHash: text("ip_hash").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  uniq: uniqueIndex("reactions_post_type_ip_idx").on(table.postSlug, table.type, table.ipHash)
}));

/* ── 访客记录表 ────────────────────────────── */
export const visits = sqliteTable(
  "visits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    path: text("path").notNull(),
    country: text("country").notNull().default("XX"),
    refererDomain: text("referer_domain").notNull().default(""),
    deviceType: text("device_type").notNull().default("desktop"), // desktop, mobile, tablet, bot
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => ({
    pathIdx: index("visits_path_idx").on(table.path),
    createdAtIdx: index("visits_created_at_idx").on(table.createdAt),
  })
);

/* ── 文章版本历史表 ────────────────────────── */
export const postVersions = sqliteTable("post_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  excerpt: text("excerpt").default(""),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  postCreatedIdx: index("post_versions_post_created_idx").on(table.postId, table.createdAt),
}));

/* ── 内容风化巡检表（P3.1）────────────────── */
export const auditRuns = sqliteTable("audit_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trigger: text("trigger").notNull().default("manual"),
  status: text("status").notNull().default("completed"),
  totalPosts: integer("total_posts").notNull().default(0),
  checkedUrls: integer("checked_urls").notNull().default(0),
  brokenCount: integer("broken_count").notNull().default(0),
  reviewCount: integer("review_count").notNull().default(0),
  staleCount: integer("stale_count").notNull().default(0),
  summaryJson: text("summary_json").notNull().default("{}"),
  startedAt: text("started_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  finishedAt: text("finished_at"),
}, (table) => ({
  startedIdx: index("audit_runs_started_idx").on(table.startedAt, table.id),
}));

export const auditIssues = sqliteTable("audit_issues", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: integer("run_id")
    .notNull()
    .references(() => auditRuns.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  postSlug: text("post_slug").notNull(),
  postTitle: text("post_title").notNull().default(""),
  target: text("target").notNull(),
  statusCode: integer("status_code"),
  detail: text("detail").notNull().default(""),
  ignored: integer("ignored", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  runIdx: index("audit_issues_run_idx").on(table.runId, table.ignored, table.id),
}));

/* ── 邮件订阅与推送记录（P2.4）──────────────── */
export const subscribers = sqliteTable("subscribers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  status: text("status").notNull().default("pending"),
  tokenHash: text("token_hash").notNull().default(""),
  confirmedAt: text("confirmed_at"),
  unsubscribedAt: text("unsubscribed_at"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  statusIdx: index("subscribers_status_idx").on(table.status, table.id),
  tokenHashIdx: index("subscribers_token_hash_idx").on(table.tokenHash),
}));

export const postNewsletterDispatches = sqliteTable("post_newsletter_dispatches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  postSlug: text("post_slug").notNull(),
  postTitle: text("post_title").notNull().default(""),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  sentAt: text("sent_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  postIdx: uniqueIndex("post_newsletter_dispatches_post_idx").on(table.postId),
  sentIdx: index("post_newsletter_dispatches_sent_idx").on(table.sentAt, table.id),
}));

/* ── IndieWeb Webmention（P2.5）────────────── */
export const webmentions = sqliteTable("webmentions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postSlug: text("post_slug")
    .notNull()
    .references(() => posts.slug, { onDelete: "cascade" }),
  sourceUrl: text("source_url").notNull(),
  targetUrl: text("target_url").notNull(),
  sourceTitle: text("source_title").notNull().default(""),
  authorName: text("author_name").notNull().default(""),
  excerpt: text("excerpt").notNull().default(""),
  status: text("status").notNull().default("pending"),
  verifiedAt: text("verified_at"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  sourceTargetIdx: uniqueIndex("webmentions_source_target_idx").on(table.sourceUrl, table.targetUrl),
  postStatusIdx: index("webmentions_post_status_idx").on(table.postSlug, table.status, table.id),
}));

export const webmentionOutbox = sqliteTable("webmention_outbox", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postSlug: text("post_slug")
    .notNull()
    .references(() => posts.slug, { onDelete: "cascade" }),
  targetUrl: text("target_url").notNull(),
  endpointUrl: text("endpoint_url").notNull().default(""),
  status: text("status").notNull().default("sent"),
  httpStatus: integer("http_status"),
  detail: text("detail").notNull().default(""),
  sentAt: text("sent_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  postTargetIdx: uniqueIndex("webmention_outbox_post_target_idx").on(table.postSlug, table.targetUrl),
  sentIdx: index("webmention_outbox_sent_idx").on(table.sentAt, table.id),
}));

/* ── 双向链接索引表（P2.2）──────────────────── */
export const postLinks = sqliteTable("post_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourcePostId: integer("source_post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  targetSlug: text("target_slug").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => ({
  sourceTargetIdx: uniqueIndex("post_links_source_target_idx").on(table.sourcePostId, table.targetSlug),
  targetSlugIdx: index("post_links_target_slug_idx").on(table.targetSlug),
}));
