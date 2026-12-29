import type {
  Comment,
  ContentLockKind,
  FriendLink,
  GuestbookMessage,
  IDatabase,
  Post,
} from "./storage/interfaces";
import { extractWikilinks, validateCustomThemeJson } from "@monolith/seo-core";
import { parseCreateNoteInput, parseUpdateNoteInput } from "./note-input";

export const MCP_SERVER_NAME = "monolith-blog";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_MAX_BODY_BYTES = 512 * 1024;
export const MCP_PROTOCOL_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

type JsonRpcId = string | number | null;
type JsonRpcRequest = {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: Record<string, unknown>;
};
type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export type McpToolAnnotations = {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
};

export type McpDeps = {
  db: IDatabase;
  siteOrigin: string;
  normalizeSettings: (input: unknown) => Record<string, string> | undefined;
  validateHomeLayoutJson: (value: unknown) => { ok: true; value: string } | { ok: false; error: string };
  extractFirstImage: (markdown: string) => string;
  onPostMutated?: (post: Post, action: "created" | "updated", isLocked: boolean) => Promise<void> | void;
};

const ALLOWED_SETTINGS_KEYS = new Set([
  "site_title",
  "site_tagline",
  "site_description",
  "site_og_image",
  "site_icon",
  "site_origin",
  "site_timezone",
  "site_theme_mode",
  "site_theme_design",
  "site_theme_accent",
  "custom_theme_json",
  "home_layout_json",
  "home_layout_visitor_diy",
  "author_name",
  "author_bio",
  "author_avatar",
  "social_github",
  "social_twitter",
  "social_email",
  "hero_eyebrow",
  "hero_subtitle",
  "hero_intro",
  "hero_badge_1",
  "hero_badge_2",
  "hero_badge_3",
  "rss_enabled",
  "comments_enabled",
  "guestbook_enabled",
  "friends_submission_enabled",
  "reactions_enabled",
  "indexnow_enabled",
  "robots_allow_default",
  "robots_extra_rules",
  "sitemap_include_archive",
  "sitemap_extra_urls",
]);

const SECRET_KEY_PATTERN = /(secret|token|password|api_?key|private)/i;
const FORBIDDEN_SLUGS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeSlug(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const slug = raw.trim();
  if (!slug || slug.length > 128) return false;
  if (FORBIDDEN_SLUGS.has(slug)) return false;
  if (slug !== raw || slug === "." || slug === ".." || slug.includes("..")) return false;
  for (let i = 0; i < slug.length; i += 1) {
    const code = slug.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
    const ch = slug[i];
    if (ch === "/" || ch === "\\" || ch === "#" || ch === "?") return false;
  }
  return true;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function asStringArray(value: unknown, maxCount: number, maxItemLen: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return undefined;
    const trimmed = item.trim().slice(0, maxItemLen);
    if (trimmed) out.push(trimmed);
    if (out.length >= maxCount) break;
  }
  return out;
}

function stripCommentPii<T extends Comment>(item: T): Omit<T, "authorEmail"> {
  const { authorEmail: _ignored, ...rest } = item;
  void _ignored;
  return rest;
}

function stripGuestbookPii(item: GuestbookMessage): Omit<GuestbookMessage, "authorEmail"> {
  const { authorEmail: _ignored, ...rest } = item;
  void _ignored;
  return rest;
}

function stripFriendPii(item: FriendLink): Omit<FriendLink, "ownerEmail"> {
  const { ownerEmail: _ignored, ...rest } = item;
  void _ignored;
  return rest;
}

function isScheduledPost(post: Pick<Post, "published" | "publishAt">): boolean {
  if (!post.published || !post.publishAt) return false;
  const ts = Date.parse(post.publishAt);
  return Number.isFinite(ts) && ts > Date.now();
}

