-- P3.1 石碑风化报告：巡检记录与问题明细表（D1 / SQLite）
CREATE TABLE IF NOT EXISTS audit_runs (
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
);

CREATE INDEX IF NOT EXISTS audit_runs_started_idx ON audit_runs(started_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS audit_issues (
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
);

CREATE INDEX IF NOT EXISTS audit_issues_run_idx ON audit_issues(run_id, ignored, id);
