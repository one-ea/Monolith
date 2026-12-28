ALTER TABLE friend_links ADD COLUMN feed_url TEXT NOT NULL DEFAULT '';
ALTER TABLE friend_links ADD COLUMN feed_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE friend_links ADD COLUMN feed_last_fetched_at TEXT;
ALTER TABLE friend_links ADD COLUMN feed_last_error TEXT NOT NULL DEFAULT '';
ALTER TABLE friend_links ADD COLUMN feed_etag TEXT NOT NULL DEFAULT '';
ALTER TABLE friend_links ADD COLUMN feed_last_modified TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS friend_feed_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  friend_id INTEGER NOT NULL REFERENCES friend_links(id) ON DELETE CASCADE,
  item_guid TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT (datetime('now')),
  fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS friend_feed_items_guid_idx ON friend_feed_items(friend_id, item_guid);
CREATE INDEX IF NOT EXISTS friend_feed_items_published_idx ON friend_feed_items(published_at DESC);