function jsonText(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

const READ_ONLY: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_NON_DESTRUCTIVE: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const WRITE_IDEMPOTENT: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const DESTRUCTIVE: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

export const MCP_TOOLS: McpToolDefinition[] = [
  /* ── 文章 (7) ─────────────────────────────── */
  {
    name: "list_posts",
    description: "列出博客文章元信息（含草稿与定时发布），支持按状态与关键词筛选。",
    annotations: { title: "列出文章", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "published", "draft", "scheduled"], description: "筛选状态，默认 all" },
        query: { type: "string", description: "按标题、slug、分类或标签关键字过滤" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "返回条数上限，默认 30" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_post",
    description: "按 slug 获取单篇文章完整 Markdown 正文与访问锁类型（不返回密码哈希）。",
    annotations: { title: "读取文章", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "文章 slug" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "search_posts",
    description: "跨标题、摘要、正文、分类和标签搜索文章。",
    annotations: { title: "搜索文章", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "返回条数上限，默认 20" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "create_post",
    description: "创建新文章。默认存为草稿（published=false），需显式传 published=true 才会立即发布。",
    annotations: { title: "创建文章", ...WRITE_NON_DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "URL slug（禁止斜杠与 ..）" },
        title: { type: "string", description: "文章标题" },
        content: { type: "string", description: "Markdown 正文" },
        excerpt: { type: "string", description: "摘要" },
        tags: { type: "array", items: { type: "string" }, description: "标签数组（最多 20 项）" },
        category: { type: "string", description: "分类名" },
        published: { type: "boolean", description: "是否发布，默认 false（草稿）" },
        listed: { type: "boolean", description: "是否在公开列表展示，默认 true" },
        pinned: { type: "boolean", description: "是否置顶" },
        publishAt: { type: ["string", "null"], description: "定时发布 ISO 时间" },
        seriesSlug: { type: ["string", "null"], description: "所属专栏系列 slug" },
        seriesOrder: { type: "integer", minimum: 0, maximum: 9999, description: "系列排序号" },
        coverImage: { type: "string", description: "封面图 URL（留空自动提取首图）" },
        coverColor: { type: "string", description: "封面占位色" },
        cardWidth: { type: "integer", minimum: 25, maximum: 100, description: "卡片默认宽度百分比（25-100）" },
        cardHeight: { type: "integer", minimum: 140, maximum: 600, description: "卡片默认高度像素（140-600）" },
      },
      required: ["slug", "title", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "update_post",
    description: "按 slug 更新文章字段；正文变化或传 saveVersion=true 时自动保存修订版本快照。",
    annotations: { title: "更新文章", ...WRITE_IDEMPOTENT },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "目标文章 slug" },
        title: { type: "string" },
        content: { type: "string" },
        excerpt: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        category: { type: "string" },
        published: { type: "boolean" },
        listed: { type: "boolean" },
        pinned: { type: "boolean" },
        publishAt: { type: ["string", "null"] },
        seriesSlug: { type: ["string", "null"] },
        seriesOrder: { type: "integer", minimum: 0, maximum: 9999 },
        coverImage: { type: "string" },
        coverColor: { type: "string" },
        cardWidth: { type: "integer", minimum: 25, maximum: 100 },
        cardHeight: { type: "integer", minimum: 140, maximum: 600 },
        saveVersion: { type: "boolean", description: "是否强制创建修订快照" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "list_post_versions",
    description: "列出指定文章的历史修订版本元信息。",
    annotations: { title: "列出修订版本", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "文章 slug" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_post",
    description: "【高危操作】按 slug 删除指定文章。执行前请务必向用户二次确认。",
    annotations: { title: "删除文章", ...DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "待删除文章 slug" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },

  /* ── 碎碎念 (4) ───────────────────────────── */
  {
    name: "list_notes",
    description: "列出碎碎念短动态，可选是否包含未发布草稿。",
    annotations: { title: "列出碎碎念", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100, description: "返回条数上限，默认 20" },
        includeUnpublished: { type: "boolean", description: "是否包含未发布动态，默认 true" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_note",
    description: "发布或草拟一条碎碎念短动态（最长 1000 字）。",
    annotations: { title: "创建碎碎念", ...WRITE_NON_DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "动态正文" },
        mediaUrls: { type: "array", items: { type: "string" }, description: "图片地址（最多 9 张，支持 https/http 或 /cdn/）" },
        linkUrl: { type: "string", description: "附带链接（仅 http/https）" },
        linkTitle: { type: "string", description: "链接标题" },
        tags: { type: "array", items: { type: "string" }, description: "标签（最多 8 个）" },
        pinned: { type: "boolean", description: "是否置顶" },
        published: { type: "boolean", description: "是否立即公开，默认 true" },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    name: "update_note",
    description: "按 ID 更新碎碎念内容、标签、置顶或发布状态。",
    annotations: { title: "更新碎碎念", ...WRITE_IDEMPOTENT },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", minimum: 1 },
        content: { type: "string" },
        mediaUrls: { type: "array", items: { type: "string" } },
        linkUrl: { type: "string" },
        linkTitle: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        pinned: { type: "boolean" },
        published: { type: "boolean" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_note",
    description: "【高危操作】按 ID 删除碎碎念动态。执行前请向用户二次确认。",
    annotations: { title: "删除碎碎念", ...DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", minimum: 1 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },

  /* ── 独立页 (4) ───────────────────────────── */
  {
    name: "list_pages",
    description: "列出所有独立页面（关于页、自定义导航页等）。",
    annotations: { title: "列出独立页", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_page",
    description: "按 slug 获取独立页面完整内容。",
    annotations: { title: "读取独立页", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_page",
    description: "创建或更新独立页面。",
    annotations: { title: "创建或更新独立页", ...WRITE_IDEMPOTENT },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
        sortOrder: { type: "integer", minimum: 0, maximum: 9999 },
        published: { type: "boolean" },
        showInNav: { type: "boolean" },
      },
      required: ["slug", "title", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_page",
    description: "【高危操作】按 slug 删除独立页面。执行前请向用户二次确认。",
    annotations: { title: "删除独立页", ...DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },

  /* ── 评论与留言板 (4) ─────────────────────── */
  {
    name: "list_comments",
    description: "列出文章评论（已剥离读者邮箱），支持按审核状态筛选。",
    annotations: { title: "列出评论", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "pending", "approved"], description: "默认 all" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "默认 50" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "approve_comment",
    description: "审核通过指定 ID 的评论。",
    annotations: { title: "审核评论", ...WRITE_IDEMPOTENT },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", minimum: 1 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_comment",
    description: "【高危操作】永久删除指定 ID 的评论。执行前请向用户二次确认。",
    annotations: { title: "删除评论", ...DESTRUCTIVE },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", minimum: 1 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_guestbook",
    description: "列出留言板条目（已剥离读者邮箱）。",
    annotations: { title: "列出留言板", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "pending", "approved"], description: "默认 all" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "默认 50" },
      },
      additionalProperties: false,
    },
  },

  /* ── 友链 / 分类 / 统计 / 体检 / 设置 (6) ─── */
  {
    name: "list_friends",
    description: "列出友链条目（已剥离站长邮箱），支持按状态筛选。",
    annotations: { title: "列出友链", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "pending", "approved", "rejected"], description: "默认 all" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_taxonomy",
    description: "一次返回站点标签、分类与专栏系列汇总。",
    annotations: { title: "获取分类与标签", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_dashboard_stats",
    description: "获取站点仪表盘统计（文章/草稿/评论/友链计数、总浏览量、热门文章与近 14 日访问趋势）。",
    annotations: { title: "获取站点统计", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_audit_summary",
    description: "获取最近一次内容体检（死链、旧文、双链巡检）汇总与前 30 条问题。",
    annotations: { title: "获取内容体检摘要", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_site_settings",
    description: "读取站点非敏感设置（身份、主题、DIY 布局、SEO 与公开开关；自动过滤密钥字段）。",
    annotations: { title: "读取站点设置", ...READ_ONLY },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "update_site_settings",
    description: "批量更新受白名单允许的站点设置（含 home_layout_json 与 custom_theme_json 严格校验）。",
    annotations: { title: "更新站点设置", ...WRITE_IDEMPOTENT },
    inputSchema: {
      type: "object",
      properties: {
        settings: {
          type: "object",
          description: "键值对对象，值必须为字符串",
          additionalProperties: { type: "string" },
        },
      },
      required: ["settings"],
      additionalProperties: false,
    },
  },
];

export const MCP_TOOL_COUNT = MCP_TOOLS.length;

const MCP_RESOURCES = [
  {
    uri: "monolith://site/summary",
    name: "站点概览",
    description: "当前 Monolith 站点配置、文章与统计摘要",
    mimeType: "application/json",
  },
  {
    uri: "monolith://posts/recent",
    name: "近期已发布文章",
    description: "最近 10 篇公开文章标题、slug 与摘要",
    mimeType: "application/json",
  },
] as const;

function sanitizeSettingsForRead(all: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(all)) {
    if (SECRET_KEY_PATTERN.test(key)) continue;
    if (!ALLOWED_SETTINGS_KEYS.has(key)) continue;
    out[key] = value;
  }
  return out;
}

function summarizeLockKinds(locks: { kind: ContentLockKind; key: string }[]) {
  return {
    hasPassword: locks.some((lock) => lock.kind === "post"),
    inheritedLocks: locks
      .filter((lock) => lock.kind !== "post")
      .map((lock) => ({ kind: lock.kind, key: lock.key })),
  };
}

async function callTool(name: string, args: Record<string, unknown>, deps: McpDeps) {
  const { db } = deps;

  switch (name) {
    case "list_posts": {
      const status = asString(args.status) || "all";
      const query = (asString(args.query) || "").trim().toLowerCase();
      const limit = asInt(args.limit, 1, 100) ?? 30;
      const all = await db.getAllPosts();
      const filtered = all.filter((post) => {
        if (status === "published" && (!post.published || isScheduledPost(post))) return false;
        if (status === "draft" && post.published) return false;
        if (status === "scheduled" && !isScheduledPost(post)) return false;
        if (!query) return true;
        return (
          post.title.toLowerCase().includes(query) ||
          post.slug.toLowerCase().includes(query) ||
          (post.category || "").toLowerCase().includes(query) ||
          post.tags.some((t) => t.toLowerCase().includes(query))
        );
      });
      return jsonText({
        total: filtered.length,
        items: filtered.slice(0, limit).map((p) => ({
          id: p.id,
          slug: p.slug,
          title: p.title,
          excerpt: p.excerpt,
          category: p.category,
          tags: p.tags,
          published: p.published,
          listed: p.listed,
          pinned: p.pinned,
          publishAt: p.publishAt,
          seriesSlug: p.seriesSlug,
          viewCount: p.viewCount,
          hasPassword: Boolean(p.hasPassword),
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })),
      });
    }

    case "get_post": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const access = await db.getPostAccess(slug);
      if (!access) return toolError(`文章未找到: ${slug}`);
      return jsonText({
        ...access.post,
        ...summarizeLockKinds(access.locks),
      });
    }

    case "search_posts": {
      const query = (asString(args.query) || "").trim();
      if (!query) return toolError("query 不能为空");
      const limit = asInt(args.limit, 1, 50) ?? 20;
      const items = await db.searchPosts(query, limit);
      return jsonText({ query, count: items.length, items });
    }

    case "create_post": {
      const slug = args.slug;
      const title = (asString(args.title) || "").trim();
      const content = asString(args.content);
      if (!isSafeSlug(slug)) return toolError("无效的 slug（禁止斜杠、.. 或控制字符）");
      if (!title || title.length > 200) return toolError("title 不能为空且不能超过 200 字符");
      if (content === undefined || content.length > 200_000) return toolError("content 必须为字符串且不超过 200000 字符");

      const coverImage = asString(args.coverImage)?.trim() || deps.extractFirstImage(content);
      const created = await db.createPost({
        slug,
        title,
        content,
        excerpt: asString(args.excerpt)?.slice(0, 500),
        tags: asStringArray(args.tags, 20, 40),
        category: asString(args.category)?.trim().slice(0, 60),
        published: asBoolean(args.published) ?? false,
        listed: asBoolean(args.listed) ?? true,
        pinned: asBoolean(args.pinned),
        publishAt: args.publishAt === null ? null : asString(args.publishAt),
        seriesSlug: args.seriesSlug === null ? null : asString(args.seriesSlug)?.trim(),
        seriesOrder: asInt(args.seriesOrder, 0, 9999),
        coverImage,
        coverColor: asString(args.coverColor)?.slice(0, 40),
        cardWidth: asInt(args.cardWidth, 25, 100),
        cardHeight: asInt(args.cardHeight, 140, 600),
      });
      await db.syncPostLinks(created.id, extractWikilinks(created.content || "").map((ref) => ref.slug)).catch(() => {});
      const access = await db.getPostAccess(created.slug);
      const isLocked = (access?.locks.length ?? 0) > 0;
      await deps.onPostMutated?.(created, "created", isLocked);
      return jsonText({ created: true, post: created });
    }

    case "update_post": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const content = asString(args.content);
      if (content !== undefined && content.length > 200_000) {
        return toolError("content 不能超过 200000 字符");
      }
      const patch: Parameters<IDatabase["updatePost"]>[1] = {};
      const title = asString(args.title);
      if (title !== undefined) {
        if (!title.trim() || title.trim().length > 200) return toolError("title 不能为空且不能超过 200 字符");
        patch.title = title.trim();
      }
      if (content !== undefined) {
        patch.content = content;
        const cover = asString(args.coverImage);
        patch.coverImage = cover && cover.trim() ? cover.trim() : deps.extractFirstImage(content);
      } else if (asString(args.coverImage) !== undefined) {
        patch.coverImage = asString(args.coverImage)?.trim();
      }
      if (args.excerpt !== undefined) patch.excerpt = asString(args.excerpt)?.slice(0, 500);
      if (args.tags !== undefined) {
        const parsedTags = asStringArray(args.tags, 20, 40);
        if (!parsedTags) return toolError("tags 必须为字符串数组");
        patch.tags = parsedTags;
      }
      if (args.category !== undefined) patch.category = asString(args.category)?.trim().slice(0, 60);
      if (args.published !== undefined) patch.published = asBoolean(args.published);
      if (args.listed !== undefined) patch.listed = asBoolean(args.listed);
      if (args.pinned !== undefined) patch.pinned = asBoolean(args.pinned);
      if (args.publishAt !== undefined) patch.publishAt = args.publishAt === null ? null : asString(args.publishAt);
      if (args.seriesSlug !== undefined) patch.seriesSlug = args.seriesSlug === null ? null : asString(args.seriesSlug)?.trim();
      if (args.seriesOrder !== undefined) patch.seriesOrder = asInt(args.seriesOrder, 0, 9999);
      if (args.coverColor !== undefined) patch.coverColor = asString(args.coverColor)?.slice(0, 40);
      if (args.cardWidth !== undefined) patch.cardWidth = asInt(args.cardWidth, 25, 100);
      if (args.cardHeight !== undefined) patch.cardHeight = asInt(args.cardHeight, 140, 600);

      const previous = await db.getPostBySlug(slug);
      if (!previous) return toolError(`文章未找到: ${slug}`);
      const shouldSnapshot = Boolean(args.saveVersion) || (content !== undefined && content !== previous.content);
      if (shouldSnapshot) {
        await db.createPostVersion(slug).catch(() => {});
      }

      const updated = await db.updatePost(slug, patch);
      if (!updated) return toolError(`文章未找到: ${slug}`);
      await db.syncPostLinks(updated.id, extractWikilinks(updated.content || "").map((ref) => ref.slug)).catch(() => {});
      const access = await db.getPostAccess(updated.slug);
      const isLocked = (access?.locks.length ?? 0) > 0;
      await deps.onPostMutated?.(updated, "updated", isLocked);
      return jsonText({ updated: true, snapshotCreated: shouldSnapshot, post: updated });
    }

    case "list_post_versions": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const versions = await db.getPostVersions(slug);
      return jsonText({ slug, count: versions.length, versions });
    }

    case "delete_post": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const deleted = await db.deletePost(slug);
      if (!deleted) return toolError(`文章未找到: ${slug}`);
      return jsonText({ deleted: true, slug });
    }

    case "list_notes": {
      const limit = asInt(args.limit, 1, 100) ?? 20;
      const includeUnpublished = asBoolean(args.includeUnpublished) ?? true;
      const items = includeUnpublished
        ? await db.getAllNotes(limit)
        : await db.getPublishedNotes(limit);
      return jsonText({ count: items.length, items });
    }

    case "create_note": {
      const validated = parseCreateNoteInput(args);
      if (!validated.ok) return toolError(validated.error);
      const created = await db.createNote(validated.data);
      return jsonText({ created: true, note: created });
    }

    case "update_note": {
      const id = asInt(args.id, 1, Number.MAX_SAFE_INTEGER);
      if (!id) return toolError("无效的 id 参数");
      const validated = parseUpdateNoteInput(args);
      if (!validated.ok) return toolError(validated.error);
      const updated = await db.updateNote(id, validated.data);
      if (!updated) return toolError(`碎碎念不存在: ${id}`);
      return jsonText({ updated: true, note: updated });
    }

    case "delete_note": {
      const id = asInt(args.id, 1, Number.MAX_SAFE_INTEGER);
      if (!id) return toolError("无效的 id 参数");
      const deleted = await db.deleteNote(id);
      if (!deleted) return toolError(`碎碎念不存在: ${id}`);
      return jsonText({ deleted: true, id });
    }

    case "list_pages": {
      const pages = await db.getAllPages();
      return jsonText({ count: pages.length, items: pages });
    }

    case "get_page": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const page = await db.getPageBySlug(slug);
      if (!page) return toolError(`页面未找到: ${slug}`);
      return jsonText(page);
    }

    case "upsert_page": {
      const slug = args.slug;
      const title = (asString(args.title) || "").trim();
      const content = asString(args.content);
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      if (!title || title.length > 120) return toolError("title 不能为空且不能超过 120 字符");
      if (content === undefined || content.length > 200_000) return toolError("content 必须为字符串且不超过 200000 字符");
      const result = await db.upsertPage({
        slug,
        title,
        content,
        sortOrder: asInt(args.sortOrder, 0, 9999),
        published: asBoolean(args.published) ?? true,
        showInNav: asBoolean(args.showInNav) ?? false,
      });
      return jsonText({ success: true, slug, action: result.action });
    }

    case "delete_page": {
      const slug = args.slug;
      if (!isSafeSlug(slug)) return toolError("无效的 slug 参数");
      const deleted = await db.deletePage(slug);
      if (!deleted) return toolError(`页面未找到: ${slug}`);
      return jsonText({ deleted: true, slug });
    }

    case "list_comments": {
      const status = asString(args.status) || "all";
      const limit = asInt(args.limit, 1, 100) ?? 50;
      const comments = await db.getAllComments();
      const filtered = comments
        .filter((item) => {
          if (status === "pending") return !item.approved;
          if (status === "approved") return item.approved;
          return true;
        })
        .slice(0, limit)
        .map(stripCommentPii);
      return jsonText({ count: filtered.length, items: filtered });
    }

    case "approve_comment": {
      const id = asInt(args.id, 1, Number.MAX_SAFE_INTEGER);
      if (!id) return toolError("无效的 id 参数");
      const result = await db.approveComment(id);
      if (!result.found) return toolError(`评论未找到: ${id}`);
      return jsonText({ approved: true, becameApproved: result.becameApproved, id });
    }

    case "delete_comment": {
      const id = asInt(args.id, 1, Number.MAX_SAFE_INTEGER);
      if (!id) return toolError("无效的 id 参数");
      const deleted = await db.deleteComment(id);
      if (!deleted) return toolError(`评论未找到: ${id}`);
      return jsonText({ deleted: true, id });
    }

    case "list_guestbook": {
      const status = asString(args.status) || "all";
      const limit = asInt(args.limit, 1, 100) ?? 50;
      const items = await db.getAllGuestbookMessages(limit);
      const filtered = items
        .filter((item) => {
          if (status === "pending") return !item.approved;
          if (status === "approved") return item.approved;
          return true;
        })
        .map(stripGuestbookPii);
      return jsonText({ count: filtered.length, items: filtered });
    }

    case "list_friends": {
      const status = asString(args.status) || "all";
      const all = await db.getAllFriendLinks();
      const filtered = all
        .filter((item) => status === "all" || item.status === status)
        .map(stripFriendPii);
      return jsonText({ count: filtered.length, items: filtered });
    }

    case "list_taxonomy": {
      const [tags, categories, posts] = await Promise.all([
        db.getAllTags(),
        db.getCategories(),
        db.getAllPosts(),
      ]);
      const seriesMap = new Map<string, number>();
      for (const post of posts) {
        if (post.seriesSlug) {
          seriesMap.set(post.seriesSlug, (seriesMap.get(post.seriesSlug) || 0) + 1);
        }
      }
      const series = Array.from(seriesMap.entries()).map(([slug, count]) => ({ slug, count }));
      return jsonText({ tags, categories, series });
    }

    case "get_dashboard_stats": {
      const [posts, comments, friends, viewStats, totalViews, dailyViews] = await Promise.all([
        db.getAllPosts(),
        db.getAllComments(),
        db.getAllFriendLinks(),
        db.getViewStats(10),
        db.getTotalViews(),
        db.getDailyViews(14),
      ]);
      const publishedCount = posts.filter((p) => p.published && !isScheduledPost(p)).length;
      const draftCount = posts.filter((p) => !p.published).length;
      const scheduledCount = posts.filter((p) => isScheduledPost(p)).length;
      const pendingComments = comments.filter((c) => !c.approved).length;
      const pendingFriends = friends.filter((f) => f.status === "pending").length;
      return jsonText({
        posts: { total: posts.length, published: publishedCount, draft: draftCount, scheduled: scheduledCount },
        comments: { total: comments.length, pending: pendingComments },
        friends: { total: friends.length, pending: pendingFriends },
        views: { totalViews, topPosts: viewStats.topPosts, last14Days: dailyViews },
      });
    }

    case "get_audit_summary": {
      const latest = await db.getAuditRunWithIssues();
      if (!latest) return jsonText({ hasRun: false, message: "尚未执行过内容体检" });
      return jsonText({
        hasRun: true,
        run: latest.run,
        issueCount: latest.issues.length,
        issues: latest.issues.slice(0, 30),
      });
    }

    case "get_site_settings": {
      const all = await db.getSettings();
      return jsonText(sanitizeSettingsForRead(all));
    }

    case "update_site_settings": {
      const raw = args.settings;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return toolError("settings 必须是键值对对象");
      }
      const patch: Record<string, string> = {};
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (FORBIDDEN_SLUGS.has(key) || SECRET_KEY_PATTERN.test(key) || !ALLOWED_SETTINGS_KEYS.has(key)) {
          return toolError(`不允许通过 MCP 修改设置项: ${key}`);
        }
        if (typeof value !== "string") {
          return toolError(`设置项 ${key} 的值必须是字符串`);
        }
        const limit = key === "custom_theme_json" ? 32_768 : key === "home_layout_json" ? 16_384 : 4_000;
        if (value.length > limit) {
          return toolError(`设置项 ${key} 超出长度上限 (${limit})`);
        }
        if (key === "home_layout_json") {
          const checked = deps.validateHomeLayoutJson(value);
          if (!checked.ok) return toolError(checked.error);
          patch[key] = checked.value;
          continue;
        }
        if (key === "custom_theme_json" && value.trim()) {
          const checked = validateCustomThemeJson(value);
          if (!checked.ok) return toolError(checked.error);
        }
        patch[key] = value;
      }
      const normalized = deps.normalizeSettings(patch) || {};
      await db.saveSettings(normalized);
      return jsonText({ updated: true, keys: Object.keys(normalized) });
    }

    default:
      return null;
  }
}

async function readResource(uri: string, deps: McpDeps) {
  const { db } = deps;
  if (uri === "monolith://site/summary") {
    const [settings, posts, tags, categories, totalViews] = await Promise.all([
      db.getSettings(),
      db.getAllPosts(),
      db.getAllTags(),
      db.getCategories(),
      db.getTotalViews(),
    ]);
    const payload = {
      siteOrigin: deps.siteOrigin,
      title: settings.site_title || "Monolith",
      tagline: settings.site_tagline || "",
      themeMode: settings.site_theme_mode || "dark",
      themeDesign: settings.site_theme_design || "classic",
      posts: {
        total: posts.length,
        published: posts.filter((p) => p.published && !isScheduledPost(p)).length,
        drafts: posts.filter((p) => !p.published).length,
      },
      tagsCount: tags.length,
      categoriesCount: categories.length,
      totalViews,
    };
    return {
      contents: [{ uri, mimeType: "application/json", text: JSON.stringify(payload, null, 2) }],
    };
  }

  if (uri === "monolith://posts/recent") {
    const recent = await db.getRecentPublishedPosts(10, { includeContent: false });
    return {
      contents: [{ uri, mimeType: "application/json", text: JSON.stringify(recent, null, 2) }],
    };
  }

  return null;
}

async function handleSingleRpc(msg: unknown, deps: McpDeps): Promise<JsonRpcResponse | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  const req = msg as JsonRpcRequest;
  const hasId = req.id !== undefined;
  const id: JsonRpcId = hasId ? req.id! : null;

  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
  }

  const params = req.params && typeof req.params === "object" && !Array.isArray(req.params)
    ? req.params
    : {};

  // Notifications have no id and require no JSON-RPC response body.
  if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
    return null;
  }

  switch (req.method) {
    case "initialize": {
      const requestedVersion = asString(params.protocolVersion);
      const negotiated = MCP_PROTOCOL_VERSIONS.includes(requestedVersion as (typeof MCP_PROTOCOL_VERSIONS)[number])
        ? requestedVersion!
        : "2025-03-26";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
          },
          serverInfo: {
            name: MCP_SERVER_NAME,
            version: MCP_SERVER_VERSION,
          },
          instructions: [
            `Monolith 博客内置远程 MCP 服务器（共 ${MCP_TOOL_COUNT} 个工具）。`,
            "create_post 默认创建草稿，需显式传 published=true 才会立即发布。",
            "标有【高危操作】的删除类工具执行前请向用户二次确认。",
          ].join("\n"),
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };

    case "tools/call": {
      const toolName = asString(params.name);
      if (!toolName) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Missing tool name" } };
      }
      const rawArgs = params.arguments;
      if (rawArgs !== undefined && (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool arguments must be an object" } };
      }
      const toolArgs = (rawArgs || {}) as Record<string, unknown>;
      try {
        const result = await callTool(toolName, toolArgs, deps);
        if (result === null) {
          return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${toolName}` } };
        }
        return { jsonrpc: "2.0", id, result };
      } catch (err) {
        const message = err instanceof Error ? err.message : "工具执行失败";
        return { jsonrpc: "2.0", id, result: toolError(message) };
      }
    }

    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };

    case "resources/read": {
      const uri = asString(params.uri);
      if (!uri) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Missing resource uri" } };
      }
      const result = await readResource(uri, deps);
      if (!result) {
        return { jsonrpc: "2.0", id, error: { code: -32002, message: `Resource not found: ${uri}` } };
      }
      return { jsonrpc: "2.0", id, result };
    }

    default:
      if (!hasId) return null;
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${req.method}` } };
  }
}

export async function handleMcpHttpRequest(request: Request, deps: McpDeps): Promise<Response> {
  const baseHeaders = {
    "Cache-Control": "no-store",
    "Vary": "Authorization",
  };

  if (request.method === "GET") {
    return new Response(JSON.stringify({ error: "此端点为无状态 Streamable HTTP MCP，请使用 POST" }), {
      status: 405,
      headers: {
        ...baseHeaders,
        "Allow": "POST, DELETE, OPTIONS",
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  }

  if (request.method === "DELETE") {
    return new Response(null, { status: 204, headers: baseHeaders });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
      status: 405,
      headers: {
        ...baseHeaders,
        "Allow": "POST, DELETE, OPTIONS",
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  }

  const contentLength = Number.parseInt(request.headers.get("content-length") || "", 10);
  if (Number.isFinite(contentLength) && contentLength > MCP_MAX_BODY_BYTES) {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request payload too large" } }),
      { status: 413, headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" } },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Failed to read request body" } }),
      { status: 400, headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" } },
    );
  }

  if (new TextEncoder().encode(rawBody).byteLength > MCP_MAX_BODY_BYTES) {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request payload too large" } }),
      { status: 413, headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" } },
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }),
      { status: 400, headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" } },
    );
  }

  if (Array.isArray(payload)) {
    if (payload.length === 0 || payload.length > 20) {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid batch size" } }),
        { status: 400, headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" } },
      );
    }
    const responses = (await Promise.all(payload.map((item) => handleSingleRpc(item, deps)))).filter(
      (item): item is JsonRpcResponse => item !== null,
    );
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: baseHeaders });
    }
    return new Response(JSON.stringify(responses), {
      status: 200,
      headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const single = await handleSingleRpc(payload, deps);
  if (single === null) {
    return new Response(null, { status: 202, headers: baseHeaders });
  }
  return new Response(JSON.stringify(single), {
    status: 200,
    headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}
