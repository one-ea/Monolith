/* ──────────────────────────────────────────────
   PostgreSQL 适配器
   通过 postgres.js + Drizzle ORM 操作
   支持：Neon / Supabase / 自建 PG / 任何 PostgreSQL
   ────────────────────────────────────────────── */

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { and, eq, desc, inArray, lt, sql } from "drizzle-orm";
import { pgPosts, pgTags, pgPostTags, pgPages, pgSettings, pgComments, pgGuestbookMessages, pgNotes, pgFriendLinks, pgFriendFeedItems, pgPostVersions, pgContentLocks, pgUnlockAttempts, pgAuditRuns, pgAuditIssues, pgSubscribers, pgPostNewsletterDispatches, pgWebmentions, pgWebmentionOutbox, pgPostLinks } from "../../db/schema-pg";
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

type DrizzlePG = ReturnType<typeof drizzle>;

// 每个 isolate 只检查一次：早期版本把毫秒窗口写成 INTEGER，需要一次性升级到 BIGINT。
let pgUnlockAttemptsChecked = false;

export class PostgresAdapter implements IDatabase {
  private db: DrizzlePG;
  private client: ReturnType<typeof postgres>;

  constructor(connectionString: string) {
    // postgres.js 自动支持连接池
    this.client = postgres(connectionString, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
    });
    this.db = drizzle(this.client);
  }

  /* ── 自动建表 ─────────────────── */

  async ensureCoreTables(): Promise<void> {
    await this.client`
      CREATE TABLE IF NOT EXISTS posts (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        excerpt TEXT DEFAULT '',
        cover_color TEXT DEFAULT 'from-gray-500/20 to-gray-600/20',
        cover_image TEXT DEFAULT '',
        card_width INTEGER NOT NULL DEFAULT 100,
        card_height INTEGER NOT NULL DEFAULT 220,
        published BOOLEAN NOT NULL DEFAULT true,
        listed BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        view_count INTEGER NOT NULL DEFAULT 0
      )
    `;
    /* 确保旧表也有对应字段 */
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS series_slug TEXT
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS category TEXT DEFAULT ''
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS series_order INTEGER DEFAULT 0
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover_image TEXT DEFAULT ''
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS card_width INTEGER NOT NULL DEFAULT 100
    `.catch(() => {});
    await this.client`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS card_height INTEGER NOT NULL DEFAULT 220
    `.catch(() => {});
    await this.client`
      CREATE TABLE IF NOT EXISTS tags (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS post_tags (
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, tag_id)
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS content_locks (
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (kind, name)
      )
    `;
    await this.client`
      CREATE INDEX IF NOT EXISTS content_locks_kind_idx ON content_locks(kind)
    `.catch(() => {});
    await this.client`
      CREATE TABLE IF NOT EXISTS unlock_attempts (
        key TEXT NOT NULL,
        window_start BIGINT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (key, window_start)
      )
    `;
    await this.client`
      CREATE INDEX IF NOT EXISTS unlock_attempts_window_idx ON unlock_attempts(window_start)
    `.catch(() => {});
    if (!pgUnlockAttemptsChecked) {
      const rows = await this.client`
        SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'unlock_attempts' AND column_name = 'window_start'
      `;
      if (rows[0]?.data_type === "integer") {
        await this.client`
          ALTER TABLE unlock_attempts
            ALTER COLUMN window_start TYPE BIGINT,
            ALTER COLUMN updated_at TYPE BIGINT
        `;
      }
      pgUnlockAttemptsChecked = true;
    }
    await this.client`
      CREATE TABLE IF NOT EXISTS pages (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        published BOOLEAN NOT NULL DEFAULT true,
        show_in_nav BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS comments (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL,
        author_email TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        approved BOOLEAN NOT NULL DEFAULT false,
        parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE`;
    await this.client`ALTER TABLE comments ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_comments_post_id_idx ON comments(post_id)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_comments_parent_id_idx ON comments(parent_id)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS guestbook_messages (
        id SERIAL PRIMARY KEY,
        author_name TEXT NOT NULL,
        author_email TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        approved BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_guestbook_messages_approved_idx ON guestbook_messages(approved, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS notes (
        id SERIAL PRIMARY KEY,
        content TEXT NOT NULL,
        media_urls TEXT NOT NULL DEFAULT '[]',
        link_url TEXT NOT NULL DEFAULT '',
        link_title TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        pinned BOOLEAN NOT NULL DEFAULT false,
        published BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_notes_published_pinned_created_idx ON notes(published, pinned, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS friend_links (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        avatar_url TEXT NOT NULL DEFAULT '',
        owner_name TEXT NOT NULL DEFAULT '',
        owner_email TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        source TEXT NOT NULL DEFAULT 'manual',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_friend_links_status_idx ON friend_links(status)`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_url TEXT NOT NULL DEFAULT ''`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_enabled BOOLEAN NOT NULL DEFAULT false`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_last_fetched_at TIMESTAMPTZ`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_last_error TEXT NOT NULL DEFAULT ''`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_etag TEXT NOT NULL DEFAULT ''`;
    await this.client`ALTER TABLE friend_links ADD COLUMN IF NOT EXISTS feed_last_modified TEXT NOT NULL DEFAULT ''`;
    await this.client`
      CREATE TABLE IF NOT EXISTS friend_feed_items (
        id SERIAL PRIMARY KEY,
        friend_id INTEGER NOT NULL REFERENCES friend_links(id) ON DELETE CASCADE,
        item_guid TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE UNIQUE INDEX IF NOT EXISTS pg_friend_feed_items_guid_idx ON friend_feed_items(friend_id, item_guid)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_friend_feed_items_published_idx ON friend_feed_items(published_at DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS post_versions (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        excerpt TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS reactions (
        id SERIAL PRIMARY KEY,
        post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
        type TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(post_slug, type, ip_hash)
      )
    `;
    await this.client`
      CREATE TABLE IF NOT EXISTS visits (
        id SERIAL PRIMARY KEY,
        path TEXT NOT NULL,
        country TEXT NOT NULL DEFAULT 'XX',
        referer_domain TEXT NOT NULL DEFAULT '',
        device_type TEXT NOT NULL DEFAULT 'desktop',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_visits_path_idx ON visits(path)`;
    await Promise.all([
      this.client`CREATE INDEX IF NOT EXISTS pg_posts_published_pinned_created_idx ON posts(published, listed, pinned, created_at)`,
      this.client`CREATE INDEX IF NOT EXISTS pg_post_versions_post_created_idx ON post_versions(post_id, created_at)`,
      this.client`CREATE INDEX IF NOT EXISTS pg_visits_created_at_idx ON visits(created_at)`,
    ]);
    await this.client`
      CREATE TABLE IF NOT EXISTS audit_runs (
        id SERIAL PRIMARY KEY,
        trigger TEXT NOT NULL DEFAULT 'manual',
        status TEXT NOT NULL DEFAULT 'completed',
        total_posts INTEGER NOT NULL DEFAULT 0,
        checked_urls INTEGER NOT NULL DEFAULT 0,
        broken_count INTEGER NOT NULL DEFAULT 0,
        review_count INTEGER NOT NULL DEFAULT 0,
        stale_count INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL DEFAULT '{}',
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finished_at TIMESTAMPTZ
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_audit_runs_started_idx ON audit_runs(started_at DESC, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS audit_issues (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES audit_runs(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        post_slug TEXT NOT NULL,
        post_title TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL,
        status_code INTEGER,
        detail TEXT NOT NULL DEFAULT '',
        ignored BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_audit_issues_run_idx ON audit_issues(run_id, ignored, id)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS subscribers (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'pending',
        token_hash TEXT NOT NULL DEFAULT '',
        confirmed_at TIMESTAMPTZ,
        unsubscribed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE INDEX IF NOT EXISTS pg_subscribers_status_idx ON subscribers(status, id DESC)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_subscribers_token_hash_idx ON subscribers(token_hash)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS post_newsletter_dispatches (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        post_slug TEXT NOT NULL,
        post_title TEXT NOT NULL DEFAULT '',
        sent_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE UNIQUE INDEX IF NOT EXISTS pg_post_newsletter_dispatches_post_idx ON post_newsletter_dispatches(post_id)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_post_newsletter_dispatches_sent_idx ON post_newsletter_dispatches(sent_at DESC, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS webmentions (
        id SERIAL PRIMARY KEY,
        post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
        source_url TEXT NOT NULL,
        target_url TEXT NOT NULL,
        source_title TEXT NOT NULL DEFAULT '',
        author_name TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE UNIQUE INDEX IF NOT EXISTS pg_webmentions_source_target_idx ON webmentions(source_url, target_url)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_webmentions_post_status_idx ON webmentions(post_slug, status, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS webmention_outbox (
        id SERIAL PRIMARY KEY,
        post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
        target_url TEXT NOT NULL,
        endpoint_url TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'sent',
        http_status INTEGER,
        detail TEXT NOT NULL DEFAULT '',
        sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE UNIQUE INDEX IF NOT EXISTS pg_webmention_outbox_post_target_idx ON webmention_outbox(post_slug, target_url)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_webmention_outbox_sent_idx ON webmention_outbox(sent_at DESC, id DESC)`;
    await this.client`
      CREATE TABLE IF NOT EXISTS post_links (
        id SERIAL PRIMARY KEY,
        source_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        target_slug TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`CREATE UNIQUE INDEX IF NOT EXISTS pg_post_links_source_target_idx ON post_links(source_post_id, target_slug)`;
    await this.client`CREATE INDEX IF NOT EXISTS pg_post_links_target_slug_idx ON post_links(target_slug)`;
  }

  /* ── 内部辅助 ─────────────────── */

  private async getPostTags(postId: number): Promise<string[]> {
    const rows = await this.db
      .select({ name: pgTags.name })
      .from(pgPostTags)
      .innerJoin(pgTags, eq(pgPostTags.tagId, pgTags.id))
      .where(eq(pgPostTags.postId, postId));
    return rows.map((r) => r.name);
  }

  private async syncPostTags(postId: number, tagNames: string[]): Promise<void> {
    await this.db.delete(pgPostTags).where(eq(pgPostTags.postId, postId));
    for (const tagName of tagNames) {
      await this.db.insert(pgTags).values({ name: tagName }).onConflictDoNothing();
      const [tag] = await this.db
        .select()
        .from(pgTags)
        .where(eq(pgTags.name, tagName))
        .limit(1);
      if (tag) {
        await this.db
          .insert(pgPostTags)
          .values({ postId, tagId: tag.id })
          .onConflictDoNothing();
      }
    }
  }

  private async getPostTagsMap(postIds: number[]): Promise<Map<number, string[]>> {
    const tagMap = new Map<number, string[]>();
    if (postIds.length === 0) return tagMap;

    const rows = await this.db
      .select({ postId: pgPostTags.postId, name: pgTags.name })
      .from(pgPostTags)
      .innerJoin(pgTags, eq(pgPostTags.tagId, pgTags.id))
      .where(inArray(pgPostTags.postId, postIds));

    for (const row of rows) {
      const list = tagMap.get(row.postId) || [];
      list.push(row.name);
      tagMap.set(row.postId, list);
    }

    return tagMap;
  }

  private publicPostFilter(ignoreSeriesLock = false) {
    const seriesCondition = ignoreSeriesLock
      ? sql`false`
      : sql`(cl.kind = 'series' AND cl.name = ${pgPosts.seriesSlug} AND ${pgPosts.seriesSlug} IS NOT NULL)`;
    return sql`(
      ${pgPosts.published} = true
      AND ${pgPosts.listed} = true
      AND (${pgPosts.publishAt} IS NULL OR ${pgPosts.publishAt} <= NOW())
      AND NOT EXISTS (
        SELECT 1 FROM content_locks cl
        WHERE (cl.kind = 'post' AND cl.name = ${pgPosts.slug})
          OR (cl.kind = 'category' AND cl.name = ${pgPosts.category} AND ${pgPosts.category} != '')
          OR ${seriesCondition}
          OR (cl.kind = 'tag' AND cl.name IN (
            SELECT t.name FROM post_tags pt
            INNER JOIN tags t ON t.id = pt.tag_id
            WHERE pt.post_id = ${pgPosts.id}
          ))
      )
    )`;
  }

  /** 将 PG timestamp 转为 ISO 字符串 */
  private ts(d: Date | string | null): string {
    if (!d) return new Date().toISOString();
    return d instanceof Date ? d.toISOString() : d;
  }

  private nullableTs(d: Date | string | null): string | null {
    return d ? this.ts(d) : null;
  }

  /* ── 文章 ─────────────────────── */

  async getPublishedPosts(): Promise<PostSummary[]> {
    const allPosts = await this.db
      .select({
        id: pgPosts.id,
        slug: pgPosts.slug,
        title: pgPosts.title,
        excerpt: pgPosts.excerpt,
        coverColor: pgPosts.coverColor,
        coverImage: pgPosts.coverImage,
        cardWidth: pgPosts.cardWidth,
        cardHeight: pgPosts.cardHeight,
        createdAt: pgPosts.createdAt,
        pinned: pgPosts.pinned,
        publishAt: pgPosts.publishAt,
        seriesSlug: pgPosts.seriesSlug,
        category: pgPosts.category,
      })
      .from(pgPosts)
      .where(this.publicPostFilter())
      .orderBy(desc(pgPosts.pinned), desc(pgPosts.createdAt));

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
      createdAt: this.ts(post.createdAt),
      tags: tagMap.get(post.id) || [],
      pinned: post.pinned,
      publishAt: this.nullableTs(post.publishAt),
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
    }));
  }

  async getAllPosts(): Promise<(Post & { tags: string[] })[]> {
    const allPosts = await this.db
      .select()
      .from(pgPosts)
      .orderBy(desc(pgPosts.createdAt));

    const tagMap = await this.getPostTagsMap(allPosts.map((post) => post.id));
    const lockedSlugs = new Set(
      (await this.db
        .select({ name: pgContentLocks.name })
        .from(pgContentLocks)
        .where(eq(pgContentLocks.kind, "post"))).map((row) => row.name)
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
      createdAt: this.ts(post.createdAt),
      updatedAt: this.ts(post.updatedAt),
      viewCount: post.viewCount ?? 0,
      pinned: post.pinned,
      publishAt: this.nullableTs(post.publishAt),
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
      .from(pgPosts)
      .where(eq(pgPosts.slug, slug))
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
      createdAt: this.ts(post.createdAt),
      updatedAt: this.ts(post.updatedAt),
      viewCount: post.viewCount ?? 0,
      pinned: post.pinned,
      publishAt: this.nullableTs(post.publishAt),
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
      seriesOrder: post.seriesOrder ?? 0,
      tags: await this.getPostTags(post.id),
      hasPassword: (await this.getContentLock("post", slug)) !== null,
    };
  }

  async createPost(data: CreatePostInput): Promise<Post> {
    const [newPost] = await this.db
      .insert(pgPosts)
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
        publishAt: data.publishAt ? sql`${data.publishAt}::timestamptz` : null,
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
      createdAt: this.ts(newPost.createdAt),
      updatedAt: this.ts(newPost.updatedAt),
      viewCount: 0,
      pinned: newPost.pinned,
      publishAt: this.nullableTs(newPost.publishAt),
      seriesSlug: newPost.seriesSlug || null,
      category: newPost.category || "",
      seriesOrder: newPost.seriesOrder ?? 0,
      hasPassword: Boolean(data.passwordHash),
    };
  }

  async updatePost(slug: string, data: UpdatePostInput): Promise<Post | null> {
    const [existing] = await this.db
      .select()
      .from(pgPosts)
      .where(eq(pgPosts.slug, slug))
      .limit(1);

    if (!existing) return null;

    const [updated] = await this.db
      .update(pgPosts)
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
        ...(data.publishAt !== undefined && { publishAt: data.publishAt ? sql`${data.publishAt}::timestamptz` : null }),
        ...(data.seriesSlug !== undefined && { seriesSlug: data.seriesSlug }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.seriesOrder !== undefined && { seriesOrder: data.seriesOrder }),
        updatedAt: sql`NOW()`,
      })
      .where(eq(pgPosts.id, existing.id))
      .returning();

    if (data.tags !== undefined) {
      await this.syncPostTags(existing.id, data.tags);
    }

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
      createdAt: this.ts(updated.createdAt),
      updatedAt: this.ts(updated.updatedAt),
      viewCount: updated.viewCount ?? 0,
      pinned: updated.pinned,
      publishAt: this.nullableTs(updated.publishAt),
      seriesSlug: updated.seriesSlug || null,
      category: updated.category || "",
      seriesOrder: updated.seriesOrder ?? 0,
      hasPassword,
    };
  }

  async deletePost(slug: string): Promise<boolean> {
    // 先删文章，成功后再清锁；避免删除失败时把仍存在的文章意外解锁。
    const result = await this.db.delete(pgPosts).where(eq(pgPosts.slug, slug)).returning();
    if (result.length === 0) return false;
    await this.setContentLock("post", slug, null);
    return true;
  }

  async batchOperatePosts(slugs: string[], action: "publish" | "unpublish" | "delete"): Promise<number> {
    if (!slugs || slugs.length === 0) return 0;
    if (action === "delete") {
      const result = await this.db.delete(pgPosts).where(inArray(pgPosts.slug, slugs)).returning();
      const deletedSlugs = result.map((row) => row.slug);
      if (deletedSlugs.length > 0) {
        await this.db
          .delete(pgContentLocks)
          .where(and(eq(pgContentLocks.kind, "post"), inArray(pgContentLocks.name, deletedSlugs)));
      }
      return result.length;
    } else {
      const published = action === "publish";
      const result = await this.db.update(pgPosts)
        .set({ published, updatedAt: new Date() })
        .where(inArray(pgPosts.slug, slugs))
        .returning();
      return result.length;
    }
  }

  async publishScheduledPosts(): Promise<number> {
    const result = await this.db
      .update(pgPosts)
      .set({ published: true })
      .where(
        sql`${pgPosts.published} = false AND ${pgPosts.publishAt} IS NOT NULL AND ${pgPosts.publishAt} <= NOW()`
      )
      .returning();
    return result.length;
  }

  /* ── 历史版本 ─────────────────────── */

  async getPostVersions(slug: string): Promise<PostVersion[]> {
    const post = await this.db.select({ id: pgPosts.id }).from(pgPosts).where(eq(pgPosts.slug, slug));
    if (!post || post.length === 0) return [];
    
    const versions = await this.db.select().from(pgPostVersions).where(eq(pgPostVersions.postId, post[0].id)).orderBy(desc(pgPostVersions.createdAt));
    return versions.map(v => ({
      ...v,
      id: v.id,
      postId: v.postId,
      createdAt: v.createdAt.toISOString()
    }));
  }

  async createPostVersion(slug: string): Promise<boolean> {
    const post = await this.db.select().from(pgPosts).where(eq(pgPosts.slug, slug));
    if (!post || post.length === 0) return false;
    await this.db.insert(pgPostVersions).values({
      postId: post[0].id,
      title: post[0].title,
      content: post[0].content,
      excerpt: post[0].excerpt,
    });
    return true;
  }

  async restorePostVersion(slug: string, versionId: number): Promise<Post | null> {
    const post = await this.db.select({ id: pgPosts.id }).from(pgPosts).where(eq(pgPosts.slug, slug));
    if (!post || post.length === 0) return null;
    const version = await this.db.select().from(pgPostVersions).where(eq(pgPostVersions.id, versionId));
    if (!version || version.length === 0 || version[0].postId !== post[0].id) return null;

    // 更新当前文章
    await this.db.update(pgPosts).set({
      title: version[0].title,
      content: version[0].content,
      excerpt: version[0].excerpt,
      updatedAt: new Date(),
    }).where(eq(pgPosts.id, post[0].id));

    return this.getPostBySlug(slug) as Promise<Post | null>;
  }

  /* ── 标签 ─────────────────────── */

  async getAllTags(): Promise<Tag[]> {
    const rows = await this.client`
      SELECT t.id, t.name FROM tags t
      WHERE NOT EXISTS (
        SELECT 1 FROM content_locks cl WHERE cl.kind = 'tag' AND cl.name = t.name
      )
      ORDER BY t.name
    `;
    return rows.map((row) => ({ id: row.id as number, name: row.name as string }));
  }

  /* ── 独立页 ───────────────────── */

  async getPublishedPages(): Promise<PageSummary[]> {
    return this.db
      .select({
        slug: pgPages.slug,
        title: pgPages.title,
        showInNav: pgPages.showInNav,
        sortOrder: pgPages.sortOrder,
      })
      .from(pgPages)
      .where(eq(pgPages.published, true))
      .orderBy(pgPages.sortOrder);
  }

  async getAllPages(): Promise<Page[]> {
    const rows = await this.db.select().from(pgPages).orderBy(pgPages.sortOrder);
    return rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      content: p.content,
      sortOrder: p.sortOrder,
      published: p.published,
      showInNav: p.showInNav,
      createdAt: this.ts(p.createdAt),
      updatedAt: this.ts(p.updatedAt),
    }));
  }

  async getPageBySlug(slug: string): Promise<Page | null> {
    const [page] = await this.db.select().from(pgPages).where(eq(pgPages.slug, slug));
    if (!page) return null;
    return {
      id: page.id,
      slug: page.slug,
      title: page.title,
      content: page.content,
      sortOrder: page.sortOrder,
      published: page.published,
      showInNav: page.showInNav,
      createdAt: this.ts(page.createdAt),
      updatedAt: this.ts(page.updatedAt),
    };
  }

  async getPublishedPageBySlug(slug: string): Promise<Page | null> {
    const page = await this.getPageBySlug(slug);
    if (!page || !page.published) return null;
    return page;
  }

  async upsertPage(data: UpsertPageInput): Promise<{ action: "created" | "updated" }> {
    const existing = await this.db
      .select({ id: pgPages.id })
      .from(pgPages)
      .where(eq(pgPages.slug, data.slug));

    if (existing.length > 0) {
      await this.db.update(pgPages).set({
        title: data.title,
        content: data.content,
        sortOrder: data.sortOrder ?? 0,
        published: data.published ?? true,
        showInNav: data.showInNav ?? false,
        updatedAt: sql`NOW()`,
      }).where(eq(pgPages.slug, data.slug));
      return { action: "updated" };
    } else {
      await this.db.insert(pgPages).values({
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
    const result = await this.db.delete(pgPages).where(eq(pgPages.slug, slug)).returning();
    return result.length > 0;
  }

  /* ── 设置 ─────────────────────── */

  async getSettings(): Promise<Record<string, string>> {
    const rows = await this.db.select().from(pgSettings);
    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[row.key] = row.value;
    }
    return settings;
  }

  async getSetting(key: string): Promise<string | null> {
    const [row] = await this.db
      .select()
      .from(pgSettings)
      .where(eq(pgSettings.key, key))
      .limit(1);
    return row?.value ?? null;
  }

  async saveSettings(settings: Record<string, string>): Promise<void> {
    for (const [key, value] of Object.entries(settings)) {
      await this.db
        .insert(pgSettings)
        .values({ key, value })
        .onConflictDoUpdate({
          target: pgSettings.key,
          set: { value },
        });
    }
  }

  /* ── 流量统计 ─────────────────── */

  private async ensureDailyViewsTable(): Promise<void> {
    await this.db.execute(sql`CREATE TABLE IF NOT EXISTS daily_views (date TEXT NOT NULL PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)`);
  }

  async recordDailyView(): Promise<void> {
    try {
      const today = new Date().toISOString().slice(0, 10);
      await this.db.execute(
        sql`INSERT INTO daily_views (date, count) VALUES (${today}, 1) ON CONFLICT(date) DO UPDATE SET count = daily_views.count + 1`
      );
    } catch {
      await this.ensureDailyViewsTable();
      const today = new Date().toISOString().slice(0, 10);
      await this.db.execute(
        sql`INSERT INTO daily_views (date, count) VALUES (${today}, 1) ON CONFLICT(date) DO UPDATE SET count = daily_views.count + 1`
      );
    }
  }

  async getDailyViews(days: number): Promise<{ date: string; count: number }[]> {
    try {
      const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      const rows = await this.db.execute(
        sql`SELECT date, count FROM daily_views WHERE date >= ${since} ORDER BY date ASC`
      );
      return (Array.isArray(rows) ? rows : []).map((r: any) => ({ date: r.date, count: r.count }));
    } catch {
      await this.ensureDailyViewsTable();
      return [];
    }
  }

  async getTotalViews(): Promise<number> {
    try {
      const rows = await this.db.execute(sql`SELECT COALESCE(SUM(count), 0) as total FROM daily_views`);
      const result = Array.isArray(rows) ? rows : [];
      return (result[0] as any)?.total ?? 0;
    } catch {
      return 0;
    }
  }

  /* ── 备份与恢复 ───────────────── */

  async exportAll(): Promise<BackupData> {
    const allPosts = await this.db.select().from(pgPosts).orderBy(desc(pgPosts.createdAt));
    const allTags = await this.db.select().from(pgTags);
    const allPostTags = await this.db.select().from(pgPostTags);
    const settings = await this.getSettings();

    return {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      posts: allPosts.map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        content: p.content,
        excerpt: p.excerpt || "",
        coverColor: p.coverColor || "",
        coverImage: p.coverImage || "",
        cardWidth: normalizeCardWidth(p.cardWidth),
        cardHeight: normalizeCardHeight(p.cardHeight),
        published: p.published,
        listed: p.listed,
        createdAt: this.ts(p.createdAt),
        updatedAt: this.ts(p.updatedAt),
        viewCount: p.viewCount ?? 0,
        pinned: p.pinned,
        publishAt: this.nullableTs(p.publishAt),
        seriesSlug: p.seriesSlug || null,
        category: p.category || "",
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

    if (data.tags?.length) {
      for (const tag of data.tags) {
        try {
          await this.db.insert(pgTags).values({ name: tag.name }).onConflictDoNothing();
          imported.tags++;
        } catch { /* 已存在 */ }
      }
    }

    if (data.posts?.length) {
      for (const post of data.posts) {
        const existing = await this.db
          .select({ id: pgPosts.id })
          .from(pgPosts)
          .where(eq(pgPosts.slug, post.slug));

        if (existing.length > 0) {
          if (mode === "overwrite") {
            await this.db.update(pgPosts).set({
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
              publishAt: post.publishAt ? sql`${post.publishAt}::timestamptz` : null,
              seriesSlug: post.seriesSlug || null,
              category: post.category || "",
              seriesOrder: post.seriesOrder ?? 0,
              updatedAt: sql`NOW()`,
            }).where(eq(pgPosts.slug, post.slug));
            if (post.tags !== undefined) {
              await this.syncPostTags(existing[0].id, post.tags);
            }
            imported.posts++;
          }
        } else {
          const [created] = await this.db.insert(pgPosts).values({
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
            publishAt: post.publishAt ? sql`${post.publishAt}::timestamptz` : null,
            seriesSlug: post.seriesSlug || null,
            category: post.category || "",
            seriesOrder: post.seriesOrder ?? 0,
          }).returning({ id: pgPosts.id });
          if (created && post.tags !== undefined) {
            await this.syncPostTags(created.id, post.tags);
          }
          imported.posts++;
        }
      }
    }

    if (data.settings && Object.keys(data.settings).length > 0) {
      await this.saveSettings(data.settings);
      imported.settings = Object.keys(data.settings).length;
    }

    return imported;
  }

  /* ── 搜索 ─────────────────────── */

  async searchPosts(query: string, limit = 20): Promise<PostSummary[]> {
    const pattern = `%${query}%`;
    const rows = await this.db
      .select({
        id: pgPosts.id,
        slug: pgPosts.slug,
        title: pgPosts.title,
        excerpt: pgPosts.excerpt,
        coverColor: pgPosts.coverColor,
        coverImage: pgPosts.coverImage,
        cardWidth: pgPosts.cardWidth,
        cardHeight: pgPosts.cardHeight,
        createdAt: pgPosts.createdAt,
        pinned: pgPosts.pinned,
        publishAt: pgPosts.publishAt,
        seriesSlug: pgPosts.seriesSlug,
        category: pgPosts.category,
      })
      .from(pgPosts)
      .where(
        sql`(${pgPosts.title} ILIKE ${pattern} OR ${pgPosts.content} ILIKE ${pattern} OR ${pgPosts.excerpt} ILIKE ${pattern}) AND ${this.publicPostFilter()}`
      )
      .orderBy(desc(pgPosts.createdAt))
      .limit(limit);

    const tagMap = await this.getPostTagsMap(rows.map((post) => post.id));

    return rows.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt || "",
      coverColor: post.coverColor || "",
      coverImage: post.coverImage || "",
      cardWidth: normalizeCardWidth(post.cardWidth),
      cardHeight: normalizeCardHeight(post.cardHeight),
      createdAt: this.ts(post.createdAt),
      tags: tagMap.get(post.id) || [],
      pinned: post.pinned,
      publishAt: this.nullableTs(post.publishAt),
      seriesSlug: post.seriesSlug || null,
      category: post.category || "",
    }));
  }

  /* ── 阅读统计 ───────────────────── */

  async incrementViewCount(slug: string): Promise<void> {
    await this.db
      .update(pgPosts)
      .set({ viewCount: sql`${pgPosts.viewCount} + 1` })
      .where(eq(pgPosts.slug, slug));
  }

  async getViewStats(topN = 10): Promise<ViewStats> {
    const [totalRow] = await this.db
      .select({ total: sql<number>`COALESCE(SUM(${pgPosts.viewCount}), 0)` })
      .from(pgPosts);

    const topPosts = await this.db
      .select({
        slug: pgPosts.slug,
        title: pgPosts.title,
        viewCount: pgPosts.viewCount,
      })
      .from(pgPosts)
      .where(eq(pgPosts.published, true))
      .orderBy(desc(pgPosts.viewCount))
      .limit(topN);

    return {
      totalViews: Number(totalRow?.total ?? 0),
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
          slug: pgPosts.slug,
          title: pgPosts.title,
          excerpt: pgPosts.excerpt,
          createdAt: pgPosts.createdAt,
          updatedAt: pgPosts.updatedAt,
        })
        .from(pgPosts)
        .where(this.publicPostFilter())
        .orderBy(desc(pgPosts.createdAt))
        .limit(limit);

      return rows.map((r) => ({
        ...r,
        excerpt: r.excerpt || "",
        content: "",
        createdAt: this.ts(r.createdAt),
        updatedAt: this.ts(r.updatedAt),
      }));
    }

    const rows = await this.db
      .select({
        slug: pgPosts.slug,
        title: pgPosts.title,
        excerpt: pgPosts.excerpt,
        content: pgPosts.content,
        createdAt: pgPosts.createdAt,
        updatedAt: pgPosts.updatedAt,
      })
      .from(pgPosts)
      .where(this.publicPostFilter())
      .orderBy(desc(pgPosts.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      ...r,
      excerpt: r.excerpt || "",
      createdAt: this.ts(r.createdAt),
      updatedAt: this.ts(r.updatedAt),
    }));
  }

  /* ── 评论 ─────────────────── */

  async getApprovedComments(postSlug: string): Promise<Comment[]> {
    type Row = { id: number; post_id: number; author_name: string; author_email: string; content: string; approved: boolean; parent_id: number | null; is_admin: boolean; created_at: Date };
    const rows = await this.client<Row[]>`
      SELECT c.id, c.post_id, c.author_name, c.author_email, c.content, c.approved, c.parent_id, c.is_admin, c.created_at
      FROM comments c
      INNER JOIN posts p ON c.post_id = p.id
      WHERE p.slug = ${postSlug} AND c.approved = true
      ORDER BY c.created_at ASC
    `;
    return rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      authorName: r.author_name,
      authorEmail: r.author_email || "",
      content: r.content,
      approved: r.approved,
      parentId: r.parent_id,
      isAdmin: Boolean(r.is_admin),
      createdAt: this.ts(r.created_at),
    }));
  }

  async addComment(input: CreateCommentInput): Promise<Comment> {
    // 查找文章 ID
    const [post] = await this.db
      .select({ id: pgPosts.id })
      .from(pgPosts)
      .where(eq(pgPosts.slug, input.postSlug))
      .limit(1);
    if (!post) throw new Error("文章不存在");
    if (input.parentId != null) {
      const [parent] = await this.client`SELECT id FROM comments WHERE id = ${input.parentId} AND post_id = ${post.id} AND approved = true LIMIT 1`;
      if (!parent) throw new Error("只能回复同一文章中已审核的评论");
    }

    const [newComment] = await this.db
      .insert(pgComments)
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
      createdAt: this.ts(newComment.createdAt),
    };
  }

  async addCommentReply(parentId: number, input: Pick<CreateCommentInput, "authorName" | "content">) {
    type Row = { id: number; post_id: number; author_name: string; author_email: string; content: string; approved: boolean; parent_id: number | null; is_admin: boolean; created_at: Date; post_slug: string; post_title: string };
    const [row] = await this.client<Row[]>`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${parentId} AND c.approved = true LIMIT 1`;
    if (!row) throw new Error("只能回复同一文章中已审核的评论");
    const [created] = await this.db.insert(pgComments).values({ postId: row.post_id, authorName: input.authorName, authorEmail: "", content: input.content, approved: true, parentId, isAdmin: true }).returning();
    return {
      reply: { id: created.id, postId: created.postId, authorName: created.authorName, authorEmail: created.authorEmail, content: created.content, approved: created.approved, parentId: created.parentId, isAdmin: true, createdAt: this.ts(created.createdAt) },
      parent: { id: row.id, postId: row.post_id, authorName: row.author_name, authorEmail: row.author_email || "", content: row.content, approved: row.approved, parentId: row.parent_id, isAdmin: Boolean(row.is_admin), createdAt: this.ts(row.created_at), postSlug: row.post_slug, postTitle: row.post_title },
    };
  }

  async getCommentById(id: number): Promise<(Comment & { postSlug: string; postTitle: string }) | null> {
    type Row = { id: number; post_id: number; author_name: string; author_email: string; content: string; approved: boolean; parent_id: number | null; is_admin: boolean; created_at: Date; post_slug: string; post_title: string };
    const [row] = await this.client<Row[]>`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${id} LIMIT 1`;
    if (!row) return null;
    return { id: row.id, postId: row.post_id, authorName: row.author_name, authorEmail: row.author_email || "", content: row.content, approved: row.approved, parentId: row.parent_id, isAdmin: Boolean(row.is_admin), createdAt: this.ts(row.created_at), postSlug: row.post_slug, postTitle: row.post_title };
  }

  async getAllComments(): Promise<(Comment & { postSlug: string; postTitle: string })[]> {
    type Row = { id: number; post_id: number; author_name: string; author_email: string; content: string; approved: boolean; parent_id: number | null; is_admin: boolean; created_at: Date; post_slug: string; post_title: string };
    const rows = await this.client<Row[]>`
      SELECT c.id, c.post_id, c.author_name, c.author_email, c.content, c.approved, c.parent_id, c.is_admin, c.created_at,
             p.slug as post_slug, p.title as post_title
      FROM comments c
      INNER JOIN posts p ON c.post_id = p.id
      ORDER BY c.created_at DESC
    `;
    return rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      authorName: r.author_name,
      authorEmail: r.author_email || "",
      content: r.content,
      approved: r.approved,
      parentId: r.parent_id,
      isAdmin: Boolean(r.is_admin),
      createdAt: this.ts(r.created_at),
      postSlug: r.post_slug,
      postTitle: r.post_title,
    }));
  }

  async approveComment(id: number) {
    type Row = { id: number; post_id: number; author_name: string; author_email: string; content: string; approved: boolean; parent_id: number | null; is_admin: boolean; created_at: Date; post_slug: string; post_title: string };
    const [row] = await this.client<Row[]>`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${id} LIMIT 1`;
    if (!row) return { found: false, becameApproved: false };
    const updated = await this.db.update(pgComments).set({ approved: true }).where(and(eq(pgComments.id, id), eq(pgComments.approved, false))).returning({ id: pgComments.id });
    const becameApproved = updated.length > 0;
    const toComment = (value: Row, approved = true) => ({ id: value.id, postId: value.post_id, authorName: value.author_name, authorEmail: value.author_email || "", content: value.content, approved, parentId: value.parent_id, isAdmin: Boolean(value.is_admin), createdAt: this.ts(value.created_at), postSlug: value.post_slug, postTitle: value.post_title });
    let parent;
    if (row.parent_id != null) {
      const [parentRow] = await this.client<Row[]>`SELECT c.*, p.slug AS post_slug, p.title AS post_title FROM comments c INNER JOIN posts p ON c.post_id = p.id WHERE c.id = ${row.parent_id} LIMIT 1`;
      if (parentRow) parent = toComment(parentRow, parentRow.approved);
    }
    return { found: true, becameApproved, comment: toComment(row), parent };
  }

  async deleteComment(id: number): Promise<boolean> {
    // 先删目标行拿 found 标志（FK 引擎级联清掉后代）；再用递归 CTE 兜底，
    // 与 SQLite 系适配器保持一致；UNION 去重防 parent_id 成环的脏数据
    const result = await this.db
      .delete(pgComments)
      .where(eq(pgComments.id, id))
      .returning();
    await this.client`WITH RECURSIVE subtree(id) AS (
        SELECT id FROM comments WHERE parent_id = ${id}
        UNION
        SELECT c.id FROM comments c INNER JOIN subtree s ON c.parent_id = s.id
      )
      DELETE FROM comments WHERE id IN (SELECT id FROM subtree)`;
    return result.length > 0;
  }

  async getCommentCount(postSlug: string): Promise<number> {
    const [row] = await this.client`
      SELECT COUNT(*)::int as count FROM comments c
      INNER JOIN posts p ON c.post_id = p.id
      WHERE p.slug = ${postSlug} AND c.approved = true
    `;
    return row?.count ?? 0;
  }

  /* ── 留言板 ─────────────────── */

  private toGuestbookMessage(row: typeof pgGuestbookMessages.$inferSelect): GuestbookMessage {
    return {
      id: row.id,
      authorName: row.authorName,
      authorEmail: row.authorEmail,
      content: row.content,
      approved: row.approved,
      createdAt: this.ts(row.createdAt),
    };
  }

  async getApprovedGuestbookMessages(limit = 21, beforeId?: number): Promise<GuestbookMessage[]> {
    const rows = await this.db
      .select()
      .from(pgGuestbookMessages)
      .where(and(
        eq(pgGuestbookMessages.approved, true),
        beforeId === undefined ? undefined : lt(pgGuestbookMessages.id, beforeId),
      ))
      .orderBy(desc(pgGuestbookMessages.id))
      .limit(limit);
    return rows.map((row) => this.toGuestbookMessage(row));
  }

  async addGuestbookMessage(input: CreateGuestbookMessageInput): Promise<GuestbookMessage> {
    const [created] = await this.db
      .insert(pgGuestbookMessages)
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
      .from(pgGuestbookMessages)
      .where(beforeId === undefined ? undefined : lt(pgGuestbookMessages.id, beforeId))
      .orderBy(desc(pgGuestbookMessages.id))
      .limit(limit);
    return rows.map((row) => this.toGuestbookMessage(row));
  }

  async approveGuestbookMessage(id: number): Promise<boolean> {
    const result = await this.db
      .update(pgGuestbookMessages)
      .set({ approved: true })
      .where(eq(pgGuestbookMessages.id, id))
      .returning();
    return result.length > 0;
  }

  async deleteGuestbookMessage(id: number): Promise<boolean> {
    const result = await this.db
      .delete(pgGuestbookMessages)
      .where(eq(pgGuestbookMessages.id, id))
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

  private toNote(row: typeof pgNotes.$inferSelect): Note {
    return {
      id: row.id,
      content: row.content,
      mediaUrls: this.parseStringList(row.mediaUrls),
      linkUrl: row.linkUrl,
      linkTitle: row.linkTitle,
      tags: this.parseStringList(row.tags),
      pinned: row.pinned,
      published: row.published,
      createdAt: this.ts(row.createdAt),
      updatedAt: this.ts(row.updatedAt),
    };
  }

  async getPublishedNotes(limit = 31, beforeId?: number): Promise<Note[]> {
    const rows = await this.db
      .select()
      .from(pgNotes)
      .where(and(
        eq(pgNotes.published, true),
        beforeId === undefined ? undefined : lt(pgNotes.id, beforeId),
      ))
      .orderBy(desc(pgNotes.pinned), desc(pgNotes.id))
      .limit(limit);
    return rows.map((row) => this.toNote(row));
  }

  async getAllNotes(limit = 51, beforeId?: number): Promise<Note[]> {
    const rows = await this.db
      .select()
      .from(pgNotes)
      .where(beforeId === undefined ? undefined : lt(pgNotes.id, beforeId))
      .orderBy(desc(pgNotes.pinned), desc(pgNotes.id))
      .limit(limit);
    return rows.map((row) => this.toNote(row));
  }

  async createNote(input: CreateNoteInput): Promise<Note> {
    const [created] = await this.db
      .insert(pgNotes)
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
    const patch: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (input.content !== undefined) patch.content = input.content;
    if (input.mediaUrls !== undefined) patch.mediaUrls = JSON.stringify(input.mediaUrls);
    if (input.linkUrl !== undefined) patch.linkUrl = input.linkUrl;
    if (input.linkTitle !== undefined) patch.linkTitle = input.linkTitle;
    if (input.tags !== undefined) patch.tags = JSON.stringify(input.tags);
    if (input.pinned !== undefined) patch.pinned = input.pinned;
    if (input.published !== undefined) patch.published = input.published;

    const [updated] = await this.db
      .update(pgNotes)
      .set(patch)
      .where(eq(pgNotes.id, id))
      .returning();
    return updated ? this.toNote(updated) : null;
  }

  async deleteNote(id: number): Promise<boolean> {
    const result = await this.db
      .delete(pgNotes)
      .where(eq(pgNotes.id, id))
      .returning();
    return result.length > 0;
  }

  /* ── 友链 ─────────────────── */

  private toFriendLink(row: typeof pgFriendLinks.$inferSelect): FriendLink {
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
      createdAt: this.ts(row.createdAt),
      updatedAt: this.ts(row.updatedAt),
      reviewedAt: this.nullableTs(row.reviewedAt),
      feedUrl: row.feedUrl,
      feedEnabled: row.feedEnabled,
      feedLastFetchedAt: this.nullableTs(row.feedLastFetchedAt),
      feedLastError: row.feedLastError,
      feedEtag: row.feedEtag,
      feedLastModified: row.feedLastModified,
    };
  }

  async getApprovedFriendLinks(): Promise<FriendLink[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgFriendLinks)
      .where(eq(pgFriendLinks.status, "approved"))
      .orderBy(pgFriendLinks.sortOrder, pgFriendLinks.name);
    return rows.map((row) => this.toFriendLink(row));
  }

  async getAllFriendLinks(): Promise<FriendLink[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgFriendLinks)
      .orderBy(pgFriendLinks.sortOrder, desc(pgFriendLinks.createdAt));
    return rows.map((row) => this.toFriendLink(row));
  }

  async createFriendLink(input: CreateFriendLinkInput): Promise<FriendLink> {
    await this.ensureCoreTables();
    const [created] = await this.db
      .insert(pgFriendLinks)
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
        reviewedAt: input.status === "approved" || input.status === "rejected" ? new Date() : null,
      })
      .returning();
    return this.toFriendLink(created);
  }

  async updateFriendLink(id: number, input: UpdateFriendLinkInput): Promise<FriendLink | null> {
    await this.ensureCoreTables();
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
      ...(input.feedLastFetchedAt !== undefined && {
        feedLastFetchedAt: input.feedLastFetchedAt ? new Date(input.feedLastFetchedAt) : null,
      }),
      ...(input.feedLastError !== undefined && { feedLastError: input.feedLastError }),
      ...(input.feedEtag !== undefined && { feedEtag: input.feedEtag }),
      ...(input.feedLastModified !== undefined && { feedLastModified: input.feedLastModified }),
      ...(input.status === "approved" || input.status === "rejected" ? { reviewedAt: new Date() } : {}),
      updatedAt: new Date(),
    };
    const [updated] = await this.db.update(pgFriendLinks).set(patch).where(eq(pgFriendLinks.id, id)).returning();
    return updated ? this.toFriendLink(updated) : null;
  }

  async approveFriendLink(id: number): Promise<boolean> {
    return Boolean(await this.updateFriendLink(id, { status: "approved" }));
  }

  async rejectFriendLink(id: number): Promise<boolean> {
    return Boolean(await this.updateFriendLink(id, { status: "rejected" }));
  }

  async deleteFriendLink(id: number): Promise<boolean> {
    await this.ensureCoreTables();
    const result = await this.db.delete(pgFriendLinks).where(eq(pgFriendLinks.id, id)).returning();
    return result.length > 0;
  }

  async getFriendFeedItems(limit = 60): Promise<FriendFeedItem[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select({
        id: pgFriendFeedItems.id,
        friendId: pgFriendFeedItems.friendId,
        friendName: pgFriendLinks.name,
        friendUrl: sql<string>`${pgFriendLinks.url}`.as("friend_url"),
        friendAvatarUrl: pgFriendLinks.avatarUrl,
        guid: pgFriendFeedItems.itemGuid,
        title: pgFriendFeedItems.title,
        url: pgFriendFeedItems.url,
        summary: pgFriendFeedItems.summary,
        publishedAt: pgFriendFeedItems.publishedAt,
        fetchedAt: pgFriendFeedItems.fetchedAt,
      })
      .from(pgFriendFeedItems)
      .innerJoin(pgFriendLinks, eq(pgFriendFeedItems.friendId, pgFriendLinks.id))
      .where(and(eq(pgFriendLinks.status, "approved"), eq(pgFriendLinks.feedEnabled, true)))
      .orderBy(desc(pgFriendFeedItems.publishedAt), desc(pgFriendFeedItems.id))
      .limit(limit);
    return rows.map((row) => ({
      ...row,
      publishedAt: this.ts(row.publishedAt),
      fetchedAt: this.ts(row.fetchedAt),
    }));
  }

  async upsertFriendFeedItems(items: UpsertFriendFeedItemInput[]): Promise<number> {
    if (items.length === 0) return 0;
    await this.ensureCoreTables();
    let affected = 0;
    for (const item of items) {
      const parsedDate = new Date(item.publishedAt);
      const publishedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      await this.db
        .insert(pgFriendFeedItems)
        .values({
          friendId: item.friendId,
          itemGuid: item.guid,
          title: item.title,
          url: item.url,
          summary: item.summary,
          publishedAt,
        })
        .onConflictDoUpdate({
          target: [pgFriendFeedItems.friendId, pgFriendFeedItems.itemGuid],
          set: {
            title: item.title,
            url: item.url,
            summary: item.summary,
            publishedAt,
            fetchedAt: new Date(),
          },
        });
      affected += 1;
    }
    return affected;
  }

  async getFeedFetchCandidates(limit = 5): Promise<FriendLink[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgFriendLinks)
      .where(and(
        eq(pgFriendLinks.status, "approved"),
        eq(pgFriendLinks.feedEnabled, true),
        sql`length(trim(${pgFriendLinks.feedUrl})) > 0`,
      ))
      .orderBy(sql`${pgFriendLinks.feedLastFetchedAt} IS NOT NULL`, pgFriendLinks.feedLastFetchedAt)
      .limit(limit);
    return rows.map((row) => this.toFriendLink(row));
  }

  async importFriendLinks(input: CreateFriendLinkInput[]): Promise<number> {
    await this.ensureCoreTables();
    let imported = 0;
    for (const item of input) {
      await this.db
        .insert(pgFriendLinks)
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
          reviewedAt: new Date(),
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
    const rows = await this.client`
      SELECT p.slug, p.title, p.series_order FROM posts p
      WHERE p.series_slug = ${seriesSlug}
        AND p.published = true AND p.listed = true
        AND (p.publish_at IS NULL OR p.publish_at <= NOW())
        AND NOT EXISTS (
          SELECT 1 FROM content_locks cl
          WHERE (cl.kind = 'post' AND cl.name = p.slug)
            OR (cl.kind = 'category' AND cl.name = p.category AND p.category != '')
            OR (cl.kind = 'tag' AND cl.name IN (
              SELECT t.name FROM post_tags pt INNER JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id
            ))
        )
      ORDER BY p.series_order ASC
    `;
    return rows.map(r => ({ slug: r.slug as string, title: r.title as string, seriesOrder: (r.series_order as number) ?? 0 }));
  }

  async getCategories(): Promise<{ name: string; count: number }[]> {
    const rows = await this.client`
      SELECT p.category as name, COUNT(*)::int as count FROM posts p
      WHERE p.published = true AND p.listed = true
        AND (p.publish_at IS NULL OR p.publish_at <= NOW())
        AND p.category != '' AND p.category IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM content_locks cl
          WHERE (cl.kind = 'post' AND cl.name = p.slug)
            OR (cl.kind = 'category' AND cl.name = p.category)
            OR (cl.kind = 'series' AND cl.name = p.series_slug AND p.series_slug IS NOT NULL)
            OR (cl.kind = 'tag' AND cl.name IN (
              SELECT t.name FROM post_tags pt INNER JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id
            ))
        )
      GROUP BY p.category ORDER BY count DESC
    `;
    return rows.map(r => ({ name: r.name as string, count: r.count as number }));
  }

  /* ── 访问控制 ─────────────────── */

  async getPostAccess(slug: string): Promise<PostAccess | null> {
    const post = await this.getPostBySlug(slug);
    if (!post) return null;

    const rows = await this.db
      .select({
        kind: pgContentLocks.kind,
        name: pgContentLocks.name,
        passwordHash: pgContentLocks.passwordHash,
      })
      .from(pgContentLocks);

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
        kind: pgContentLocks.kind,
        name: pgContentLocks.name,
        createdAt: pgContentLocks.createdAt,
        updatedAt: pgContentLocks.updatedAt,
      })
      .from(pgContentLocks)
      .orderBy(pgContentLocks.kind, pgContentLocks.name);
    return rows.map((row) => ({
      kind: row.kind as ContentLockKind,
      name: row.name,
      createdAt: this.ts(row.createdAt),
      updatedAt: this.ts(row.updatedAt),
      hasPassword: true,
    }));
  }

  async getContentLock(kind: ContentLockKind, name: string): Promise<{ passwordHash: string } | null> {
    const [row] = await this.db
      .select({ passwordHash: pgContentLocks.passwordHash })
      .from(pgContentLocks)
      .where(and(eq(pgContentLocks.kind, kind), eq(pgContentLocks.name, name)))
      .limit(1);
    return row || null;
  }

  async setContentLock(kind: ContentLockKind, name: string, passwordHash: string | null): Promise<void> {
    if (!passwordHash) {
      await this.db
        .delete(pgContentLocks)
        .where(and(eq(pgContentLocks.kind, kind), eq(pgContentLocks.name, name)));
      return;
    }

    await this.db
      .insert(pgContentLocks)
      .values({ kind, name, passwordHash })
      .onConflictDoUpdate({
        target: [pgContentLocks.kind, pgContentLocks.name],
        set: { passwordHash, updatedAt: sql`NOW()` },
      });
  }

  async contentGroupExists(kind: ContentLockKind, name: string): Promise<boolean> {
    if (kind === "post") {
      const [row] = await this.db.select({ id: pgPosts.id }).from(pgPosts).where(eq(pgPosts.slug, name)).limit(1);
      return Boolean(row);
    }
    if (kind === "tag") {
      const [row] = await this.db.select({ id: pgTags.id }).from(pgTags).where(eq(pgTags.name, name)).limit(1);
      return Boolean(row);
    }
    if (kind === "category") {
      const [row] = await this.db.select({ id: pgPosts.id }).from(pgPosts).where(eq(pgPosts.category, name)).limit(1);
      return Boolean(row);
    }
    const [row] = await this.db.select({ id: pgPosts.id }).from(pgPosts).where(eq(pgPosts.seriesSlug, name)).limit(1);
    return Boolean(row);
  }

  async getUnlockAttemptCount(key: string, windowStart: number): Promise<number> {
    const [row] = await this.db
      .select({ count: pgUnlockAttempts.count })
      .from(pgUnlockAttempts)
      .where(and(eq(pgUnlockAttempts.key, key), eq(pgUnlockAttempts.windowStart, windowStart)))
      .limit(1);
    return row?.count ?? 0;
  }

  async recordUnlockFailure(key: string, windowStart: number, now: number): Promise<number> {
    const [row] = await this.db
      .insert(pgUnlockAttempts)
      .values({ key, windowStart, count: 1, updatedAt: now })
      .onConflictDoUpdate({
        target: [pgUnlockAttempts.key, pgUnlockAttempts.windowStart],
        set: {
          count: sql`${pgUnlockAttempts.count} + 1`,
          updatedAt: now,
        },
      })
      .returning({ count: pgUnlockAttempts.count });
    return row?.count ?? 1;
  }

  async clearUnlockFailures(key: string, windowStart: number): Promise<void> {
    await this.db
      .delete(pgUnlockAttempts)
      .where(and(eq(pgUnlockAttempts.key, key), eq(pgUnlockAttempts.windowStart, windowStart)));
  }

  async pruneUnlockAttempts(before: number): Promise<void> {
    await this.db.delete(pgUnlockAttempts).where(lt(pgUnlockAttempts.windowStart, before));
  }

  async getReactions(postSlug: string): Promise<Record<string, number>> {
    await this.ensureCoreTables();
    const rows = await this.client`
      SELECT type, COUNT(*)::int as count FROM reactions
      WHERE post_slug = ${postSlug}
      GROUP BY type
    `;
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.type as string] = row.count as number;
    }
    return result;
  }

  async toggleReaction(postSlug: string, type: string, ipHash: string): Promise<{ action: "added" | "removed" }> {
    // 确保表存在
    await this.client`
      CREATE TABLE IF NOT EXISTS reactions (
        id SERIAL PRIMARY KEY,
        post_slug TEXT NOT NULL,
        type TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(post_slug, type, ip_hash)
      )
    `;
    const [existing] = await this.client`
      SELECT id FROM reactions
      WHERE post_slug = ${postSlug} AND type = ${type} AND ip_hash = ${ipHash}
      LIMIT 1
    `;
    if (existing) {
      await this.client`DELETE FROM reactions WHERE id = ${existing.id}`;
      return { action: "removed" };
    }
    await this.client`INSERT INTO reactions (post_slug, type, ip_hash) VALUES (${postSlug}, ${type}, ${ipHash})`;
    return { action: "added" };
  }

  async recordVisit(data: { path: string; country: string; refererDomain: string; deviceType: string }): Promise<void> {
    await this.client`
      CREATE TABLE IF NOT EXISTS visits (
        id SERIAL PRIMARY KEY, path TEXT NOT NULL,
        country TEXT NOT NULL DEFAULT 'XX', referer_domain TEXT NOT NULL DEFAULT '',
        device_type TEXT NOT NULL DEFAULT 'desktop',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await this.client`INSERT INTO visits (path, country, referer_domain, device_type) VALUES (${data.path}, ${data.country}, ${data.refererDomain}, ${data.deviceType})`;
  }

  async getAnalytics(days: number) {
    await this.ensureCoreTables();
    await this.client`
      CREATE TABLE IF NOT EXISTS visits (
        id SERIAL PRIMARY KEY, path TEXT NOT NULL,
        country TEXT NOT NULL DEFAULT 'XX', referer_domain TEXT NOT NULL DEFAULT '',
        device_type TEXT NOT NULL DEFAULT 'desktop',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    const byDay = await this.client`SELECT TO_CHAR(DATE(created_at), 'YYYY-MM-DD') as date, COUNT(*)::int as count FROM visits WHERE created_at >= NOW() - INTERVAL '1 day' * ${days} GROUP BY DATE(created_at) ORDER BY DATE(created_at)`;
    const byCountry = await this.client`SELECT country, COUNT(*)::int as count FROM visits WHERE created_at >= NOW() - INTERVAL '1 day' * ${days} GROUP BY country ORDER BY count DESC LIMIT 10`;
    const byReferer = await this.client`SELECT referer_domain as referer, COUNT(*)::int as count FROM visits WHERE created_at >= NOW() - INTERVAL '1 day' * ${days} AND referer_domain != '' GROUP BY referer_domain ORDER BY count DESC LIMIT 10`;
    const byDevice = await this.client`SELECT device_type as device, COUNT(*)::int as count FROM visits WHERE created_at >= NOW() - INTERVAL '1 day' * ${days} GROUP BY device_type ORDER BY count DESC`;
    const byPage = await this.client`SELECT path, COUNT(*)::int as count FROM visits WHERE created_at >= NOW() - INTERVAL '1 day' * ${days} GROUP BY path ORDER BY count DESC LIMIT 10`;
    return {
      visitsByDay: byDay.map(r => ({ date: r.date as string, count: r.count as number })),
      topCountries: byCountry.map(r => ({ country: r.country as string, count: r.count as number })),
      topReferers: byReferer.map(r => ({ referer: r.referer as string, count: r.count as number })),
      deviceBreakdown: byDevice.map(r => ({ device: r.device as string, count: r.count as number })),
      topPages: byPage.map(r => ({ path: r.path as string, count: r.count as number })),
    };
  }

  /* ── 内容风化巡检（P3.1）───────── */

  private toAuditRun(row: typeof pgAuditRuns.$inferSelect): AuditRun {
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
      startedAt: this.ts(row.startedAt),
      finishedAt: this.nullableTs(row.finishedAt),
    };
  }

  private toAuditIssue(row: typeof pgAuditIssues.$inferSelect): AuditIssue {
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
      createdAt: this.ts(row.createdAt),
    };
  }

  async createAuditRun(input: CreateAuditRunInput): Promise<AuditRun> {
    await this.ensureCoreTables();
    const nowDate = new Date();
    const startedAt = input.startedAt ? new Date(input.startedAt) : nowDate;
    const finishedAt = input.finishedAt === undefined
      ? nowDate
      : (input.finishedAt ? new Date(input.finishedAt) : null);

    const [created] = await this.db
      .insert(pgAuditRuns)
      .values({
        trigger: input.trigger,
        status: input.status ?? "completed",
        totalPosts: input.totalPosts,
        checkedUrls: input.checkedUrls,
        brokenCount: input.brokenCount,
        reviewCount: input.reviewCount,
        staleCount: input.staleCount,
        summaryJson: input.summaryJson ?? "{}",
        startedAt: Number.isNaN(startedAt.getTime()) ? nowDate : startedAt,
        finishedAt: finishedAt && Number.isNaN(finishedAt.getTime()) ? nowDate : finishedAt,
      })
      .returning();

    const issues = input.issues ?? [];
    for (let i = 0; i < issues.length; i += 25) {
      const chunk = issues.slice(i, i + 25);
      await this.db.insert(pgAuditIssues).values(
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
        .select({ id: pgAuditRuns.id })
        .from(pgAuditRuns)
        .orderBy(desc(pgAuditRuns.startedAt), desc(pgAuditRuns.id));
      const staleIds = allRunRows.slice(keepLatest).map((row) => row.id);
      if (staleIds.length > 0) {
        await this.db.delete(pgAuditIssues).where(inArray(pgAuditIssues.runId, staleIds));
        await this.db.delete(pgAuditRuns).where(inArray(pgAuditRuns.id, staleIds));
      }
    }

    return this.toAuditRun(created);
  }

  async listAuditRuns(limit = 10): Promise<AuditRun[]> {
    await this.ensureCoreTables();
    const safeLimit = Math.max(1, Math.min(50, limit));
    const rows = await this.db
      .select()
      .from(pgAuditRuns)
      .orderBy(desc(pgAuditRuns.startedAt), desc(pgAuditRuns.id))
      .limit(safeLimit);
    return rows.map((row) => this.toAuditRun(row));
  }

  async getAuditRunWithIssues(runId?: number): Promise<AuditRunWithIssues | null> {
    await this.ensureCoreTables();
    const runRows = runId !== undefined
      ? await this.db.select().from(pgAuditRuns).where(eq(pgAuditRuns.id, runId)).limit(1)
      : await this.db.select().from(pgAuditRuns).orderBy(desc(pgAuditRuns.startedAt), desc(pgAuditRuns.id)).limit(1);
    const runRow = runRows[0];
    if (!runRow) return null;

    const issueRows = await this.db
      .select()
      .from(pgAuditIssues)
      .where(eq(pgAuditIssues.runId, runRow.id))
      .orderBy(pgAuditIssues.ignored, pgAuditIssues.id);
    return {
      run: this.toAuditRun(runRow),
      issues: issueRows.map((row) => this.toAuditIssue(row)),
    };
  }

  async setAuditIssueIgnored(id: number, ignored: boolean): Promise<AuditIssue | null> {
    await this.ensureCoreTables();
    const [updated] = await this.db
      .update(pgAuditIssues)
      .set({ ignored })
      .where(eq(pgAuditIssues.id, id))
      .returning();
    return updated ? this.toAuditIssue(updated) : null;
  }

  /* ── 邮件订阅与推送（P2.4）─────── */

  private toSubscriber(row: typeof pgSubscribers.$inferSelect): Subscriber {
    const status: SubscriberStatus = row.status === "active" || row.status === "unsubscribed"
      ? row.status
      : "pending";
    return {
      id: row.id,
      email: row.email,
      status,
      tokenHash: row.tokenHash,
      confirmedAt: this.nullableTs(row.confirmedAt),
      unsubscribedAt: this.nullableTs(row.unsubscribedAt),
      createdAt: this.ts(row.createdAt),
    };
  }

  private toNewsletterDispatch(row: typeof pgPostNewsletterDispatches.$inferSelect): NewsletterDispatch {
    return {
      id: row.id,
      postId: row.postId,
      postSlug: row.postSlug,
      postTitle: row.postTitle,
      sentCount: row.sentCount,
      failedCount: row.failedCount,
      sentAt: this.ts(row.sentAt),
    };
  }

  async getSubscriberByEmail(email: string): Promise<Subscriber | null> {
    await this.ensureCoreTables();
    const rows = await this.db.select().from(pgSubscribers).where(eq(pgSubscribers.email, email)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async getSubscriberById(id: number): Promise<Subscriber | null> {
    await this.ensureCoreTables();
    const rows = await this.db.select().from(pgSubscribers).where(eq(pgSubscribers.id, id)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async getSubscriberByTokenHash(tokenHash: string): Promise<Subscriber | null> {
    await this.ensureCoreTables();
    if (!tokenHash) return null;
    const rows = await this.db.select().from(pgSubscribers).where(eq(pgSubscribers.tokenHash, tokenHash)).limit(1);
    return rows[0] ? this.toSubscriber(rows[0]) : null;
  }

  async upsertPendingSubscriber(email: string, tokenHash: string): Promise<Subscriber> {
    await this.ensureCoreTables();
    const existing = await this.getSubscriberByEmail(email);
    if (!existing) {
      const [created] = await this.db
        .insert(pgSubscribers)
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
      .update(pgSubscribers)
      .set({
        status: "pending",
        tokenHash,
        confirmedAt: null,
        unsubscribedAt: null,
      })
      .where(eq(pgSubscribers.id, existing.id))
      .returning();
    return this.toSubscriber(updated);
  }

  async confirmSubscriber(id: number, confirmedAt: string): Promise<Subscriber | null> {
    await this.ensureCoreTables();
    const parsed = new Date(confirmedAt);
    const [updated] = await this.db
      .update(pgSubscribers)
      .set({
        status: "active",
        confirmedAt: Number.isNaN(parsed.getTime()) ? new Date() : parsed,
        unsubscribedAt: null,
        tokenHash: "",
      })
      .where(eq(pgSubscribers.id, id))
      .returning();
    return updated ? this.toSubscriber(updated) : null;
  }

  async unsubscribeSubscriber(id: number, unsubscribedAt: string): Promise<Subscriber | null> {
    await this.ensureCoreTables();
    const parsed = new Date(unsubscribedAt);
    const [updated] = await this.db
      .update(pgSubscribers)
      .set({
        status: "unsubscribed",
        unsubscribedAt: Number.isNaN(parsed.getTime()) ? new Date() : parsed,
        tokenHash: "",
      })
      .where(eq(pgSubscribers.id, id))
      .returning();
    return updated ? this.toSubscriber(updated) : null;
  }

  async listSubscribers(options: { status?: SubscriberStatus; query?: string; limit?: number } = {}): Promise<Subscriber[]> {
    await this.ensureCoreTables();
    const safeLimit = Math.max(1, Math.min(500, options.limit ?? 200));
    const conditions = [];
    if (options.status) {
      conditions.push(eq(pgSubscribers.status, options.status));
    }
    const query = options.query?.trim().toLowerCase() || "";
    if (query) {
      const escaped = query.replace(/[\\%_]/g, "\\$&");
      const pattern = `%${escaped}%`;
      conditions.push(sql`lower(${pgSubscribers.email}) LIKE ${pattern} ESCAPE '\\'`);
    }
    const rows = conditions.length > 0
      ? await this.db.select().from(pgSubscribers).where(and(...conditions)).orderBy(desc(pgSubscribers.id)).limit(safeLimit)
      : await this.db.select().from(pgSubscribers).orderBy(desc(pgSubscribers.id)).limit(safeLimit);
    return rows.map((row) => this.toSubscriber(row));
  }

  async listActiveSubscribers(): Promise<Subscriber[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgSubscribers)
      .where(eq(pgSubscribers.status, "active"))
      .orderBy(pgSubscribers.id);
    return rows.map((row) => this.toSubscriber(row));
  }

  async deleteSubscriber(id: number): Promise<boolean> {
    await this.ensureCoreTables();
    const deleted = await this.db.delete(pgSubscribers).where(eq(pgSubscribers.id, id)).returning({ id: pgSubscribers.id });
    return deleted.length > 0;
  }

  async getNewsletterDispatchByPostId(postId: number): Promise<NewsletterDispatch | null> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgPostNewsletterDispatches)
      .where(eq(pgPostNewsletterDispatches.postId, postId))
      .limit(1);
    return rows[0] ? this.toNewsletterDispatch(rows[0]) : null;
  }

  async upsertNewsletterDispatch(input: UpsertNewsletterDispatchInput): Promise<NewsletterDispatch> {
    await this.ensureCoreTables();
    const parsed = input.sentAt ? new Date(input.sentAt) : new Date();
    const sentAt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const [row] = await this.db
      .insert(pgPostNewsletterDispatches)
      .values({
        postId: input.postId,
        postSlug: input.postSlug,
        postTitle: input.postTitle,
        sentCount: input.sentCount,
        failedCount: input.failedCount,
        sentAt,
      })
      .onConflictDoUpdate({
        target: pgPostNewsletterDispatches.postId,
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
    await this.ensureCoreTables();
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = await this.db
      .select()
      .from(pgPostNewsletterDispatches)
      .orderBy(desc(pgPostNewsletterDispatches.sentAt), desc(pgPostNewsletterDispatches.id))
      .limit(safeLimit);
    return rows.map((row) => this.toNewsletterDispatch(row));
  }

  /* ── IndieWeb Webmention（P2.5）── */

  private toWebmention(row: typeof pgWebmentions.$inferSelect): Webmention {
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
      verifiedAt: this.nullableTs(row.verifiedAt),
      createdAt: this.ts(row.createdAt),
    };
  }

  private toWebmentionOutbox(row: typeof pgWebmentionOutbox.$inferSelect): WebmentionOutboxItem {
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
      sentAt: this.ts(row.sentAt),
    };
  }

  async upsertWebmention(input: UpsertWebmentionInput): Promise<Webmention> {
    await this.ensureCoreTables();
    const parsedVerified = input.verifiedAt ? new Date(input.verifiedAt) : (input.verifiedAt === null ? null : new Date());
    const verifiedAt = parsedVerified && Number.isNaN(parsedVerified.getTime()) ? new Date() : parsedVerified;
    const existingRows = await this.db
      .select()
      .from(pgWebmentions)
      .where(and(eq(pgWebmentions.sourceUrl, input.sourceUrl), eq(pgWebmentions.targetUrl, input.targetUrl)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      const [created] = await this.db
        .insert(pgWebmentions)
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
      .update(pgWebmentions)
      .set({
        postSlug: input.postSlug,
        sourceTitle: input.sourceTitle,
        authorName: input.authorName,
        excerpt: input.excerpt,
        verifiedAt,
      })
      .where(eq(pgWebmentions.id, existing.id))
      .returning();
    return this.toWebmention(updated);
  }

  async getApprovedWebmentions(postSlug: string): Promise<Webmention[]> {
    await this.ensureCoreTables();
    const rows = await this.db
      .select()
      .from(pgWebmentions)
      .where(and(eq(pgWebmentions.postSlug, postSlug), eq(pgWebmentions.status, "approved")))
      .orderBy(desc(pgWebmentions.id));
    return rows.map((row) => this.toWebmention(row));
  }

  async listWebmentions(options: { status?: WebmentionStatus; limit?: number } = {}): Promise<Webmention[]> {
    await this.ensureCoreTables();
    const safeLimit = Math.max(1, Math.min(300, options.limit ?? 150));
    const rows = options.status
      ? await this.db.select().from(pgWebmentions).where(eq(pgWebmentions.status, options.status)).orderBy(desc(pgWebmentions.id)).limit(safeLimit)
      : await this.db.select().from(pgWebmentions).orderBy(desc(pgWebmentions.id)).limit(safeLimit);
    return rows.map((row) => this.toWebmention(row));
  }

  async updateWebmentionStatus(id: number, status: WebmentionStatus): Promise<Webmention | null> {
    await this.ensureCoreTables();
    const [updated] = await this.db
      .update(pgWebmentions)
      .set({ status })
      .where(eq(pgWebmentions.id, id))
      .returning();
    return updated ? this.toWebmention(updated) : null;
  }

  async deleteWebmention(id: number): Promise<boolean> {
    await this.ensureCoreTables();
    const deleted = await this.db.delete(pgWebmentions).where(eq(pgWebmentions.id, id)).returning({ id: pgWebmentions.id });
    return deleted.length > 0;
  }

  async upsertWebmentionOutbox(input: UpsertWebmentionOutboxInput): Promise<WebmentionOutboxItem> {
    await this.ensureCoreTables();
    const parsedSent = input.sentAt ? new Date(input.sentAt) : new Date();
    const sentAt = Number.isNaN(parsedSent.getTime()) ? new Date() : parsedSent;
    const [row] = await this.db
      .insert(pgWebmentionOutbox)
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
        target: [pgWebmentionOutbox.postSlug, pgWebmentionOutbox.targetUrl],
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
    await this.ensureCoreTables();
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows = await this.db
      .select()
      .from(pgWebmentionOutbox)
      .orderBy(desc(pgWebmentionOutbox.sentAt), desc(pgWebmentionOutbox.id))
      .limit(safeLimit);
    return rows.map((row) => this.toWebmentionOutbox(row));
  }

  /* ── 双向链接索引（P2.2）───────── */

  async syncPostLinks(postId: number, targetSlugs: string[]): Promise<void> {
    await this.ensureCoreTables();
    const unique = Array.from(
      new Set(targetSlugs.map((slug) => slug.trim()).filter((slug) => slug.length > 0 && slug.length <= 160)),
    );
    await this.db.delete(pgPostLinks).where(eq(pgPostLinks.sourcePostId, postId));
    if (unique.length === 0) return;
    await this.db
      .insert(pgPostLinks)
      .values(unique.map((targetSlug) => ({ sourcePostId: postId, targetSlug })))
      .onConflictDoNothing();
  }

  async getAllPostLinks(): Promise<PostLinkRow[]> {
    await this.ensureCoreTables();
    return this.db
      .select({
        sourcePostId: pgPostLinks.sourcePostId,
        targetSlug: pgPostLinks.targetSlug,
      })
      .from(pgPostLinks);
  }
}
