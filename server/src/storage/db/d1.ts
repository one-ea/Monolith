/* ──────────────────────────────────────────────
   D1 适配器 — Cloudflare D1 (SQLite) 实现
   通过 Drizzle ORM 操作，复用现有 schema
   ────────────────────────────────────────────── */

import { drizzle } from "drizzle-orm/d1";
import { and, eq, desc, inArray, lt, sql, type SQLWrapper } from "drizzle-orm";
import { posts, tags, postTags, pages, comments, guestbookMessages, notes, friendLinks, friendFeedItems, reactions, visits, postVersions, contentLocks, unlockAttempts, auditRuns, auditIssues, subscribers, postNewsletterDispatches, webmentions, webmentionOutbox, postLinks } from "../../db/schema";
import type {
  IDatabase, Post, PostSummary, Tag, Page, PageSummary,
  CreatePostInput, UpdatePostInput, UpsertPageInput,
  BackupData, ImportResult, ViewStats, Comment, CreateCommentInput, GuestbookMessage, CreateGuestbookMessageInput, Note, CreateNoteInput, UpdateNoteInput, FriendLink, FriendFeedItem, UpsertFriendFeedItemInput, CreateFriendLinkInput, UpdateFriendLinkInput, PostVersion,
  ContentLock, ContentLockKind, PostAccess, PostLock,
  AuditIssue, AuditIssueType, AuditRun, AuditRunStatus, AuditRunWithIssues, AuditTrigger, CreateAuditRunInput,
  Subscriber, SubscriberStatus, NewsletterDispatch, UpsertNewsletterDispatchInput,
  Webmention, WebmentionStatus, UpsertWebmentionInput, WebmentionOutboxItem, WebmentionOutboxStatus, UpsertWebmentionOutboxInput,
  PostLinkRow,
} from "../interfaces";
import { normalizeCardHeight, normalizeCardWidth } from "./card-layout";
import { buildSearchSnippet, escapeLikePattern } from "./search-snippet";

type DrizzleD1 = ReturnType<typeof drizzle>;

export class D1Adapter implements IDatabase {
  private db: DrizzleD1;
  private autoSchemaMigration: boolean;
  private schemaReady: Promise<void> | null = null;

  constructor(d1: D1Database, options?: { autoSchemaMigration?: boolean }) {
    this.db = drizzle(d1);
    this.autoSchemaMigration = options?.autoSchemaMigration ?? true;
  }

  /**
   * 确保数据库 schema 完整（动态补全所有后添加的列和表）
   * 在工厂创建实例后立即调用
   */
  async ensureSchema(): Promise<void> {
    if (!this.schemaReady) {
      this.schemaReady = (async () => {
        await this.ensureViewCountColumn();
        await this.ensurePinnedColumn();
        await this.ensureSettingsTable();
        await this.ensurePagesTable();
        await this.ensureCommentsTable();
        await this.ensurePostVersionsTable();
        await this.ensureGuestbookMessagesTable();
        await this.ensureNotesTable();
        await this.ensureFriendLinksTable();
        await this.ensureSeriesColumns();
        await this.ensureReactionsTable();
        await this.ensureVisitsTable();
        await this.ensureCategoryColumn();
        await this.ensureCoverImageColumn();
        await this.ensureCardLayoutColumns();
        await this.ensureAccessTables();
        await this.ensureAuditTables();
        await this.ensureNewsletterTables();
        await this.ensureWebmentionTables();
        await this.ensurePostLinksTable();
      })();
    }
    await this.schemaReady;
  }

  async ensureSchemaBaseline(): Promise<void> {
    const requiredTableColumns: Record<string, string[]> = {
      posts: [
        "id",
        "slug",
        "title",
        "content",
        "excerpt",
        "cover_color",
        "published",
        "listed",
        "created_at",
        "updated_at",
        "view_count",
        "pinned",
        "publish_at",
        "series_slug",
        "series_order",
        "category",
        "cover_image",
        "card_width",
        "card_height",
      ],
      settings: ["key", "value"],
      pages: ["id", "slug", "title", "content", "sort_order", "published", "show_in_nav", "created_at", "updated_at"],
      comments: ["id", "post_id", "author_name", "author_email", "content", "approved", "parent_id", "is_admin", "created_at"],
      guestbook_messages: ["id", "author_name", "author_email", "content", "approved", "created_at"],
      notes: ["id", "content", "media_urls", "link_url", "link_title", "tags", "pinned", "published", "created_at", "updated_at"],
      friend_links: [
        "id", "name", "url", "description", "avatar_url", "owner_name", "owner_email",
        "status", "source", "sort_order", "created_at", "updated_at", "reviewed_at",
        "feed_url", "feed_enabled", "feed_last_fetched_at", "feed_last_error", "feed_etag", "feed_last_modified",
      ],
      friend_feed_items: ["id", "friend_id", "item_guid", "title", "url", "summary", "published_at", "fetched_at"],
      post_versions: ["id", "post_id", "title", "content", "excerpt", "created_at"],
      reactions: ["id", "post_slug", "type", "ip_hash", "created_at"],
      visits: ["id", "path", "country", "referer_domain", "device_type", "created_at"],
      content_locks: ["kind", "name", "password_hash", "created_at", "updated_at"],
      unlock_attempts: ["key", "window_start", "count", "updated_at"],
      audit_runs: [
        "id", "trigger", "status", "total_posts", "checked_urls",
        "broken_count", "review_count", "stale_count", "summary_json", "started_at", "finished_at",
      ],
      audit_issues: [
        "id", "run_id", "type", "post_slug", "post_title",
        "target", "status_code", "detail", "ignored", "created_at",
      ],
      subscribers: [
        "id", "email", "status", "token_hash", "confirmed_at", "unsubscribed_at", "created_at",
      ],
      post_newsletter_dispatches: [
        "id", "post_id", "post_slug", "post_title", "sent_count", "failed_count", "sent_at",
      ],
      webmentions: [
        "id", "post_slug", "source_url", "target_url", "source_title",
        "author_name", "excerpt", "status", "verified_at", "created_at",
      ],
      webmention_outbox: [
        "id", "post_slug", "target_url", "endpoint_url", "status",
        "http_status", "detail", "sent_at",
      ],
      post_links: ["id", "source_post_id", "target_slug", "created_at"],
    };
    const missingTables: string[] = [];
    const missingColumns: string[] = [];

    for (const table of Object.keys(requiredTableColumns)) {
      const result = await this.db.run(
        sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ${table}`
      );
      if (!result.results?.length) {
        missingTables.push(table);
        continue;
      }

      const columns = await this.getTableColumnSet(table);
      for (const column of requiredTableColumns[table]) {
        if (!columns.has(column)) missingColumns.push(`${table}.${column}`);
      }
    }

    if (missingTables.length > 0) {
      throw new Error(`D1 schema 未就绪，缺少表：${missingTables.join(", ")}。请先运行 npm run db:migrate:local（本地）或远程迁移。`);
    }

    if (missingColumns.length > 0) {
      throw new Error(`D1 schema 未就绪，缺少列：${missingColumns.join(", ")}。请先运行 npm run db:reconcile（本地）或 npm run db:reconcile:d1:remote（远程）。`);
    }
  }

  /* ── 内部辅助 ─────────────────── */

  private async getTableColumnSet(table: string): Promise<Set<string>> {
    const result = await this.db.run(sql`SELECT name FROM pragma_table_info(${table})`);
    type Row = { name?: string };
    return new Set(((result.results as Row[] | undefined) || []).map((row) => row.name).filter((name): name is string => Boolean(name)));
  }

  private async getPostTags(postId: number): Promise<string[]> {
    const rows = await this.db
      .select({ name: tags.name })
      .from(postTags)
      .innerJoin(tags, eq(postTags.tagId, tags.id))
      .where(eq(postTags.postId, postId));
    return rows.map((r) => r.name);
  }

  private async getPostTagsMap(postIds: number[]): Promise<Map<number, string[]>> {
    const tagMap = new Map<number, string[]>();
    if (postIds.length === 0) return tagMap;

    const rows = await this.db
      .select({ postId: postTags.postId, name: tags.name })
      .from(postTags)
      .innerJoin(tags, eq(postTags.tagId, tags.id))
      .where(inArray(postTags.postId, postIds));

    for (const row of rows) {
      const list = tagMap.get(row.postId) || [];
      list.push(row.name);
      tagMap.set(row.postId, list);
    }

    return tagMap;
  }

  /**
   * 公开列表/搜索/feed 的统一可见性谓词：
   * 已发布 + 已到发布时间 + 没有命中 post/tag/category/series 任一把锁。
   */
  private publicPostFilter(ignoreSeriesLock = false) {
    const seriesCondition = ignoreSeriesLock
      ? sql`false`
      : sql`(cl.kind = 'series' AND cl.name = ${posts.seriesSlug} AND ${posts.seriesSlug} IS NOT NULL)`;
    return sql`(
      ${posts.published} = 1
      AND ${posts.listed} = 1
      AND (${posts.publishAt} IS NULL OR datetime(${posts.publishAt}) <= datetime('now'))
      AND NOT EXISTS (
        SELECT 1 FROM content_locks cl
        WHERE (cl.kind = 'post' AND cl.name = ${posts.slug})
          OR (cl.kind = 'category' AND cl.name = ${posts.category} AND ${posts.category} != '')
          OR ${seriesCondition}
          OR (cl.kind = 'tag' AND cl.name IN (
            SELECT t.name FROM post_tags pt
            INNER JOIN tags t ON t.id = pt.tag_id
            WHERE pt.post_id = ${posts.id}
          ))
      )
    )`;
  }

  private async syncPostTags(postId: number, tagNames: string[]): Promise<void> {
    // 清除旧关联
    await this.db.delete(postTags).where(eq(postTags.postId, postId));
    // 建立新关联
    for (const tagName of tagNames) {
      await this.db.insert(tags).values({ name: tagName }).onConflictDoNothing();
      const [tag] = await this.db
        .select()
        .from(tags)
        .where(eq(tags.name, tagName))
        .limit(1);
      if (tag) {
        await this.db
          .insert(postTags)
          .values({ postId, tagId: tag.id })
          .onConflictDoNothing();
      }
    }
  }

  private async ensureSettingsTable(): Promise<void> {
    await this.db.run(
      sql`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`
    );
  }

  private async ensureViewCountColumn(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0`);
    } catch {
      /* 字段已存在，忽略 */
    }
  }

