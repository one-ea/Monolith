-- P2.2: 双向链接与知识图谱索引表（post_links）
-- 用于在文章保存/发布/恢复时增量维护 wikilink 引用边，避免 /api/graph 每次全表扫正文。
CREATE TABLE IF NOT EXISTS post_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  target_slug TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS post_links_source_target_idx ON post_links(source_post_id, target_slug);
CREATE INDEX IF NOT EXISTS post_links_target_slug_idx ON post_links(target_slug);
