import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { runWrangler as runWranglerCli } from "./lib/wrangler-cli.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverRoot = resolve(projectRoot, "server");

function parseArgs(argv) {
  const options = {
    mode: "local",
    database: "",
    env: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--remote") {
      options.mode = "remote";
      continue;
    }

    if (arg === "--local") {
      options.mode = "local";
      continue;
    }

    if (arg === "--database") {
      options.database = argv[i + 1] || options.database;
      i += 1;
      continue;
    }

    if (arg === "--env") {
      options.env = argv[i + 1] || "";
      i += 1;
    }
  }

  if (options.env && !/^[A-Za-z0-9_-]+$/.test(options.env)) {
    console.error(`\n[error] 无效的 --env 参数：${options.env}`);
    process.exit(1);
  }

  if (!options.database) {
    options.database = options.env === "dev" ? "monolith-db-dev" : "monolith-db";
  }

  return options;
}

function runWrangler(args, title) {
  let result;
  try {
    result = runWranglerCli(args, { cwd: serverRoot, stdio: "pipe" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`\n[error] ${title} 失败：${detail}`);
    process.exit(1);
  }

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  return `${result.stdout || ""}\n${result.stderr || ""}`;
}

function d1Scope(mode) {
  return mode === "remote" ? "--remote" : "--local";
}

function envArgs(options) {
  return options.env ? ["--env", options.env] : [];
}

function queryTableColumns(options, table) {
  const output = runWrangler(
    [
      "d1",
      "execute",
      options.database,
      d1Scope(options.mode),
      ...envArgs(options),
      "--yes",
      "--json",
      "--command",
      `SELECT name FROM pragma_table_info('${table}');`,
    ],
    `读取 ${table} 表结构`,
  );

  try {
    const start = output.indexOf("[");
    const end = output.lastIndexOf("]");
    if (start === -1 || end === -1 || end <= start) throw new Error("wrangler 未返回 JSON 数组");
    const parsed = JSON.parse(output.slice(start, end + 1));
    const rows = parsed?.[0]?.results ?? [];
    return new Set(rows.map((row) => row.name).filter(Boolean));
  } catch {
    return new Set(output.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []);
  }
}

function addColumn(options, table, column) {
  runWrangler(
    [
      "d1",
      "execute",
      options.database,
      d1Scope(options.mode),
      ...envArgs(options),
      "--yes",
      "--command",
      `ALTER TABLE ${table} ADD COLUMN ${column.sql};`,
    ],
    `补全 ${table}.${column.name}`,
  );
}

/* 各表的历史兼容列（与 server/src/migrations 及适配器 ensure*Table 保持一致） */
const RECONCILE_COLUMNS = {
  posts: [
    { name: "view_count", sql: "view_count INTEGER NOT NULL DEFAULT 0" },
    { name: "pinned", sql: "pinned INTEGER NOT NULL DEFAULT 0" },
    { name: "publish_at", sql: "publish_at TEXT" },
    { name: "cover_image", sql: "cover_image TEXT DEFAULT ''" },
    { name: "series_slug", sql: "series_slug TEXT" },
    { name: "series_order", sql: "series_order INTEGER NOT NULL DEFAULT 0" },
    { name: "category", sql: "category TEXT DEFAULT ''" },
    { name: "card_width", sql: "card_width INTEGER NOT NULL DEFAULT 100" },
    { name: "card_height", sql: "card_height INTEGER NOT NULL DEFAULT 220" },
  ],
  comments: [
    { name: "parent_id", sql: "parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE" },
    { name: "is_admin", sql: "is_admin INTEGER NOT NULL DEFAULT 0" },
  ],
  friend_links: [
    { name: "feed_url", sql: "feed_url TEXT NOT NULL DEFAULT ''" },
    { name: "feed_enabled", sql: "feed_enabled INTEGER NOT NULL DEFAULT 0" },
    { name: "feed_last_fetched_at", sql: "feed_last_fetched_at TEXT" },
    { name: "feed_last_error", sql: "feed_last_error TEXT NOT NULL DEFAULT ''" },
    { name: "feed_etag", sql: "feed_etag TEXT NOT NULL DEFAULT ''" },
    { name: "feed_last_modified", sql: "feed_last_modified TEXT NOT NULL DEFAULT ''" },
  ],
};

const options = parseArgs(process.argv.slice(2));
console.log(`[info] D1 schema reconcile: ${options.database} (${options.mode}${options.env ? `, env=${options.env}` : ""})`);

const postsColumns = queryTableColumns(options, "posts");
if (postsColumns.size === 0) {
  console.log("[skip] posts 表不存在，请先执行数据库迁移。");
  process.exit(0);
}

let repaired = [];

for (const [table, columns] of Object.entries(RECONCILE_COLUMNS)) {
  const existing = queryTableColumns(options, table);

  if (existing.size === 0 && table !== "posts") {
    console.log(`[warn] ${table} 表不存在，跳过补列（请先运行 npm run db:migrate:local 或远程迁移）。`);
    continue;
  }

  const missing = columns.filter((column) => !existing.has(column.name));
  if (missing.length === 0) {
    console.log(`[ok] ${table} 表列已完整，无需补全。`);
    continue;
  }

  for (const column of missing) {
    addColumn(options, table, column);
  }
  console.log(`[ok] 已补全 ${table} 表列：${missing.map((column) => column.name).join(", ")}`);
  repaired.push(...missing.map((column) => `${table}.${column.name}`));
}

if (repaired.length === 0) {
  console.log("[ok] 所有表列已完整。");
}

// 访问控制表：0015 迁移会创建；这里再跑一次幂等 DDL，
// 保证 --skip-migrate 的部署或旧库也能拿到表。
runWrangler(
  [
    "d1",
    "execute",
    options.database,
    d1Scope(options.mode),
    ...envArgs(options),
    "--yes",
    "--command",
    `CREATE TABLE IF NOT EXISTS content_locks (
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (kind, name)
    );
    CREATE INDEX IF NOT EXISTS content_locks_kind_idx ON content_locks(kind);
    CREATE TABLE IF NOT EXISTS unlock_attempts (
      key TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (key, window_start)
    );
    CREATE INDEX IF NOT EXISTS unlock_attempts_window_idx ON unlock_attempts(window_start);
    CREATE TABLE IF NOT EXISTS notes (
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
    );
    CREATE INDEX IF NOT EXISTS notes_published_pinned_created_idx ON notes(published, pinned, id DESC);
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
    CREATE TABLE IF NOT EXISTS post_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      target_slug TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS post_links_source_target_idx ON post_links(source_post_id, target_slug);
    CREATE INDEX IF NOT EXISTS post_links_target_slug_idx ON post_links(target_slug);`,
  ],
  "补齐访问控制表、碎碎念表、友链聚合表、内容风化巡检表、邮件订阅表、Webmention 表与双向链接索引表"
);
