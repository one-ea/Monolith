import { DatabaseSync } from "node:sqlite";

/* 测试共用：以 node:sqlite 内存库伪装 D1 binding，跑真实的 D1 适配器 SQL。 */

export function createBaselineSqlite(): DatabaseSync {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE posts (
      id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, content TEXT, excerpt TEXT, cover_color TEXT,
      published INTEGER, listed INTEGER, created_at TEXT, updated_at TEXT, view_count INTEGER DEFAULT 0,
      pinned INTEGER DEFAULT 0, publish_at TEXT, series_slug TEXT, series_order INTEGER DEFAULT 0,
      category TEXT DEFAULT '', cover_image TEXT DEFAULT '', card_width INTEGER DEFAULT 100, card_height INTEGER DEFAULT 220
    );
    CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT UNIQUE);
    CREATE TABLE post_tags (post_id INTEGER, tag_id INTEGER, PRIMARY KEY (post_id, tag_id));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE pages (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, content TEXT, sort_order INTEGER, published INTEGER, show_in_nav INTEGER, created_at TEXT, updated_at TEXT);
    CREATE TABLE comments (id INTEGER PRIMARY KEY, post_id INTEGER, author_name TEXT, author_email TEXT, content TEXT, approved INTEGER, parent_id INTEGER, is_admin INTEGER, created_at TEXT);
    CREATE TABLE guestbook_messages (id INTEGER PRIMARY KEY, author_name TEXT, author_email TEXT, content TEXT, approved INTEGER, created_at TEXT);
    CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, media_urls TEXT NOT NULL DEFAULT '[]', link_url TEXT NOT NULL DEFAULT '', link_title TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE friend_links (id INTEGER PRIMARY KEY, name TEXT, url TEXT, description TEXT, avatar_url TEXT, owner_name TEXT, owner_email TEXT, status TEXT, source TEXT, sort_order INTEGER, created_at TEXT, updated_at TEXT, reviewed_at TEXT, feed_url TEXT NOT NULL DEFAULT '', feed_enabled INTEGER NOT NULL DEFAULT 0, feed_last_fetched_at TEXT, feed_last_error TEXT NOT NULL DEFAULT '', feed_etag TEXT NOT NULL DEFAULT '', feed_last_modified TEXT NOT NULL DEFAULT '');
    CREATE TABLE friend_feed_items (id INTEGER PRIMARY KEY AUTOINCREMENT, friend_id INTEGER NOT NULL REFERENCES friend_links(id) ON DELETE CASCADE, item_guid TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', published_at TEXT NOT NULL DEFAULT (datetime('now')), fetched_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(friend_id, item_guid));
    CREATE TABLE post_versions (id INTEGER PRIMARY KEY, post_id INTEGER, title TEXT, content TEXT, excerpt TEXT, created_at TEXT);
    CREATE TABLE reactions (id INTEGER PRIMARY KEY, post_slug TEXT, type TEXT, ip_hash TEXT, created_at TEXT);
    CREATE TABLE visits (id INTEGER PRIMARY KEY, path TEXT, country TEXT, referer_domain TEXT, device_type TEXT, created_at TEXT);
    CREATE TABLE content_locks (kind TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (kind, name));
    CREATE TABLE unlock_attempts (key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (key, window_start));
    CREATE TABLE daily_views (date TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE audit_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, trigger TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'completed', total_posts INTEGER NOT NULL DEFAULT 0, checked_urls INTEGER NOT NULL DEFAULT 0, broken_count INTEGER NOT NULL DEFAULT 0, review_count INTEGER NOT NULL DEFAULT 0, stale_count INTEGER NOT NULL DEFAULT 0, summary_json TEXT NOT NULL DEFAULT '{}', started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT);
    CREATE TABLE audit_issues (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES audit_runs(id) ON DELETE CASCADE, type TEXT NOT NULL, post_slug TEXT NOT NULL, post_title TEXT NOT NULL DEFAULT '', target TEXT NOT NULL, status_code INTEGER, detail TEXT NOT NULL DEFAULT '', ignored INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE subscribers (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', token_hash TEXT NOT NULL DEFAULT '', confirmed_at TEXT, unsubscribed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE post_newsletter_dispatches (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, post_slug TEXT NOT NULL, post_title TEXT NOT NULL DEFAULT '', sent_count INTEGER NOT NULL DEFAULT 0, failed_count INTEGER NOT NULL DEFAULT 0, sent_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(post_id));
    CREATE TABLE webmentions (id INTEGER PRIMARY KEY AUTOINCREMENT, post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE, source_url TEXT NOT NULL, target_url TEXT NOT NULL, source_title TEXT NOT NULL DEFAULT '', author_name TEXT NOT NULL DEFAULT '', excerpt TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', verified_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(source_url, target_url));
    CREATE TABLE webmention_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE, target_url TEXT NOT NULL, endpoint_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'sent', http_status INTEGER, detail TEXT NOT NULL DEFAULT '', sent_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(post_slug, target_url));
    CREATE TABLE post_links (id INTEGER PRIMARY KEY AUTOINCREMENT, source_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, target_slug TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(source_post_id, target_slug));
  `);
  return sqlite;
}

export function createTrackingMockD1(sqlite: DatabaseSync = createBaselineSqlite()) {
  const queries: string[] = [];

  const d1 = {
    prepare(query: string) {
      return {
        _query: query,
        _params: [] as unknown[],
        bind(...params: unknown[]) {
          this._params = params;
          return this;
        },
        async run() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const results = stmt.all(...(this._params as never[]));
          return { results, success: true, meta: { changes: 0 } };
        },
        async all() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const results = stmt.all(...(this._params as never[]));
          return { results, success: true, meta: { changes: 0 } };
        },
        async raw() {
          queries.push(this._query);
          const stmt = sqlite.prepare(this._query);
          const rows = stmt.all(...(this._params as never[])) as Record<string, unknown>[];
          return rows.map((row) => Object.values(row));
        },
      };
    },
  };

  return { d1, queries, sqlite };
}
