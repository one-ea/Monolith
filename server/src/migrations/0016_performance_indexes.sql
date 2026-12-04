-- 0016: 为高频文章列表、访问分析时间窗口和版本历史查询补充索引

CREATE INDEX IF NOT EXISTS posts_published_pinned_created_idx ON posts(published, listed, pinned, created_at);
CREATE INDEX IF NOT EXISTS visits_created_at_idx ON visits(created_at);
CREATE INDEX IF NOT EXISTS post_versions_post_created_idx ON post_versions(post_id, created_at);