  private async ensurePinnedColumn(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`);
    } catch {
      /* 字段已存在，忽略 */
    }
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN publish_at TEXT`);
    } catch {
      /* 字段已存在，忽略 */
    }
  }

  private async ensureSeriesColumns(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN series_slug TEXT`);
    } catch { /* 已存在 */ }
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN series_order INTEGER NOT NULL DEFAULT 0`);
    } catch { /* 已存在 */ }
  }

  private async ensureCategoryColumn(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN category TEXT DEFAULT ''`);
    } catch { /* 已存在 */ }
  }

  private async ensureCoverImageColumn(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN cover_image TEXT DEFAULT ''`);
    } catch { /* 已存在 */ }
  }

  private async ensureCardLayoutColumns(): Promise<void> {
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN card_width INTEGER NOT NULL DEFAULT 100`);
    } catch { /* 已存在 */ }
    try {
      await this.db.run(sql`ALTER TABLE posts ADD COLUMN card_height INTEGER NOT NULL DEFAULT 220`);
    } catch { /* 已存在 */ }
  }

  private async ensureAccessTables(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS content_locks (
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (kind, name)
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS content_locks_kind_idx ON content_locks(kind)`);
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS unlock_attempts (
      key TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (key, window_start)
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS unlock_attempts_window_idx ON unlock_attempts(window_start)`);
  }

  private async ensurePagesTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      published INTEGER NOT NULL DEFAULT 1,
      show_in_nav INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
  }

  private commentsTableEnsured = false;

  private async ensureCommentsTable(): Promise<void> {
    if (this.commentsTableEnsured) return;
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      approved INTEGER NOT NULL DEFAULT 0,
      parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    // 历史库补列：先查表结构再按需补齐，避免每次请求都跑必然失败的 ALTER；
    // try/catch 兜底并发首跑的 duplicate column 竞态（适配器每请求新建实例）
    const columns = await this.getTableColumnSet("comments");
    if (!columns.has("parent_id")) {
      try { await this.db.run(sql`ALTER TABLE comments ADD COLUMN parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE`); } catch { /* 并发补列竞态，忽略 */ }
    }
    if (!columns.has("is_admin")) {
      try { await this.db.run(sql`ALTER TABLE comments ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0`); } catch { /* 并发补列竞态，忽略 */ }
    }
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS comments_post_id_idx ON comments(post_id)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS comments_parent_id_idx ON comments(parent_id)`);
    this.commentsTableEnsured = true;
  }

  private async ensurePostVersionsTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS post_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      excerpt TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS post_versions_post_id_idx ON post_versions(post_id)`);
  }

  private async ensureGuestbookMessagesTable(): Promise<void> {    await this.db.run(sql`CREATE TABLE IF NOT EXISTS guestbook_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      approved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS guestbook_messages_approved_idx ON guestbook_messages(approved, id DESC)`);
  }

  private async ensureNotesTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      media_urls TEXT NOT NULL DEFAULT '[]',
      link_url TEXT NOT NULL DEFAULT '',
      link_title TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS notes_published_pinned_created_idx ON notes(published, pinned, id DESC)`);
  }

  private async ensureFriendLinksTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS friend_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      owner_name TEXT NOT NULL DEFAULT '',
      owner_email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      source TEXT NOT NULL DEFAULT 'manual',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT,
      feed_url TEXT NOT NULL DEFAULT '',
      feed_enabled INTEGER NOT NULL DEFAULT 0,
      feed_last_fetched_at TEXT,
      feed_last_error TEXT NOT NULL DEFAULT '',
      feed_etag TEXT NOT NULL DEFAULT '',
      feed_last_modified TEXT NOT NULL DEFAULT ''
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS friend_links_status_idx ON friend_links(status)`);
    const columns = await this.getTableColumnSet("friend_links");
    if (!columns.has("feed_url")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_url TEXT NOT NULL DEFAULT ''`); } catch { /* 并发补列竞态忽略 */ } }
    if (!columns.has("feed_enabled")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_enabled INTEGER NOT NULL DEFAULT 0`); } catch { /* 并发补列竞态忽略 */ } }
    if (!columns.has("feed_last_fetched_at")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_last_fetched_at TEXT`); } catch { /* 并发补列竞态忽略 */ } }
    if (!columns.has("feed_last_error")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_last_error TEXT NOT NULL DEFAULT ''`); } catch { /* 并发补列竞态忽略 */ } }
    if (!columns.has("feed_etag")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_etag TEXT NOT NULL DEFAULT ''`); } catch { /* 并发补列竞态忽略 */ } }
    if (!columns.has("feed_last_modified")) { try { await this.db.run(sql`ALTER TABLE friend_links ADD COLUMN feed_last_modified TEXT NOT NULL DEFAULT ''`); } catch { /* 并发补列竞态忽略 */ } }
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS friend_feed_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_id INTEGER NOT NULL REFERENCES friend_links(id) ON DELETE CASCADE,
      item_guid TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS friend_feed_items_guid_idx ON friend_feed_items(friend_id, item_guid)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS friend_feed_items_published_idx ON friend_feed_items(published_at DESC)`);
  }

  /* ── 文章 ─────────────────────── */

  async getPublishedPosts(): Promise<PostSummary[]> {
    const allPosts = await this.db
      .select({
        id: posts.id,
        slug: posts.slug,
        title: posts.title,
        excerpt: posts.excerpt,
        coverColor: posts.coverColor,
        coverImage: posts.coverImage,
        cardWidth: posts.cardWidth,
        cardHeight: posts.cardHeight,
        createdAt: posts.createdAt,
        pinned: posts.pinned,
        publishAt: posts.publishAt,
        seriesSlug: posts.seriesSlug,
        category: posts.category,
      })
      .from(posts)
      .where(this.publicPostFilter())
      .orderBy(desc(posts.pinned), desc(posts.createdAt));

    const tagMap = await this.getPostTagsMap(allPosts.map((post) => post.id));

    return allPosts.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt || "",
      coverColor: post.coverColor || "",
      coverImage: post.coverImage || "",
      cardWidth: normalizeCardWidth(post.cardWidth),
      cardHeight: normalizeCardHeight(post.cardHeight),
      createdAt: post.createdAt,
      tags: tagMap.get(post.id) || [],
      pinned: post.pinned,
      publishAt: post.publishAt,
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
    }));
  }

  async getAllPosts(): Promise<(Post & { tags: string[] })[]> {
    const allPosts = await this.db
      .select()
      .from(posts)
      .orderBy(desc(posts.createdAt));

    const tagMap = await this.getPostTagsMap(allPosts.map((post) => post.id));
    const lockedSlugs = new Set(
      (await this.db
        .select({ name: contentLocks.name })
        .from(contentLocks)
        .where(eq(contentLocks.kind, "post"))).map((row) => row.name)
    );

    return allPosts.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title,
      content: post.content,
      excerpt: post.excerpt || "",
      coverColor: post.coverColor || "",
      coverImage: post.coverImage || "",
      cardWidth: normalizeCardWidth(post.cardWidth),
      cardHeight: normalizeCardHeight(post.cardHeight),
      published: post.published,
      listed: post.listed,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      viewCount: post.viewCount ?? 0,
      pinned: post.pinned,
      publishAt: post.publishAt,
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
      seriesOrder: post.seriesOrder ?? 0,
      tags: tagMap.get(post.id) || [],
      hasPassword: lockedSlugs.has(post.slug),
    }));
  }

  async getPostBySlug(slug: string): Promise<(Post & { tags: string[] }) | null> {
    const [post] = await this.db
      .select()
      .from(posts)
      .where(eq(posts.slug, slug))
      .limit(1);

    if (!post) return null;

    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      content: post.content,
      excerpt: post.excerpt || "",
      coverColor: post.coverColor || "",
      coverImage: post.coverImage || "",
      cardWidth: normalizeCardWidth(post.cardWidth),
      cardHeight: normalizeCardHeight(post.cardHeight),
      published: post.published,
      listed: post.listed,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      viewCount: post.viewCount ?? 0,
      pinned: post.pinned,
      publishAt: post.publishAt,
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
      seriesOrder: post.seriesOrder ?? 0,
      tags: await this.getPostTags(post.id),
      hasPassword: (await this.getContentLock("post", slug)) !== null,
    };
  }

  async createPost(data: CreatePostInput): Promise<Post> {
    const [newPost] = await this.db
      .insert(posts)
      .values({
        slug: data.slug,
        title: data.title,
        content: data.content,
        excerpt: data.excerpt || "",
        coverColor: data.coverColor || "from-gray-500/20 to-gray-600/20",
        coverImage: data.coverImage || "",
        cardWidth: normalizeCardWidth(data.cardWidth),
        cardHeight: normalizeCardHeight(data.cardHeight),
        published: data.published ?? true,
        listed: data.listed ?? true,
        pinned: data.pinned ?? false,
        publishAt: data.publishAt || null,
        seriesSlug: data.seriesSlug || null,
        category: data.category || "",
        seriesOrder: data.seriesOrder ?? 0,
      })
      .returning();

    if (data.tags?.length) {
      await this.syncPostTags(newPost.id, data.tags);
    }
    // 新文章显式写入/清除单篇锁，避免复用已删除文章的 slug 时继承孤儿锁。
    await this.setContentLock("post", newPost.slug, data.passwordHash || null);

    return {
      id: newPost.id,
      slug: newPost.slug,
      title: newPost.title,
      content: newPost.content,
      excerpt: newPost.excerpt || "",
      coverColor: newPost.coverColor || "",
      coverImage: newPost.coverImage || "",
      cardWidth: normalizeCardWidth(newPost.cardWidth),
      cardHeight: normalizeCardHeight(newPost.cardHeight),
      published: newPost.published,
      listed: newPost.listed,
      createdAt: newPost.createdAt,
      updatedAt: newPost.updatedAt,
      viewCount: 0,
      pinned: newPost.pinned,
      publishAt: newPost.publishAt,
      seriesSlug: newPost.seriesSlug || null,
      category: newPost.category || "",
      seriesOrder: newPost.seriesOrder ?? 0,
      hasPassword: Boolean(data.passwordHash),
    };
  }

  async updatePost(slug: string, data: UpdatePostInput): Promise<Post | null> {
    const [existing] = await this.db
      .select()
      .from(posts)
      .where(eq(posts.slug, slug))
      .limit(1);

    if (!existing) return null;

    const [updated] = await this.db
      .update(posts)
      .set({
        ...(data.title !== undefined && { title: data.title }),
        ...(data.slug !== undefined && { slug: data.slug }),
        ...(data.content !== undefined && { content: data.content }),
        ...(data.excerpt !== undefined && { excerpt: data.excerpt }),
        ...(data.coverColor !== undefined && { coverColor: data.coverColor }),
        ...(data.coverImage !== undefined && { coverImage: data.coverImage }),
        ...(data.cardWidth !== undefined && { cardWidth: normalizeCardWidth(data.cardWidth) }),
        ...(data.cardHeight !== undefined && { cardHeight: normalizeCardHeight(data.cardHeight) }),
        ...(data.published !== undefined && { published: data.published }),
        ...(data.listed !== undefined && { listed: data.listed }),
        ...(data.pinned !== undefined && { pinned: data.pinned }),
        ...(data.publishAt !== undefined && { publishAt: data.publishAt }),
        ...(data.seriesSlug !== undefined && { seriesSlug: data.seriesSlug }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.seriesOrder !== undefined && { seriesOrder: data.seriesOrder }),
        updatedAt: sql`datetime('now')`,
      })
      .where(eq(posts.id, existing.id))
      .returning();

    if (data.tags !== undefined) {
      await this.syncPostTags(existing.id, data.tags);
    }

    // 单篇锁跟随 slug 迁移；显式传 passwordHash 时覆盖或删除。
    if (data.slug !== undefined && data.slug !== slug) {
      const existingLock = await this.getContentLock("post", slug);
      if (existingLock) {
        await this.setContentLock("post", slug, null);
        await this.setContentLock("post", updated.slug, existingLock.passwordHash);
      }
    }
    if (data.passwordHash !== undefined) {
      await this.setContentLock("post", updated.slug, data.passwordHash);
    }

    const hasPassword = data.passwordHash !== undefined
      ? Boolean(data.passwordHash)
      : (await this.getContentLock("post", updated.slug)) !== null;

    return {
      id: updated.id,
      slug: updated.slug,
      title: updated.title,
      content: updated.content,
      excerpt: updated.excerpt || "",
      coverColor: updated.coverColor || "",
      coverImage: updated.coverImage || "",
      cardWidth: normalizeCardWidth(updated.cardWidth),
      cardHeight: normalizeCardHeight(updated.cardHeight),
      published: updated.published,
      listed: updated.listed,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      viewCount: updated.viewCount ?? 0,
      pinned: updated.pinned,
      publishAt: updated.publishAt,
      seriesSlug: updated.seriesSlug || null,
      category: updated.category || "",
      seriesOrder: updated.seriesOrder ?? 0,
      hasPassword,
    };
  }

  async deletePost(slug: string): Promise<boolean> {
    // 先删文章，成功后再清锁；避免删除失败时把仍存在的文章意外解锁。
    const result = await this.db.delete(posts).where(eq(posts.slug, slug)).returning();
    if (result.length === 0) return false;
    await this.setContentLock("post", slug, null);
    return true;
  }

  async batchOperatePosts(slugs: string[], action: "publish" | "unpublish" | "delete"): Promise<number> {
    if (!slugs || slugs.length === 0) return 0;
    if (action === "delete") {
      const result = await this.db.delete(posts).where(inArray(posts.slug, slugs)).returning();
      const deletedSlugs = result.map((row) => row.slug);
      if (deletedSlugs.length > 0) {
        await this.db
          .delete(contentLocks)
          .where(and(eq(contentLocks.kind, "post"), inArray(contentLocks.name, deletedSlugs)));
      }
      return result.length;
    } else {
      const published = action === "publish";
      const result = await this.db.update(posts)
        .set({ published, updatedAt: new Date().toISOString() })
        .where(inArray(posts.slug, slugs))
        .returning();
      return result.length;
    }
  }

  async publishScheduledPosts(): Promise<number> {
    // D1 类似 Turso
    const result = await this.db
      .update(posts)
      .set({ published: true })
      .where(
        sql`${posts.published} = 0 AND ${posts.publishAt} IS NOT NULL AND datetime(${posts.publishAt}) <= datetime('now')`
      )
      .returning();
    return result.length;
  }

  /* ── 历史版本 ─────────────────────── */

  async getPostVersions(slug: string): Promise<PostVersion[]> {
    const post = await this.db.select({ id: posts.id }).from(posts).where(eq(posts.slug, slug)).get();
    if (!post) return [];
    return this.db.select().from(postVersions).where(eq(postVersions.postId, post.id)).orderBy(desc(postVersions.createdAt));
  }

  async createPostVersion(slug: string): Promise<boolean> {
    const post = await this.db.select().from(posts).where(eq(posts.slug, slug)).get();
    if (!post) return false;
    await this.db.insert(postVersions).values({
      postId: post.id,
      title: post.title,
      content: post.content,
      excerpt: post.excerpt,
    });
    return true;
  }

  async restorePostVersion(slug: string, versionId: number): Promise<Post | null> {
    const post = await this.db.select({ id: posts.id }).from(posts).where(eq(posts.slug, slug)).get();
    if (!post) return null;
    const version = await this.db.select().from(postVersions).where(eq(postVersions.id, versionId)).get();
    if (!version || version.postId !== post.id) return null;

    // 更新当前文章
    await this.db.update(posts).set({
      title: version.title,
      content: version.content,
      excerpt: version.excerpt,
      updatedAt: sql`(datetime('now'))`,
    }).where(eq(posts.id, post.id));

    return this.getPostBySlug(slug) as Promise<Post | null>;
  }

  /* ── 标签 ─────────────────────── */

  async getAllTags(): Promise<Tag[]> {
    const result = await this.db.run(
      sql`SELECT t.id, t.name FROM tags t
          WHERE NOT EXISTS (
            SELECT 1 FROM content_locks cl WHERE cl.kind = 'tag' AND cl.name = t.name
          )
          ORDER BY t.name`
    );
    type Row = { id: number; name: string };
    return ((result.results as Row[] | undefined) || []).map((row) => ({
      id: row.id,
      name: row.name,
    }));
  }

  /* ── 独立页 ───────────────────── */

  async getPublishedPages(): Promise<PageSummary[]> {
    if (this.autoSchemaMigration) await this.ensurePagesTable();
    return this.db
      .select({
        slug: pages.slug,
        title: pages.title,
        showInNav: pages.showInNav,
        sortOrder: pages.sortOrder,
      })
      .from(pages)
      .where(eq(pages.published, true))
      .orderBy(pages.sortOrder);
  }

  async getAllPages(): Promise<Page[]> {
    if (this.autoSchemaMigration) await this.ensurePagesTable();
    const rows = await this.db.select().from(pages).orderBy(pages.sortOrder);
    return rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      content: p.content,
      sortOrder: p.sortOrder,
      published: p.published,
      showInNav: p.showInNav,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));
  }

  async getPageBySlug(slug: string): Promise<Page | null> {
    if (this.autoSchemaMigration) await this.ensurePagesTable();
    const [page] = await this.db.select().from(pages).where(eq(pages.slug, slug));
    if (!page) return null;
    return {
      id: page.id,
      slug: page.slug,
      title: page.title,
      content: page.content,
      sortOrder: page.sortOrder,
      published: page.published,
      showInNav: page.showInNav,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
    };
  }

  async getPublishedPageBySlug(slug: string): Promise<Page | null> {
    const page = await this.getPageBySlug(slug);
    if (!page || !page.published) return null;
    return page;
  }

  async upsertPage(data: UpsertPageInput): Promise<{ action: "created" | "updated" }> {
    if (this.autoSchemaMigration) await this.ensurePagesTable();
    const existing = await this.db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.slug, data.slug));

    if (existing.length > 0) {
      await this.db.update(pages).set({
        title: data.title,
        content: data.content,
        sortOrder: data.sortOrder ?? 0,
        published: data.published ?? true,
        showInNav: data.showInNav ?? false,
        updatedAt: new Date().toISOString(),
      }).where(eq(pages.slug, data.slug));
      return { action: "updated" };
    } else {
      await this.db.insert(pages).values({
        slug: data.slug,
        title: data.title,
        content: data.content,
        sortOrder: data.sortOrder ?? 0,
        published: data.published ?? true,
        showInNav: data.showInNav ?? false,
      });
      return { action: "created" };
    }
  }

  async deletePage(slug: string): Promise<boolean> {
    const result = await this.db.delete(pages).where(eq(pages.slug, slug)).returning();
    return result.length > 0;
  }

  /* ── 设置 ─────────────────────── */

  async getSettings(): Promise<Record<string, string>> {
    try {
      const rows = await this.db.run(sql`SELECT key, value FROM settings`);
      const settings: Record<string, string> = {};
      for (const row of rows.results || []) {
        settings[(row as { key: string }).key] = (row as { value: string }).value;
      }
      return settings;
    } catch {
      await this.ensureSettingsTable();
      return {};
    }
  }

  async getSetting(key: string): Promise<string | null> {
    try {
      const rows = await this.db.run(
        sql`SELECT value FROM settings WHERE key = ${key}`
      );
      const row = rows.results?.[0] as { value: string } | undefined;
      return row?.value ?? null;
    } catch {
      return null;
    }
  }

  async saveSettings(settings: Record<string, string>): Promise<void> {
    if (this.autoSchemaMigration) await this.ensureSettingsTable();
    for (const [key, value] of Object.entries(settings)) {
      await this.db.run(
        sql`INSERT INTO settings (key, value) VALUES (${key}, ${value}) ON CONFLICT(key) DO UPDATE SET value = ${value}`
      );
    }
  }

  /* ── 流量统计 ─────────────────── */

  private async ensureDailyViewsTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS daily_views (date TEXT NOT NULL PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)`);
  }

  async recordDailyView(): Promise<void> {
    try {
      const today = new Date().toISOString().slice(0, 10);
      await this.db.run(
        sql`INSERT INTO daily_views (date, count) VALUES (${today}, 1) ON CONFLICT(date) DO UPDATE SET count = count + 1`
      );
    } catch {
      await this.ensureDailyViewsTable();
      const today = new Date().toISOString().slice(0, 10);
      await this.db.run(
        sql`INSERT INTO daily_views (date, count) VALUES (${today}, 1) ON CONFLICT(date) DO UPDATE SET count = count + 1`
      );
    }
  }

  async getDailyViews(days: number): Promise<{ date: string; count: number }[]> {
    try {
      const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      const rows = await this.db.run(
        sql`SELECT date, count FROM daily_views WHERE date >= ${since} ORDER BY date ASC`
      );
      return (rows.results || []).map((r: any) => ({ date: r.date, count: r.count }));
    } catch {
      await this.ensureDailyViewsTable();
      return [];
    }
  }

  async getTotalViews(): Promise<number> {
    try {
      const rows = await this.db.run(sql`SELECT COALESCE(SUM(count), 0) as total FROM daily_views`);
      return (rows.results?.[0] as any)?.total ?? 0;
    } catch {
      return 0;
    }
  }

  /* ── 备份与恢复 ───────────────── */

  async exportAll(): Promise<BackupData> {
    const allPosts = await this.db.select().from(posts).orderBy(desc(posts.createdAt));
    const allTags = await this.db.select().from(tags);
    const allPostTags = await this.db.select().from(postTags);
    const settings = await this.getSettings();

    return {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      posts: allPosts.map((p) => ({
        ...p,
        excerpt: p.excerpt || "",
        coverColor: p.coverColor || "",
        coverImage: p.coverImage || "",
        cardWidth: normalizeCardWidth(p.cardWidth),
        cardHeight: normalizeCardHeight(p.cardHeight),
        category: p.category || "",
        seriesSlug: p.seriesSlug || null,
        seriesOrder: p.seriesOrder ?? 0,
      })),
      tags: allTags,
      postTags: allPostTags,
      settings,
      meta: {
        postCount: allPosts.length,
        tagCount: allTags.length,
      },
    };
  }

  async importAll(data: {
    posts?: CreatePostInput[];
    tags?: { name: string }[];
    settings?: Record<string, string>;
    mode?: "merge" | "overwrite";
  }): Promise<ImportResult> {
    const mode = data.mode || "merge";
    const imported: ImportResult = { posts: 0, tags: 0, settings: 0 };

    // 恢复标签
    if (data.tags?.length) {
      for (const tag of data.tags) {
        try {
          await this.db.insert(tags).values({ name: tag.name }).onConflictDoNothing();
          imported.tags++;
        } catch { /* 已存在 */ }
      }
    }

    // 恢复文章
    if (data.posts?.length) {
      for (const post of data.posts) {
        const existing = await this.db
          .select({ id: posts.id })
          .from(posts)
          .where(eq(posts.slug, post.slug));

        if (existing.length > 0) {
          if (mode === "overwrite") {
            await this.db.update(posts).set({
              title: post.title,
              content: post.content,
              excerpt: post.excerpt || "",
              coverColor: post.coverColor || "",
              coverImage: post.coverImage || "",
              cardWidth: normalizeCardWidth(post.cardWidth),
              cardHeight: normalizeCardHeight(post.cardHeight),
              published: post.published ?? true,
              listed: post.listed ?? true,
              pinned: post.pinned ?? false,
              publishAt: post.publishAt || null,
              seriesSlug: post.seriesSlug || null,
              category: post.category || "",
              seriesOrder: post.seriesOrder ?? 0,
              updatedAt: new Date().toISOString(),
            }).where(eq(posts.slug, post.slug));
            if (post.tags !== undefined) {
              await this.syncPostTags(existing[0].id, post.tags);
            }
            imported.posts++;
          }
        } else {
          await this.db.insert(posts).values({
            slug: post.slug,
            title: post.title,
            content: post.content,
            excerpt: post.excerpt || "",
            coverColor: post.coverColor || "",
            coverImage: post.coverImage || "",
            cardWidth: normalizeCardWidth(post.cardWidth),
            cardHeight: normalizeCardHeight(post.cardHeight),
            published: post.published ?? true,
            listed: post.listed ?? true,
            pinned: post.pinned ?? false,
            publishAt: post.publishAt || null,
            seriesSlug: post.seriesSlug || null,
            category: post.category || "",
            seriesOrder: post.seriesOrder ?? 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          const [created] = await this.db
            .select({ id: posts.id })
            .from(posts)
            .where(eq(posts.slug, post.slug))
            .limit(1);
          if (created && post.tags !== undefined) {
            await this.syncPostTags(created.id, post.tags);
          }
          imported.posts++;
        }
      }
    }

    // 恢复设置
    if (data.settings && Object.keys(data.settings).length > 0) {
      await this.saveSettings(data.settings);
      imported.settings = Object.keys(data.settings).length;
    }

    return imported;
  }

  /* ── 搜索 ─────────────────────── */

  /** 全文搜索：title / excerpt / content / category / tags。
      个人博客规模（百到千篇）下 LIKE 子串匹配是最合适的选择——中文无需分词，
      行读取按扫描行数计（与正文大小无关），配额成本可忽略。
      排序：标题命中 > 摘要命中 > 时间倒序；正文命中附带 snippet。 */
  async searchPosts(query: string, limit = 20): Promise<PostSummary[]> {
    const needle = query.trim();
    if (!needle) return [];
    const pattern = `%${escapeLikePattern(needle)}%`;
    const like = (column: SQLWrapper) => sql`${column} LIKE ${pattern} ESCAPE '\\'`;

    const rows = await this.db
      .select({
        id: posts.id,
        slug: posts.slug,
        title: posts.title,
        excerpt: posts.excerpt,
        content: posts.content,
        coverColor: posts.coverColor,
        coverImage: posts.coverImage,
        cardWidth: posts.cardWidth,
        cardHeight: posts.cardHeight,
        createdAt: posts.createdAt,
        pinned: posts.pinned,
        publishAt: posts.publishAt,
        seriesSlug: posts.seriesSlug,
        category: posts.category,
      })
      .from(posts)
      .where(
        sql`(
          ${like(posts.title)}
          OR ${like(posts.excerpt)}
          OR ${like(posts.content)}
          OR (${posts.category} != '' AND ${like(posts.category)})
          OR EXISTS (
            SELECT 1 FROM post_tags pt
            INNER JOIN tags t ON t.id = pt.tag_id
            WHERE pt.post_id = ${posts.id} AND t.name LIKE ${pattern} ESCAPE '\\'
          )
        ) AND ${this.publicPostFilter()}`
      )
      .orderBy(
        desc(sql`CASE WHEN ${like(posts.title)} THEN 1 ELSE 0 END`),
        desc(sql`CASE WHEN ${like(posts.excerpt)} THEN 1 ELSE 0 END`),
        desc(posts.createdAt),
      )
      .limit(limit);

    const tagMap = await this.getPostTagsMap(rows.map((post) => post.id));

    return rows.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt || "",
      snippet: buildSearchSnippet(needle, post.content || "") || undefined,
      coverColor: post.coverColor || "",
      coverImage: post.coverImage || "",
      cardWidth: normalizeCardWidth(post.cardWidth),
      cardHeight: normalizeCardHeight(post.cardHeight),
      createdAt: post.createdAt,
      tags: tagMap.get(post.id) || [],
      pinned: post.pinned,
      publishAt: post.publishAt,
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
    }));
  }

  /* ── 阅读统计 ───────────────────── */

  async incrementViewCount(slug: string): Promise<void> {
    if (this.autoSchemaMigration) await this.ensureViewCountColumn();
    await this.db.run(
      sql`UPDATE posts SET view_count = view_count + 1 WHERE slug = ${slug}`
    );
  }

  async getViewStats(topN = 10): Promise<ViewStats> {
    if (this.autoSchemaMigration) await this.ensureViewCountColumn();
    const totalResult = await this.db.run(
      sql`SELECT COALESCE(SUM(view_count), 0) as total FROM posts`
    );
    const totalViews = (totalResult.results?.[0] as { total: number } | undefined)?.total ?? 0;

    const topPosts = await this.db
      .select({
        slug: posts.slug,
        title: posts.title,
        viewCount: posts.viewCount,
      })
      .from(posts)
      .where(eq(posts.published, true))
      .orderBy(desc(posts.viewCount))
      .limit(topN);

    return {
      totalViews,
      topPosts: topPosts.map((p) => ({
        slug: p.slug,
        title: p.title,
        viewCount: p.viewCount ?? 0,
      })),
    };
  }

  /* ── RSS 专用 ─────────────────── */

  async getRecentPublishedPosts(limit: number, options?: { includeContent?: boolean }) {
    const includeContent = options?.includeContent ?? true;
    if (!includeContent) {
      const rows = await this.db
        .select({
          slug: posts.slug,
          title: posts.title,
          excerpt: posts.excerpt,
          createdAt: posts.createdAt,
          updatedAt: posts.updatedAt,
        })
        .from(posts)
        .where(this.publicPostFilter())
        .orderBy(desc(posts.createdAt))
        .limit(limit);

      return rows.map((r) => ({ ...r, excerpt: r.excerpt || "", content: "" }));
    }

    const rows = await this.db
      .select({
        slug: posts.slug,
        title: posts.title,
        excerpt: posts.excerpt,
        content: posts.content,
        createdAt: posts.createdAt,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .where(this.publicPostFilter())
      .orderBy(desc(posts.createdAt))
      .limit(limit);

    return rows.map((r) => ({ ...r, excerpt: r.excerpt || "" }));
  }

  /* ── 评论 ─────────────────── */

  async getApprovedComments(postSlug: string): Promise<Comment[]> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const result = await this.db.run(
      sql`SELECT c.id, c.post_id, c.author_name, c.author_email, c.content, c.approved, c.parent_id, c.is_admin, c.created_at
          FROM comments c
          INNER JOIN posts p ON c.post_id = p.id
          WHERE p.slug = ${postSlug} AND c.approved = 1
          ORDER BY c.created_at ASC`
    );
    type Row = Record<string, unknown>;
    return (result.results as Row[] || []).map((r) => ({
      id: r.id as number,
      postId: r.post_id as number,
      authorName: r.author_name as string,
      authorEmail: r.author_email as string || "",
      content: r.content as string,
      approved: Boolean(r.approved),
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      isAdmin: Boolean(r.is_admin),
      createdAt: r.created_at as string,
    }));
  }

  async addComment(input: CreateCommentInput): Promise<Comment> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    // 查找文章 ID
    const [post] = await this.db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.slug, input.postSlug))
      .limit(1);
    if (!post) throw new Error("文章不存在");
    if (input.parentId != null) {
      const parent = await this.db.run(sql`SELECT id FROM comments WHERE id = ${input.parentId} AND post_id = ${post.id} AND approved = 1 LIMIT 1`);
      if (!parent.results?.[0]) throw new Error("只能回复同一文章中已审核的评论");
    }

    const [newComment] = await this.db
      .insert(comments)
      .values({
        postId: post.id,
        authorName: input.authorName,
        authorEmail: input.authorEmail || "",
        content: input.content,
        approved: Boolean(input.isAdmin),
        parentId: input.parentId ?? null,
        isAdmin: Boolean(input.isAdmin),
      })
      .returning();

    return {
      id: newComment.id,
      postId: newComment.postId,
      authorName: newComment.authorName,
      authorEmail: newComment.authorEmail,
      content: newComment.content,
      approved: newComment.approved,
      parentId: newComment.parentId,
      isAdmin: Boolean(newComment.isAdmin),
      createdAt: newComment.createdAt,
    };
  }

  async addCommentReply(parentId: number, input: Pick<CreateCommentInput, "authorName" | "content">) {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const found = await this.db.run(sql`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${parentId} AND c.approved = 1 LIMIT 1`);
    const row = found.results?.[0] as Record<string, unknown> | undefined;
    if (!row) throw new Error("只能回复同一文章中已审核的评论");
    const [created] = await this.db.insert(comments).values({ postId: Number(row.post_id), authorName: input.authorName, authorEmail: "", content: input.content, approved: true, parentId, isAdmin: true }).returning();
    return {
      reply: { id: created.id, postId: created.postId, authorName: created.authorName, authorEmail: created.authorEmail, content: created.content, approved: created.approved, parentId: created.parentId, isAdmin: true, createdAt: created.createdAt },
      parent: { id: Number(row.id), postId: Number(row.post_id), authorName: String(row.author_name), authorEmail: String(row.author_email || ""), content: String(row.content), approved: Boolean(row.approved), parentId: row.parent_id == null ? null : Number(row.parent_id), isAdmin: Boolean(row.is_admin), createdAt: String(row.created_at), postSlug: String(row.post_slug), postTitle: String(row.post_title) },
    };
  }

  async getCommentById(id: number): Promise<(Comment & { postSlug: string; postTitle: string }) | null> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const result = await this.db.run(sql`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${id} LIMIT 1`);
    const row = result.results?.[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: Number(row.id),
      postId: Number(row.post_id),
      authorName: String(row.author_name),
      authorEmail: String(row.author_email || ""),
      content: String(row.content),
      approved: Boolean(row.approved),
      parentId: row.parent_id == null ? null : Number(row.parent_id),
      isAdmin: Boolean(row.is_admin),
      createdAt: String(row.created_at),
      postSlug: String(row.post_slug),
      postTitle: String(row.post_title),
    };
  }

  async getAllComments(): Promise<(Comment & { postSlug: string; postTitle: string })[]> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const result = await this.db.run(
      sql`SELECT c.id, c.post_id, c.author_name, c.author_email, c.content, c.approved, c.parent_id, c.is_admin, c.created_at,
                 p.slug as post_slug, p.title as post_title
          FROM comments c
          INNER JOIN posts p ON c.post_id = p.id
          ORDER BY c.created_at DESC`
    );
    type JoinRow = Record<string, unknown>;
    return (result.results as JoinRow[] || []).map((r) => ({
      id: r.id as number,
      postId: r.post_id as number,
      authorName: r.author_name as string,
      authorEmail: r.author_email as string || "",
      content: r.content as string,
      approved: Boolean(r.approved),
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      isAdmin: Boolean(r.is_admin),
      createdAt: r.created_at as string,
      postSlug: r.post_slug as string,
      postTitle: r.post_title as string,
    }));
  }

  async approveComment(id: number) {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const result = await this.db.run(sql`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${id} LIMIT 1`);
    const row = result.results?.[0] as Record<string, unknown> | undefined;
    if (!row) return { found: false, becameApproved: false };
    const updated = await this.db.update(comments).set({ approved: true }).where(and(eq(comments.id, id), eq(comments.approved, false))).returning({ id: comments.id });
    const becameApproved = updated.length > 0;
    const toComment = (value: Record<string, unknown>, approved = true) => ({ id: Number(value.id), postId: Number(value.post_id), authorName: String(value.author_name), authorEmail: String(value.author_email || ""), content: String(value.content), approved, parentId: value.parent_id == null ? null : Number(value.parent_id), isAdmin: Boolean(value.is_admin), createdAt: String(value.created_at), postSlug: String(value.post_slug), postTitle: String(value.post_title) });
    let parent;
    if (row.parent_id != null) {
      const parentResult = await this.db.run(sql`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${Number(row.parent_id)} LIMIT 1`);
      const parentRow = parentResult.results?.[0] as Record<string, unknown> | undefined;
      if (parentRow) parent = toComment(parentRow, Boolean(parentRow.approved));
    }
    return { found: true, becameApproved, comment: toComment(row), parent };
  }

  async deleteComment(id: number): Promise<boolean> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    // 先删目标行拿 found 标志（FK 生效时引擎级联清掉后代）；
    // 再用递归 CTE 兜底清理后代，覆盖 PRAGMA foreign_keys 未生效的连接；
    // UNION 去重保证 parent_id 成环的脏数据下递归自然终止
    const result = await this.db
      .delete(comments)
      .where(eq(comments.id, id))
      .returning();
    await this.db.run(sql`WITH RECURSIVE subtree(id) AS (
        SELECT id FROM comments WHERE parent_id = ${id}
        UNION
        SELECT c.id FROM comments c INNER JOIN subtree s ON c.parent_id = s.id
      )
      DELETE FROM comments WHERE id IN (SELECT id FROM subtree)`);
    return result.length > 0;
  }

  async getCommentCount(postSlug: string): Promise<number> {
    if (this.autoSchemaMigration) await this.ensureCommentsTable();
    const result = await this.db.run(
      sql`SELECT COUNT(*) as count FROM comments c
          INNER JOIN posts p ON c.post_id = p.id
          WHERE p.slug = ${postSlug} AND c.approved = 1`
    );
    return (result.results?.[0] as { count: number } | undefined)?.count ?? 0;
  }

  /* ── 留言板 ─────────────────── */

  private toGuestbookMessage(row: typeof guestbookMessages.$inferSelect): GuestbookMessage {
    return {
      id: row.id,
      authorName: row.authorName,
      authorEmail: row.authorEmail,
      content: row.content,
      approved: row.approved,
      createdAt: row.createdAt,
    };
  }

  async getApprovedGuestbookMessages(limit = 21, beforeId?: number): Promise<GuestbookMessage[]> {
    const rows = await this.db
      .select()
      .from(guestbookMessages)
      .where(and(
        eq(guestbookMessages.approved, true),
        beforeId === undefined ? undefined : lt(guestbookMessages.id, beforeId),
      ))
      .orderBy(desc(guestbookMessages.id))
      .limit(limit);
    return rows.map((row) => this.toGuestbookMessage(row));
  }

  async addGuestbookMessage(input: CreateGuestbookMessageInput): Promise<GuestbookMessage> {
    const [created] = await this.db
      .insert(guestbookMessages)
      .values({
        authorName: input.authorName,
        authorEmail: input.authorEmail || "",
        content: input.content,
        approved: false,
      })
      .returning();
    return this.toGuestbookMessage(created);
  }

  async getAllGuestbookMessages(limit = 51, beforeId?: number): Promise<GuestbookMessage[]> {
    const rows = await this.db
      .select()
      .from(guestbookMessages)
      .where(beforeId === undefined ? undefined : lt(guestbookMessages.id, beforeId))
      .orderBy(desc(guestbookMessages.id))
      .limit(limit);
    return rows.map((row) => this.toGuestbookMessage(row));
  }

  async approveGuestbookMessage(id: number): Promise<boolean> {
    const result = await this.db
      .update(guestbookMessages)
      .set({ approved: true })
      .where(eq(guestbookMessages.id, id))
      .returning();
    return result.length > 0;
  }

  async deleteGuestbookMessage(id: number): Promise<boolean> {
    const result = await this.db
      .delete(guestbookMessages)
      .where(eq(guestbookMessages.id, id))
      .returning();
    return result.length > 0;
  }

  /* ── 碎碎念（/notes · /now） ─── */

  private parseStringList(raw: string): string[] {
    try {
      const parsed: unknown = JSON.parse(raw || "[]");
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  }

  private toNote(row: typeof notes.$inferSelect): Note {
    return {
      id: row.id,
      content: row.content,
      mediaUrls: this.parseStringList(row.mediaUrls),
      linkUrl: row.linkUrl,
      linkTitle: row.linkTitle,
      tags: this.parseStringList(row.tags),
      pinned: row.pinned,
      published: row.published,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getPublishedNotes(limit = 31, beforeId?: number): Promise<Note[]> {
    if (this.autoSchemaMigration) await this.ensureNotesTable();
    const rows = await this.db
      .select()
      .from(notes)
      .where(and(
        eq(notes.published, true),
        beforeId === undefined ? undefined : lt(notes.id, beforeId),
      ))
      .orderBy(desc(notes.pinned), desc(notes.id))
      .limit(limit);
    return rows.map((row) => this.toNote(row));
  }

  async getAllNotes(limit = 51, beforeId?: number): Promise<Note[]> {
    if (this.autoSchemaMigration) await this.ensureNotesTable();
    const rows = await this.db
      .select()
      .from(notes)
      .where(beforeId === undefined ? undefined : lt(notes.id, beforeId))
      .orderBy(desc(notes.pinned), desc(notes.id))
      .limit(limit);
    return rows.map((row) => this.toNote(row));
  }

  async createNote(input: CreateNoteInput): Promise<Note> {
    if (this.autoSchemaMigration) await this.ensureNotesTable();
    const [created] = await this.db
      .insert(notes)
      .values({
        content: input.content,
        mediaUrls: JSON.stringify(input.mediaUrls ?? []),
        linkUrl: input.linkUrl ?? "",
        linkTitle: input.linkTitle ?? "",
        tags: JSON.stringify(input.tags ?? []),
        pinned: input.pinned ?? false,
        published: input.published ?? true,
      })
      .returning();
    return this.toNote(created);
  }

  async updateNote(id: number, input: UpdateNoteInput): Promise<Note | null> {
    if (this.autoSchemaMigration) await this.ensureNotesTable();
    const patch: Record<string, unknown> = {
      updatedAt: sql`(datetime('now'))`,
    };
    if (input.content !== undefined) patch.content = input.content;
    if (input.mediaUrls !== undefined) patch.mediaUrls = JSON.stringify(input.mediaUrls);
    if (input.linkUrl !== undefined) patch.linkUrl = input.linkUrl;
    if (input.linkTitle !== undefined) patch.linkTitle = input.linkTitle;
    if (input.tags !== undefined) patch.tags = JSON.stringify(input.tags);
    if (input.pinned !== undefined) patch.pinned = input.pinned;
    if (input.published !== undefined) patch.published = input.published;

    const [updated] = await this.db
      .update(notes)
      .set(patch)
      .where(eq(notes.id, id))
      .returning();
    return updated ? this.toNote(updated) : null;
  }

  async deleteNote(id: number): Promise<boolean> {
    if (this.autoSchemaMigration) await this.ensureNotesTable();
    const result = await this.db
      .delete(notes)
      .where(eq(notes.id, id))
      .returning();
    return result.length > 0;
  }

  /* ── 友链 ─────────────────── */

  private toFriendLink(row: typeof friendLinks.$inferSelect): FriendLink {
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      description: row.description,
      avatarUrl: row.avatarUrl,
      ownerName: row.ownerName,
      ownerEmail: row.ownerEmail,
      status: row.status as FriendLink["status"],
      source: row.source as FriendLink["source"],
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      reviewedAt: row.reviewedAt,
      feedUrl: row.feedUrl,
      feedEnabled: row.feedEnabled,
      feedLastFetchedAt: row.feedLastFetchedAt,
      feedLastError: row.feedLastError,
      feedEtag: row.feedEtag,
      feedLastModified: row.feedLastModified,
    };
  }

  async getApprovedFriendLinks(): Promise<FriendLink[]> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const rows = await this.db
      .select()
      .from(friendLinks)
      .where(eq(friendLinks.status, "approved"))
      .orderBy(friendLinks.sortOrder, friendLinks.name);
    return rows.map((row) => this.toFriendLink(row));
  }

  async getAllFriendLinks(): Promise<FriendLink[]> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const rows = await this.db
      .select()
      .from(friendLinks)
      .orderBy(friendLinks.sortOrder, desc(friendLinks.createdAt));
    return rows.map((row) => this.toFriendLink(row));
  }

  async createFriendLink(input: CreateFriendLinkInput): Promise<FriendLink> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const [created] = await this.db
      .insert(friendLinks)
      .values({
        name: input.name,
        url: input.url,
        description: input.description || "",
        avatarUrl: input.avatarUrl || "",
        ownerName: input.ownerName || "",
        ownerEmail: input.ownerEmail || "",
        status: input.status || "pending",
        source: input.source || "manual",
        sortOrder: input.sortOrder ?? 0,
        feedUrl: input.feedUrl || "",
        feedEnabled: input.feedEnabled ?? false,
        reviewedAt: input.status === "approved" || input.status === "rejected" ? sql`datetime('now')` as never : null,
      })
      .returning();
    return this.toFriendLink(created);
  }

  async updateFriendLink(id: number, input: UpdateFriendLinkInput): Promise<FriendLink | null> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const patch = {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.url !== undefined && { url: input.url }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.avatarUrl !== undefined && { avatarUrl: input.avatarUrl }),
      ...(input.ownerName !== undefined && { ownerName: input.ownerName }),
      ...(input.ownerEmail !== undefined && { ownerEmail: input.ownerEmail }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.source !== undefined && { source: input.source }),
      ...(input.sortOrder !== undefined && { sortOrder: input.sortOrder }),
      ...(input.feedUrl !== undefined && { feedUrl: input.feedUrl }),
      ...(input.feedEnabled !== undefined && { feedEnabled: input.feedEnabled }),
      ...(input.feedLastFetchedAt !== undefined && { feedLastFetchedAt: input.feedLastFetchedAt }),
      ...(input.feedLastError !== undefined && { feedLastError: input.feedLastError }),
      ...(input.feedEtag !== undefined && { feedEtag: input.feedEtag }),
      ...(input.feedLastModified !== undefined && { feedLastModified: input.feedLastModified }),
      ...(input.status === "approved" || input.status === "rejected" ? { reviewedAt: sql`datetime('now')` as never } : {}),
      updatedAt: sql`datetime('now')` as never,
    };
    const [updated] = await this.db.update(friendLinks).set(patch).where(eq(friendLinks.id, id)).returning();
    return updated ? this.toFriendLink(updated) : null;
  }

  async approveFriendLink(id: number): Promise<boolean> {
    return Boolean(await this.updateFriendLink(id, { status: "approved" }));
  }

  async rejectFriendLink(id: number): Promise<boolean> {
    return Boolean(await this.updateFriendLink(id, { status: "rejected" }));
  }

  async deleteFriendLink(id: number): Promise<boolean> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const result = await this.db.delete(friendLinks).where(eq(friendLinks.id, id)).returning();
    return result.length > 0;
  }

  async getFriendFeedItems(limit = 60): Promise<FriendFeedItem[]> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const rows = await this.db
      .select({
        id: friendFeedItems.id,
        friendId: friendFeedItems.friendId,
        friendName: friendLinks.name,
        friendUrl: sql<string>`${friendLinks.url}`.as("friend_url"),
        friendAvatarUrl: friendLinks.avatarUrl,
        guid: friendFeedItems.itemGuid,
        title: friendFeedItems.title,
        url: friendFeedItems.url,
        summary: friendFeedItems.summary,
        publishedAt: friendFeedItems.publishedAt,
        fetchedAt: friendFeedItems.fetchedAt,
      })
      .from(friendFeedItems)
      .innerJoin(friendLinks, eq(friendFeedItems.friendId, friendLinks.id))
      .where(and(eq(friendLinks.status, "approved"), eq(friendLinks.feedEnabled, true)))
      .orderBy(desc(friendFeedItems.publishedAt), desc(friendFeedItems.id))
      .limit(limit);
    return rows;
  }

  async upsertFriendFeedItems(items: UpsertFriendFeedItemInput[]): Promise<number> {
    if (items.length === 0) return 0;
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    let affected = 0;
    for (const item of items) {
      await this.db
        .insert(friendFeedItems)
        .values({
          friendId: item.friendId,
          itemGuid: item.guid,
          title: item.title,
          url: item.url,
          summary: item.summary,
          publishedAt: item.publishedAt,
        })
        .onConflictDoUpdate({
          target: [friendFeedItems.friendId, friendFeedItems.itemGuid],
          set: {
            title: item.title,
            url: item.url,
            summary: item.summary,
            publishedAt: item.publishedAt,
            fetchedAt: sql`(datetime('now'))`,
          },
        });
      affected += 1;
    }
    return affected;
  }

  async getFeedFetchCandidates(limit = 5): Promise<FriendLink[]> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    const rows = await this.db
      .select()
      .from(friendLinks)
      .where(and(
        eq(friendLinks.status, "approved"),
        eq(friendLinks.feedEnabled, true),
        sql`length(trim(${friendLinks.feedUrl})) > 0`,
      ))
      .orderBy(sql`${friendLinks.feedLastFetchedAt} IS NOT NULL`, friendLinks.feedLastFetchedAt)
      .limit(limit);
    return rows.map((row) => this.toFriendLink(row));
  }

  async importFriendLinks(input: CreateFriendLinkInput[]): Promise<number> {
    if (this.autoSchemaMigration) await this.ensureFriendLinksTable();
    let imported = 0;
    for (const item of input) {
      await this.db
        .insert(friendLinks)
        .values({
          name: item.name,
          url: item.url,
          description: item.description || "",
          avatarUrl: item.avatarUrl || "",
          ownerName: item.ownerName || "",
          ownerEmail: item.ownerEmail || "",
          status: item.status || "approved",
          source: item.source || "imported",
          sortOrder: item.sortOrder ?? 0,
          reviewedAt: sql`datetime('now')` as never,
        })
        .onConflictDoNothing()
        .returning()
        .then((rows) => {
          imported += rows.length;
        });
    }
    return imported;
  }

  async getSeriesPosts(seriesSlug: string): Promise<{ slug: string; title: string; seriesOrder: number }[]> {
    const rows = await this.db
      .select({ slug: posts.slug, title: posts.title, seriesOrder: posts.seriesOrder })
      .from(posts)
      .where(sql`${posts.seriesSlug} = ${seriesSlug} AND ${this.publicPostFilter(true)}`)
      .orderBy(posts.seriesOrder);
    return rows.map(r => ({ slug: r.slug, title: r.title, seriesOrder: r.seriesOrder ?? 0 }));
  }

  async getCategories(): Promise<{ name: string; count: number }[]> {
    const result = await this.db.run(
      sql`SELECT category as name, COUNT(*) as count FROM posts
          WHERE ${this.publicPostFilter()}
            AND category != '' AND category IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM content_locks cl WHERE cl.kind = 'category' AND cl.name = posts.category
            )
          GROUP BY category ORDER BY count DESC`
    );
    type Row = Record<string, unknown>;
    return (result.results as Row[] || []).map(r => ({ name: r.name as string, count: r.count as number }));
  }

  /* ── 访问控制 ─────────────────── */

  async getPostAccess(slug: string): Promise<PostAccess | null> {
    const post = await this.getPostBySlug(slug);
    if (!post) return null;

    const rows = await this.db
      .select({
        kind: contentLocks.kind,
        name: contentLocks.name,
        passwordHash: contentLocks.passwordHash,
      })
      .from(contentLocks);

    const tagSet = new Set(post.tags);
    const locks: PostLock[] = [];
    for (const row of rows) {
      const kind = row.kind as ContentLockKind;
      const matches =
        (kind === "post" && row.name === slug)
        || (kind === "tag" && tagSet.has(row.name))
        || (kind === "category" && Boolean(post.category) && row.name === post.category)
        || (kind === "series" && Boolean(post.seriesSlug) && row.name === post.seriesSlug);
      if (matches) locks.push({ kind, key: row.name, passwordHash: row.passwordHash });
    }

    return { post, locks };
  }

  async listContentLocks(): Promise<ContentLock[]> {
    const rows = await this.db
      .select({
        kind: contentLocks.kind,
        name: contentLocks.name,
        createdAt: contentLocks.createdAt,
        updatedAt: contentLocks.updatedAt,
      })
      .from(contentLocks)
      .orderBy(contentLocks.kind, contentLocks.name);
    return rows.map((row) => ({
      kind: row.kind as ContentLockKind,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      hasPassword: true,
    }));
  }

  async getContentLock(kind: ContentLockKind, name: string): Promise<{ passwordHash: string } | null> {
    const [row] = await this.db
      .select({ passwordHash: contentLocks.passwordHash })
      .from(contentLocks)
      .where(and(eq(contentLocks.kind, kind), eq(contentLocks.name, name)))
      .limit(1);
    return row || null;
  }

  async setContentLock(kind: ContentLockKind, name: string, passwordHash: string | null): Promise<void> {
    if (!passwordHash) {
      await this.db
        .delete(contentLocks)
        .where(and(eq(contentLocks.kind, kind), eq(contentLocks.name, name)));
      return;
    }

    await this.db
      .insert(contentLocks)
      .values({ kind, name, passwordHash })
      .onConflictDoUpdate({
        target: [contentLocks.kind, contentLocks.name],
        set: { passwordHash, updatedAt: sql`datetime('now')` },
      });
  }

  async contentGroupExists(kind: ContentLockKind, name: string): Promise<boolean> {
    if (kind === "post") {
      const [row] = await this.db.select({ id: posts.id }).from(posts).where(eq(posts.slug, name)).limit(1);
      return Boolean(row);
    }
    if (kind === "tag") {
      const [row] = await this.db.select({ id: tags.id }).from(tags).where(eq(tags.name, name)).limit(1);
      return Boolean(row);
    }
    if (kind === "category") {
      const [row] = await this.db.select({ id: posts.id }).from(posts).where(eq(posts.category, name)).limit(1);
      return Boolean(row);
    }
    const [row] = await this.db.select({ id: posts.id }).from(posts).where(eq(posts.seriesSlug, name)).limit(1);
    return Boolean(row);
  }

  async getUnlockAttemptCount(key: string, windowStart: number): Promise<number> {
    const [row] = await this.db
      .select({ count: unlockAttempts.count })
      .from(unlockAttempts)
      .where(and(eq(unlockAttempts.key, key), eq(unlockAttempts.windowStart, windowStart)))
      .limit(1);
    return row?.count ?? 0;
  }

  async recordUnlockFailure(key: string, windowStart: number, now: number): Promise<number> {
    const [row] = await this.db
      .insert(unlockAttempts)
      .values({ key, windowStart, count: 1, updatedAt: now })
      .onConflictDoUpdate({
        target: [unlockAttempts.key, unlockAttempts.windowStart],
        set: {
          count: sql`${unlockAttempts.count} + 1`,
          updatedAt: now,
        },
      })
      .returning({ count: unlockAttempts.count });
    return row?.count ?? 1;
  }

  async clearUnlockFailures(key: string, windowStart: number): Promise<void> {
    await this.db
      .delete(unlockAttempts)
      .where(and(eq(unlockAttempts.key, key), eq(unlockAttempts.windowStart, windowStart)));
  }

  async pruneUnlockAttempts(before: number): Promise<void> {
    await this.db.delete(unlockAttempts).where(lt(unlockAttempts.windowStart, before));
  }

  private async ensureReactionsTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_slug TEXT NOT NULL,
      type TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(post_slug, type, ip_hash)
    )`);
  }

  async getReactions(postSlug: string): Promise<Record<string, number>> {
    const rows = await this.db
      .select({ type: reactions.type, count: sql<number>`COUNT(*)` })
      .from(reactions)
      .where(eq(reactions.postSlug, postSlug))
      .groupBy(reactions.type);
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.type] = row.count;
    }
    return result;
  }

  async toggleReaction(postSlug: string, type: string, ipHash: string): Promise<{ action: "added" | "removed" }> {
    if (this.autoSchemaMigration) await this.ensureReactionsTable();
    // 检查是否已存在
    const [existing] = await this.db
      .select()
      .from(reactions)
      .where(sql`${reactions.postSlug} = ${postSlug} AND ${reactions.type} = ${type} AND ${reactions.ipHash} = ${ipHash}`)
      .limit(1);
    if (existing) {
      await this.db.delete(reactions).where(eq(reactions.id, existing.id));
      return { action: "removed" };
    }
    await this.db.insert(reactions).values({ postSlug, type, ipHash });
    return { action: "added" };
  }

  private async ensureVisitsTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'XX',
      referer_domain TEXT NOT NULL DEFAULT '',
      device_type TEXT NOT NULL DEFAULT 'desktop',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS visits_path_idx ON visits(path)`);
  }

  async recordVisit(data: { path: string; country: string; refererDomain: string; deviceType: string }): Promise<void> {
    if (this.autoSchemaMigration) await this.ensureVisitsTable();
    await this.db.insert(visits).values({
      path: data.path,
      country: data.country,
      refererDomain: data.refererDomain,
      deviceType: data.deviceType,
    });
  }

  async getAnalytics(daysInput: number) {
    if (this.autoSchemaMigration) await this.ensureVisitsTable();
    let days = Math.max(0, parseInt(String(daysInput), 10));
    if (isNaN(days)) days = 7;
    const sinceMod = `-${days} days`;

    const byDay = await this.db.run(
      sql`SELECT DATE(created_at) as date, COUNT(*) as count FROM visits WHERE created_at >= datetime('now', ${sinceMod}) GROUP BY DATE(created_at) ORDER BY date`
    );
    const byCountry = await this.db.run(
      sql`SELECT country, COUNT(*) as count FROM visits WHERE created_at >= datetime('now', ${sinceMod}) GROUP BY country ORDER BY count DESC LIMIT 10`
    );
    const byReferer = await this.db.run(
      sql`SELECT referer_domain as referer, COUNT(*) as count FROM visits WHERE created_at >= datetime('now', ${sinceMod}) AND referer_domain != '' GROUP BY referer_domain ORDER BY count DESC LIMIT 10`
    );
    const byDevice = await this.db.run(
      sql`SELECT device_type as device, COUNT(*) as count FROM visits WHERE created_at >= datetime('now', ${sinceMod}) GROUP BY device_type ORDER BY count DESC`
    );
    const byPage = await this.db.run(
      sql`SELECT path, COUNT(*) as count FROM visits WHERE created_at >= datetime('now', ${sinceMod}) GROUP BY path ORDER BY count DESC LIMIT 10`
    );

    type Row = Record<string, unknown>;
    return {
      visitsByDay: (byDay.results as Row[] || []).map(r => ({ date: r.date as string, count: r.count as number })),
      topCountries: (byCountry.results as Row[] || []).map(r => ({ country: r.country as string, count: r.count as number })),
      topReferers: (byReferer.results as Row[] || []).map(r => ({ referer: r.referer as string, count: r.count as number })),
      deviceBreakdown: (byDevice.results as Row[] || []).map(r => ({ device: r.device as string, count: r.count as number })),
      topPages: (byPage.results as Row[] || []).map(r => ({ path: r.path as string, count: r.count as number })),
    };
  }

  /* ── 内容风化巡检（P3.1）───────── */

  private async ensureAuditTables(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS audit_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'completed',
      total_posts INTEGER NOT NULL DEFAULT 0,
      checked_urls INTEGER NOT NULL DEFAULT 0,
      broken_count INTEGER NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      stale_count INTEGER NOT NULL DEFAULT 0,
      summary_json TEXT NOT NULL DEFAULT '{}',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS audit_runs_started_idx ON audit_runs(started_at DESC, id DESC)`);
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS audit_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES audit_runs(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      post_slug TEXT NOT NULL,
      post_title TEXT NOT NULL DEFAULT '',
      target TEXT NOT NULL,
      status_code INTEGER,
      detail TEXT NOT NULL DEFAULT '',
      ignored INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS audit_issues_run_idx ON audit_issues(run_id, ignored, id)`);
  }

  private toAuditRun(row: typeof auditRuns.$inferSelect): AuditRun {
    return {
      id: row.id,
      trigger: (row.trigger === "cron" ? "cron" : "manual") as AuditTrigger,
      status: (row.status === "failed" ? "failed" : "completed") as AuditRunStatus,
      totalPosts: row.totalPosts,
      checkedUrls: row.checkedUrls,
      brokenCount: row.brokenCount,
      reviewCount: row.reviewCount,
      staleCount: row.staleCount,
      summaryJson: row.summaryJson,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt ?? null,
    };
  }

  private toAuditIssue(row: typeof auditIssues.$inferSelect): AuditIssue {
    return {
      id: row.id,
      runId: row.runId,
      type: row.type as AuditIssueType,
      postSlug: row.postSlug,
      postTitle: row.postTitle,
      target: row.target,
      statusCode: row.statusCode ?? null,
      detail: row.detail,
      ignored: Boolean(row.ignored),
      createdAt: row.createdAt,
    };
  }

  async createAuditRun(input: CreateAuditRunInput): Promise<AuditRun> {
    if (this.autoSchemaMigration) await this.ensureAuditTables();
    const nowIso = new Date().toISOString();
    const [created] = await this.db
      .insert(auditRuns)
      .values({
        trigger: input.trigger,
        status: input.status ?? "completed",
        totalPosts: input.totalPosts,
        checkedUrls: input.checkedUrls,
        brokenCount: input.brokenCount,
        reviewCount: input.reviewCount,
        staleCount: input.staleCount,
        summaryJson: input.summaryJson ?? "{}",
        startedAt: input.startedAt ?? nowIso,
        finishedAt: input.finishedAt === undefined ? nowIso : input.finishedAt,
      })
      .returning();

    const issues = input.issues ?? [];
    // D1 单条语句最多 100 个绑定参数；8 列 × 10 行 = 80 参数，留足余量
    for (let i = 0; i < issues.length; i += 10) {
      const chunk = issues.slice(i, i + 10);
      await this.db.insert(auditIssues).values(
        chunk.map((item) => ({
          runId: created.id,
          type: item.type,
          postSlug: item.postSlug,
          postTitle: item.postTitle,
          target: item.target,
          statusCode: item.statusCode ?? null,
          detail: item.detail ?? "",
          ignored: false,
        })),
      );
    }

    const keepLatest = input.keepLatest ?? 10;
    if (keepLatest > 0) {
      const allRunRows = await this.db
        .select({ id: auditRuns.id })
        .from(auditRuns)
        .orderBy(desc(auditRuns.startedAt), desc(auditRuns.id));
      const staleIds = allRunRows.slice(keepLatest).map((row) => row.id);
      if (staleIds.length > 0) {
        await this.db.delete(auditIssues).where(inArray(auditIssues.runId, staleIds));
        await this.db.delete(auditRuns).where(inArray(auditRuns.id, staleIds));
      }
    }

    return this.toAuditRun(created);
  }

  async listAuditRuns(limit = 10): Promise<AuditRun[]> {
    if (this.autoSchemaMigration) await this.ensureAuditTables();
    const safeLimit = Math.max(1, Math.min(50, limit));
    const rows = await this.db
      .select()
      .from(auditRuns)
      .orderBy(desc(auditRuns.startedAt), desc(auditRuns.id))
      .limit(safeLimit);
    return rows.map((row) => this.toAuditRun(row));
  }

  async getAuditRunWithIssues(runId?: number): Promise<AuditRunWithIssues | null> {
    if (this.autoSchemaMigration) await this.ensureAuditTables();
    const runRows = runId !== undefined
      ? await this.db.select().from(auditRuns).where(eq(auditRuns.id, runId)).limit(1)
      : await this.db.select().from(auditRuns).orderBy(desc(auditRuns.startedAt), desc(auditRuns.id)).limit(1);
    const runRow = runRows[0];
    if (!runRow) return null;

    const issueRows = await this.db
      .select()
      .from(auditIssues)
      .where(eq(auditIssues.runId, runRow.id))
      .orderBy(auditIssues.ignored, auditIssues.id);
    return {
      run: this.toAuditRun(runRow),
      issues: issueRows.map((row) => this.toAuditIssue(row)),
    };
  }

  async setAuditIssueIgnored(id: number, ignored: boolean): Promise<AuditIssue | null> {
    if (this.autoSchemaMigration) await this.ensureAuditTables();
    const [updated] = await this.db
      .update(auditIssues)
      .set({ ignored })
      .where(eq(auditIssues.id, id))
      .returning();
    return updated ? this.toAuditIssue(updated) : null;
  }

  /* ── 邮件订阅与推送（P2.4）─────── */

  private async ensureNewsletterTables(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      token_hash TEXT NOT NULL DEFAULT '',
      confirmed_at TEXT,
      unsubscribed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS subscribers_status_idx ON subscribers(status, id DESC)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS subscribers_token_hash_idx ON subscribers(token_hash)`);
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS post_newsletter_dispatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      post_slug TEXT NOT NULL,
      post_title TEXT NOT NULL DEFAULT '',
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS post_newsletter_dispatches_post_idx ON post_newsletter_dispatches(post_id)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS post_newsletter_dispatches_sent_idx ON post_newsletter_dispatches(sent_at DESC, id DESC)`);
  }

  private toSubscriber(row: typeof subscribers.$inferSelect): Subscriber {
    const status: SubscriberStatus = row.status === "active" || row.status === "unsubscribed"
      ? row.status
      : "pending";
    return {
      id: row.id,
      email: row.email,
      status,
      tokenHash: row.tokenHash,
      confirmedAt: row.confirmedAt ?? null,
      unsubscribedAt: row.unsubscribedAt ?? null,
      createdAt: row.createdAt,
    };
  }

  private toNewsletterDispatch(row: typeof postNewsletterDispatches.$inferSelect): NewsletterDispatch {
    return {
      id: row.id,
      postId: row.postId,
      postSlug: row.postSlug,
      postTitle: row.postTitle,
      sentCount: row.sentCount,
      failedCount: row.failedCount,
      sentAt: row.sentAt,
    };
  }

  async getSubscriberByEmail(email: string): Promise<Subscriber | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const rows = await this.db.select().from(subscribers).where(eq(subscribers.email, email)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async getSubscriberById(id: number): Promise<Subscriber | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const rows = await this.db.select().from(subscribers).where(eq(subscribers.id, id)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async getSubscriberByTokenHash(tokenHash: string): Promise<Subscriber | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    if (!tokenHash) return null;
    const rows = await this.db.select().from(subscribers).where(eq(subscribers.tokenHash, tokenHash)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async upsertPendingSubscriber(email: string, tokenHash: string): Promise<Subscriber> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const existing = await this.getSubscriberByEmail(email);
    if (!existing) {
      const [created] = await this.db
        .insert(subscribers)
        .values({
          email,
          status: "pending",
          tokenHash,
          confirmedAt: null,
          unsubscribedAt: null,
        })
        .returning();
      return this.toSubscriber(created);
    }
    if (existing.status === "active") return existing;
    const [updated] = await this.db
      .update(subscribers)
      .set({
        status: "pending",
        tokenHash,
        confirmedAt: null,
        unsubscribedAt: null,
      })
      .where(eq(subscribers.id, existing.id))
      .returning();
    return this.toSubscriber(updated);
  }

  async confirmSubscriber(id: number, confirmedAt: string): Promise<Subscriber | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const [updated] = await this.db
      .update(subscribers)
      .set({
        status: "active",
        confirmedAt,
        unsubscribedAt: null,
        tokenHash: "",
      })
      .where(eq(subscribers.id, id))
      .returning();
    return updated ? this.toSubscriber(updated) : null;
  }

  async unsubscribeSubscriber(id: number, unsubscribedAt: string): Promise<Subscriber | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const [updated] = await this.db
      .update(subscribers)
      .set({
        status: "unsubscribed",
        unsubscribedAt,
        tokenHash: "",
      })
      .where(eq(subscribers.id, id))
      .returning();
    return updated ? this.toSubscriber(updated) : null;
  }

  async listSubscribers(options: { status?: SubscriberStatus; query?: string; limit?: number } = {}): Promise<Subscriber[]> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const safeLimit = Math.max(1, Math.min(500, options.limit ?? 200));
    const conditions: SQLWrapper[] = [];
    if (options.status) {
      conditions.push(eq(subscribers.status, options.status));
    }
    const query = options.query?.trim().toLowerCase() || "";
    if (query) {
      const pattern = `%${escapeLikePattern(query)}%`;
      conditions.push(sql`lower(${subscribers.email}) LIKE ${pattern} ESCAPE '\\'`);
    }
    const rows = conditions.length > 0
      ? await this.db.select().from(subscribers).where(and(...conditions)).orderBy(desc(subscribers.id)).limit(safeLimit)
      : await this.db.select().from(subscribers).orderBy(desc(subscribers.id)).limit(safeLimit);
    return rows.map((row) => this.toSubscriber(row));
  }

  async listActiveSubscribers(): Promise<Subscriber[]> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const rows = await this.db
      .select()
      .from(subscribers)
      .where(eq(subscribers.status, "active"))
      .orderBy(subscribers.id);
    return rows.map((row) => this.toSubscriber(row));
  }

  async deleteSubscriber(id: number): Promise<boolean> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const deleted = await this.db.delete(subscribers).where(eq(subscribers.id, id)).returning({ id: subscribers.id });
    return deleted.length > 0;
  }

  async getNewsletterDispatchByPostId(postId: number): Promise<NewsletterDispatch | null> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const rows = await this.db
      .select()
      .from(postNewsletterDispatches)
      .where(eq(postNewsletterDispatches.postId, postId))
      .limit(1);
    return rows[0] ? this.toNewsletterDispatch(rows[0]) : null;
  }

  async upsertNewsletterDispatch(input: UpsertNewsletterDispatchInput): Promise<NewsletterDispatch> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const sentAt = input.sentAt ?? new Date().toISOString();
    const [row] = await this.db
      .insert(postNewsletterDispatches)
      .values({
        postId: input.postId,
        postSlug: input.postSlug,
        postTitle: input.postTitle,
        sentCount: input.sentCount,
        failedCount: input.failedCount,
        sentAt,
      })
      .onConflictDoUpdate({
        target: postNewsletterDispatches.postId,
        set: {
          postSlug: input.postSlug,
          postTitle: input.postTitle,
          sentCount: input.sentCount,
          failedCount: input.failedCount,
          sentAt,
        },
      })
      .returning();
    return this.toNewsletterDispatch(row);
  }

  async listNewsletterDispatches(limit = 30): Promise<NewsletterDispatch[]> {
    if (this.autoSchemaMigration) await this.ensureNewsletterTables();
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = await this.db
      .select()
      .from(postNewsletterDispatches)
      .orderBy(desc(postNewsletterDispatches.sentAt), desc(postNewsletterDispatches.id))
      .limit(safeLimit);
    return rows.map((row) => this.toNewsletterDispatch(row));
  }

  /* ── IndieWeb Webmention（P2.5）── */

  private async ensureWebmentionTables(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS webmentions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
      source_url TEXT NOT NULL,
      target_url TEXT NOT NULL,
      source_title TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT '',
      excerpt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS webmentions_source_target_idx ON webmentions(source_url, target_url)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS webmentions_post_status_idx ON webmentions(post_slug, status, id DESC)`);
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS webmention_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
      target_url TEXT NOT NULL,
      endpoint_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'sent',
      http_status INTEGER,
      detail TEXT NOT NULL DEFAULT '',
      sent_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS webmention_outbox_post_target_idx ON webmention_outbox(post_slug, target_url)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS webmention_outbox_sent_idx ON webmention_outbox(sent_at DESC, id DESC)`);
  }

  private toWebmention(row: typeof webmentions.$inferSelect): Webmention {
    const status: WebmentionStatus = row.status === "approved" || row.status === "rejected"
      ? row.status
      : "pending";
    return {
      id: row.id,
      postSlug: row.postSlug,
      sourceUrl: row.sourceUrl,
      targetUrl: row.targetUrl,
      sourceTitle: row.sourceTitle,
      authorName: row.authorName,
      excerpt: row.excerpt,
      status,
      verifiedAt: row.verifiedAt ?? null,
      createdAt: row.createdAt,
    };
  }

  private toWebmentionOutbox(row: typeof webmentionOutbox.$inferSelect): WebmentionOutboxItem {
    const status: WebmentionOutboxStatus = row.status === "no_endpoint" || row.status === "failed"
      ? row.status
      : "sent";
    return {
      id: row.id,
      postSlug: row.postSlug,
      targetUrl: row.targetUrl,
      endpointUrl: row.endpointUrl,
      status,
      httpStatus: row.httpStatus ?? null,
      detail: row.detail,
      sentAt: row.sentAt,
    };
  }

  async upsertWebmention(input: UpsertWebmentionInput): Promise<Webmention> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const verifiedAt = input.verifiedAt === undefined ? new Date().toISOString() : input.verifiedAt;
    const existingRows = await this.db
      .select()
      .from(webmentions)
      .where(and(eq(webmentions.sourceUrl, input.sourceUrl), eq(webmentions.targetUrl, input.targetUrl)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      const [created] = await this.db
        .insert(webmentions)
        .values({
          postSlug: input.postSlug,
          sourceUrl: input.sourceUrl,
          targetUrl: input.targetUrl,
          sourceTitle: input.sourceTitle,
          authorName: input.authorName,
          excerpt: input.excerpt,
          status: "pending",
          verifiedAt,
        })
        .returning();
      return this.toWebmention(created);
    }
    const [updated] = await this.db
      .update(webmentions)
      .set({
        postSlug: input.postSlug,
        sourceTitle: input.sourceTitle,
        authorName: input.authorName,
        excerpt: input.excerpt,
        verifiedAt,
      })
      .where(eq(webmentions.id, existing.id))
      .returning();
    return this.toWebmention(updated);
  }

  async getApprovedWebmentions(postSlug: string): Promise<Webmention[]> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const rows = await this.db
      .select()
      .from(webmentions)
      .where(and(eq(webmentions.postSlug, postSlug), eq(webmentions.status, "approved")))
      .orderBy(desc(webmentions.id));
    return rows.map((row) => this.toWebmention(row));
  }

  async listWebmentions(options: { status?: WebmentionStatus; limit?: number } = {}): Promise<Webmention[]> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const safeLimit = Math.max(1, Math.min(300, options.limit ?? 150));
    const rows = options.status
      ? await this.db.select().from(webmentions).where(eq(webmentions.status, options.status)).orderBy(desc(webmentions.id)).limit(safeLimit)
      : await this.db.select().from(webmentions).orderBy(desc(webmentions.id)).limit(safeLimit);
    return rows.map((row) => this.toWebmention(row));
  }

  async updateWebmentionStatus(id: number, status: WebmentionStatus): Promise<Webmention | null> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const [updated] = await this.db
      .update(webmentions)
      .set({ status })
      .where(eq(webmentions.id, id))
      .returning();
    return updated ? this.toWebmention(updated) : null;
  }

  async deleteWebmention(id: number): Promise<boolean> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const deleted = await this.db.delete(webmentions).where(eq(webmentions.id, id)).returning({ id: webmentions.id });
    return deleted.length > 0;
  }

  async upsertWebmentionOutbox(input: UpsertWebmentionOutboxInput): Promise<WebmentionOutboxItem> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const sentAt = input.sentAt ?? new Date().toISOString();
    const [row] = await this.db
      .insert(webmentionOutbox)
      .values({
        postSlug: input.postSlug,
        targetUrl: input.targetUrl,
        endpointUrl: input.endpointUrl,
        status: input.status,
        httpStatus: input.httpStatus ?? null,
        detail: input.detail ?? "",
        sentAt,
      })
      .onConflictDoUpdate({
        target: [webmentionOutbox.postSlug, webmentionOutbox.targetUrl],
        set: {
          endpointUrl: input.endpointUrl,
          status: input.status,
          httpStatus: input.httpStatus ?? null,
          detail: input.detail ?? "",
          sentAt,
        },
      })
      .returning();
    return this.toWebmentionOutbox(row);
  }

  async listWebmentionOutbox(limit = 50): Promise<WebmentionOutboxItem[]> {
    if (this.autoSchemaMigration) await this.ensureWebmentionTables();
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows = await this.db
      .select()
      .from(webmentionOutbox)
      .orderBy(desc(webmentionOutbox.sentAt), desc(webmentionOutbox.id))
      .limit(safeLimit);
    return rows.map((row) => this.toWebmentionOutbox(row));
  }

  /* ── 双向链接索引（P2.2）───────── */

  private async ensurePostLinksTable(): Promise<void> {
    await this.db.run(sql`CREATE TABLE IF NOT EXISTS post_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      target_slug TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await this.db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS post_links_source_target_idx ON post_links(source_post_id, target_slug)`);
    await this.db.run(sql`CREATE INDEX IF NOT EXISTS post_links_target_slug_idx ON post_links(target_slug)`);
  }

  async syncPostLinks(postId: number, targetSlugs: string[]): Promise<void> {
    if (this.autoSchemaMigration) await this.ensurePostLinksTable();
    const unique = Array.from(
      new Set(targetSlugs.map((slug) => slug.trim()).filter((slug) => slug.length > 0 && slug.length <= 160)),
    );
    await this.db.delete(postLinks).where(eq(postLinks.sourcePostId, postId));
    if (unique.length === 0) return;
    await this.db
      .insert(postLinks)
      .values(unique.map((targetSlug) => ({ sourcePostId: postId, targetSlug })))
      .onConflictDoNothing();
  }

  async getAllPostLinks(): Promise<PostLinkRow[]> {
    if (this.autoSchemaMigration) await this.ensurePostLinksTable();
    return this.db
      .select({
        sourcePostId: postLinks.sourcePostId,
        targetSlug: postLinks.targetSlug,
      })
      .from(postLinks);
  }
}
