-- P2.5 IndieWeb Webmention（接收审核队列与外发记录表，D1 / SQLite）
CREATE TABLE IF NOT EXISTS webmentions (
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
);

CREATE UNIQUE INDEX IF NOT EXISTS webmentions_source_target_idx ON webmentions(source_url, target_url);
CREATE INDEX IF NOT EXISTS webmentions_post_status_idx ON webmentions(post_slug, status, id DESC);

CREATE TABLE IF NOT EXISTS webmention_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_slug TEXT NOT NULL REFERENCES posts(slug) ON DELETE CASCADE,
  target_url TEXT NOT NULL,
  endpoint_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent',
  http_status INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS webmention_outbox_post_target_idx ON webmention_outbox(post_slug, target_url);
CREATE INDEX IF NOT EXISTS webmention_outbox_sent_idx ON webmention_outbox(sent_at DESC, id DESC);
