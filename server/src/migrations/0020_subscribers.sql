-- P2.4 极简邮件订阅（双确认 Resend Newsletter）与文章推送记录（D1 / SQLite）
CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  token_hash TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT,
  unsubscribed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS subscribers_status_idx ON subscribers(status, id DESC);
CREATE INDEX IF NOT EXISTS subscribers_token_hash_idx ON subscribers(token_hash);

CREATE TABLE IF NOT EXISTS post_newsletter_dispatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  post_slug TEXT NOT NULL,
  post_title TEXT NOT NULL DEFAULT '',
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS post_newsletter_dispatches_post_idx ON post_newsletter_dispatches(post_id);
CREATE INDEX IF NOT EXISTS post_newsletter_dispatches_sent_idx ON post_newsletter_dispatches(sent_at DESC, id DESC);
