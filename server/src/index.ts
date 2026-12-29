/* ──────────────────────────────────────────────
   Monolith 博客后端 API
   路由层 — 只依赖 IDatabase / IObjectStorage 接口
   底层实现通过环境变量 DB_PROVIDER / STORAGE_PROVIDER 切换
   ────────────────────────────────────────────── */

import { Hono } from "hono";
import { buildCommentReplyEmail, shouldNotifyCommentReply } from "./comment-notifications";
import { toCommentReplyErrorResponse, toPublicCommentSubmissionErrorResponse } from "./comment-reply-errors";
import { parsePublicCommentInput } from "./public-comment-input";
import { cors } from "hono/cors";
import { sign } from "hono/jwt";
import type { Context } from "hono";
import { createDatabase, createObjectStorage, createImgbedAdapter } from "./storage/factory";
import { ImgbedAdapter } from "./storage/object/imgbed";
import type { CreateFriendLinkInput, CreatePostInput, ContentLockKind, FriendLink, IDatabase, PostAccess, PostLock } from "./storage/interfaces";
import type { IObjectStorage } from "./storage/interfaces";
import {
  fingerprintPasswordHash,
  hashPassword,
  normalizePassword,
  resolvePbkdf2Iterations,
  shortHash,
  verifyPassword,
} from "./security/password";
import { secretEquals } from "./security/secret-compare";
import { authenticateAdminBearer, type AdminJwtPayload } from "./security/admin-auth";
import { handleMcpHttpRequest, MCP_TOOL_COUNT } from "./mcp";
import { isSafeOutboundHttpsUrl, validateWebdavTarget } from "./security/outbound-url";
import {
  createUnlockToken,
  getUnlockSecret,
  grantsSatisfyLock,
  readUnlockProof,
  resolveUnlockTtlSeconds,
  setUnlockCookie,
  verifyUnlockToken,
  type UnlockGrant,
} from "./security/unlock-token";
import { writeAnalyticsPoint, isWebsiteAllowed } from "./analytics/ae-tracker";
import { queryAEAnalytics } from "./analytics/ae-query";
import { attachAnalyticsInsights } from "./analytics/insights";
import { parseCreateNoteInput, parseUpdateNoteInput } from "./note-input";
import { syncDueFriendFeeds, syncSingleFriendFeed } from "./friend-feeds";
import {
  AUDIT_DIGEST_EMAIL_KEY,
  AUDIT_DIGEST_ENABLED_KEY,
  AUDIT_IGNORE_DOMAINS_KEY,
  runContentAudit,
  sendAuditWeeklyDigest,
} from "./content-audit";
import {
  buildConfirmSubscriptionEmail,
  dispatchPostNewsletter,
  generateNewsletterToken,
  getNewsletterSecret,
  hashNewsletterToken,
  NEWSLETTER_ENABLED_KEY,
  NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE,
  NEWSLETTER_TURNSTILE_KEY,
  normalizeSubscriberEmail,
  parseUnsubscribeTokenId,
  sendResendSingleEmail,
  verifyUnsubscribeToken,
} from "./newsletter";
import {
  receiveWebmention,
  sendWebmentionsForPost,
  WEBMENTION_ENABLED_KEY,
  WEBMENTION_OUTBOUND_ENABLED_KEY,
} from "./webmentions";
import {
  buildPublicLinkGraph, countContentChars, diffMarkdown, extractWikilinks, netContentDelta,
  normalizeRssOrigin, parseIgnoredAuditDomains, renderLlmsTxt, renderLlmsFullTxt, renderNotesRssFeed, renderRssFeed,
  RSS_CACHE_CONTROL, RSS_CONTENT_TYPE, RSS_DATA_FORMAT, validateCustomThemeJson, type RssFeed,
} from "@monolith/seo-core";

/* ── 类型定义 ──────────────────────────────── */
type Bindings = {
  DB: D1Database;
  BUCKET: R2Bucket;
  AE?: AnalyticsEngineDataset; // Cloudflare Analytics Engine（CF 专属，可选）
  ADMIN_PASSWORD: string;
  JWT_SECRET: string;
  MCP_API_TOKEN?: string; // 可选：非过期服务令牌（MCP / 无头自动化接入 /api/admin/*，建议高熵随机串）
  REACTION_SALT?: string;
  TURNSTILE_SECRET?: string; // Cloudflare Turnstile 服务端校验密钥（登录防爆破）
  DB_PROVIDER?: string;
  AUTO_SCHEMA_MIGRATION?: string;
  STORAGE_PROVIDER?: string;
  WEBHOOK_URLS?: string; // 逗号分隔的 Webhook 目标地址
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ADMIN_EMAIL?: string;
  SITE_ORIGIN?: string; // 对外公开域名（如 https://monolith-client.pages.dev），用于 sitemap/robots/RSS
  CLOUDFLARE_ACCOUNT_ID?: string; // AE GraphQL 查询用
  CLOUDFLARE_API_TOKEN?: string; // AE GraphQL 查询用（需要 Account Analytics:Read 权限）
  CLOUDFLARE_ZONE_ID?: string; // 可选：锁变更后清理区域缓存
  ANALYTICS_WEBSITE_WHITELIST?: string; // 站点白名单，格式: domain1|domain2 (空=放行所有)
  UNLOCK_SECRET?: string; // 解锁 token 独立签名密钥（缺省时从 JWT_SECRET 派生域分离 key）
  UNLOCK_PBKDF2_ITERATIONS?: string; // 访问密码 PBKDF2 迭代次数
  UNLOCK_TTL_HOURS?: string; // 解锁凭证有效期（1-168 小时）
};

type Variables = {
  jwtPayload: AdminJwtPayload;
  db: IDatabase;
  storage: IObjectStorage;
  requestSettings: Record<string, string>;
};

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
type AppContext = Context<{ Bindings: Bindings; Variables: Variables }>;

/* ── 全局中间件 ────────────────────────────── */
app.use("*", cors({
  origin: (origin) => origin || "*",
  allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "Mcp-Session-Id", "MCP-Protocol-Version"],
}));

app.use("*", async (c, next) => {
  await next();
  const headers = c.res.headers;
  headers.set("X-Content-Type-Options", "nosniff");
  // /cdn/ 是公开媒体直链：正文以 iframe 内嵌 PDF 预览（markdown 渲染），
  // 生产拓扑下 Pages 与 Workers 常为跨源，DENY 会连自家嵌入一起拒绝。
  // 媒体本身可被 <img> 跨源热链，iframe 豁免不扩大暴露面。
  if (!c.req.path.startsWith("/cdn/")) {
    headers.set("X-Frame-Options", "DENY");
  }
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (c.req.url.startsWith("https://")) {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }
});

// 注入存储实例到上下文（每次请求创建 — 在边缘环境中是无状态的）
// /api/health 与 /api/edge 不依赖数据库与对象存储；/cdn/* 仅依赖对象存储，避免无谓触发数据库初始化
app.use("*", async (c, next) => {
  if (c.req.path === "/api/health" || c.req.path === "/api/edge") {
    await next();
    return;
  }
  c.set("storage", createObjectStorage(c.env as unknown as Record<string, unknown>));
  if (!c.req.path.startsWith("/cdn/")) {
    c.set("db", await createDatabase(c.env as unknown as Record<string, unknown>));
  }
  await next();
});

// 边缘缓存策略：针对公开 API 的 GET 请求应用缓存
app.use("*", async (c, next) => {
  await next();
  const path = c.req.path;
  
  // 排除非 GET 请求、后台接口、以及请求失败的情况
  if (
    c.req.method !== "GET"
    || c.res.status !== 200
    || path.startsWith("/api/admin")
    || path.startsWith("/api/auth")
  ) return;
  
  // 仅对未设置 Cache-Control 的 /api/ 开始的公开端点设置缓存
  if (path.startsWith("/api/") && !c.res.headers.has("Cache-Control")) {
    c.res.headers.set("Cache-Control", "public, max-age=15, s-maxage=60, stale-while-revalidate=30");
  }
});

/* ── Webhook 通知辅助函数 ──────────────────────────── */
async function fetchWebhookSafely(url: string, body: string): Promise<Response> {
  if (!isSafeOutboundHttpsUrl(url)) {
    throw new Error("仅允许 HTTPS 外部 Webhook 地址");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      redirect: "manual",
      signal: controller.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      throw new Error("Webhook 目标返回重定向，已拒绝");
    }
    return res;
  } finally {
    clearTimeout(timeout);
  }
}

async function triggerWebhook(c: any, eventName: string, payload: any) {
  let settings: Record<string, string> = {};
  try { settings = await c.get("db")?.getSettings(); } catch { /* 通知路径容错，失败不阻断业务 */ }
  // 控制台 webhook_urls（支持多行或逗号分隔）优先，回退部署变量
  const raw = settings.webhook_urls?.trim() || c.env.WEBHOOK_URLS || "";
  const urls = raw.split(/[\n,]/).map((u: string) => u.trim()).filter(Boolean);
  if (urls.length === 0) return;

  const data = JSON.stringify({ event: eventName, timestamp: new Date().toISOString(), payload });

  const promises = urls.map((url: string) => {
    if (!isSafeOutboundHttpsUrl(url)) {
      console.warn("Webhook notification skipped for disallowed URL:", url);
      return Promise.resolve();
    }
    return fetchWebhookSafely(url, data)
      .catch((err) => console.error("Webhook notification failed for", url, err));
  });

  if (c.executionCtx && c.executionCtx.waitUntil) {
    c.executionCtx.waitUntil(Promise.allSettled(promises));
  } else {
    Promise.allSettled(promises);
  }
}

/* ── IndexNow 搜索引擎推送辅助函数 ─────────────────── */
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

// IndexNow 密钥规范：8-128 位 a-z A-Z 0-9 -
function sanitizeIndexNowKey(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.trim();
  return /^[a-zA-Z0-9-]{8,128}$/.test(key) ? key : "";
}

// 文章是否已对外可见：已发布且定时发布时间（如有）已到达
function isPostPubliclyVisible(post: { published: boolean; listed: boolean; publishAt: string | null }): boolean {
  if (!post.published || !post.listed) return false;
  if (!post.publishAt) return true;
  const publishAt = new Date(post.publishAt).getTime();
  return Number.isNaN(publishAt) || publishAt <= Date.now();
}

/** 文章发布 / 更新后向 IndexNow 提交 URL（Bing、Yandex 等共享端点）；未配置密钥时静默跳过 */
async function notifyIndexNow(c: AppContext, urls: string[]) {
  if (urls.length === 0) return;
  let settings: Record<string, string> = {};
  try { settings = await c.get("db").getSettings(); } catch { /* 推送路径容错，失败不阻断业务 */ }
  if (settings.indexnow_enabled === "false") return;
  const key = sanitizeIndexNowKey(settings.indexnow_key);
  if (!key) return;

  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);
  let host: string;
  try { host = new URL(siteUrl).host; } catch { return; }

  const urlList = urls
    .map((u) => `${siteUrl}/${u.replace(/^\/+/, "")}`)
    .slice(0, 10000); // IndexNow 单次请求上限
  const body = JSON.stringify({ host, key, keyLocation: `${siteUrl}/indexnow-key.txt`, urlList });

  const request = fetch(INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body,
  })
    .then((res) => {
      if (!res.ok) console.error("IndexNow submission failed", res.status, res.statusText);
    })
    .catch((err) => console.error("IndexNow submission failed", err));

  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(request);
}

function escapeEmailHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

/** 对外公开域名：控制台 site_origin 优先，回退部署变量，再回退请求 origin */
function pickSiteOrigin(settings: Record<string, string>, env: Partial<Bindings>, reqUrl: string): string {
  return (settings.site_origin?.trim() || env.SITE_ORIGIN || new URL(reqUrl).origin).replace(/\/+$/, "");
}

/** 通知类配置（Resend 发件人、管理员邮箱、站点域名）：控制台设置优先，回退部署变量 */
async function getRequestSettings(c: AppContext): Promise<Record<string, string>> {
  const cached = c.get("requestSettings");
  if (cached) return cached;
  let settings: Record<string, string> = {};
  try { settings = await c.get("db").getSettings(); } catch { /* 通知路径容错 */ }
  c.set("requestSettings", settings);
  return settings;
}

async function getNotificationSettings(c: AppContext): Promise<{ resendFrom: string; adminEmail: string; siteOrigin: string }> {
  const settings = await getRequestSettings(c);
  return {
    resendFrom: settings.resend_from?.trim() || c.env.RESEND_FROM || "",
    adminEmail: settings.admin_email?.trim() || c.env.ADMIN_EMAIL || "",
    siteOrigin: pickSiteOrigin(settings, c.env, c.req.url),
  };
}

async function sendEmail(c: AppContext, message: { to: string; subject: string; html: string }): Promise<void> {
  try {
    if (!c.env.RESEND_API_KEY || !message.to) return;
    const { resendFrom } = await getNotificationSettings(c);
    if (!resendFrom) return;

    const request = fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: resendFrom, to: [message.to], subject: message.subject, html: message.html }),
    })
    .then((response) => {
      if (!response.ok) {
        console.error("Resend email notification failed", response.status, response.statusText);
      }
    })
    .catch((error) => console.error("Resend email notification failed", error));

    if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(request);
  } catch (error) {
    console.error("Resend email notification failed", error);
  }
}

async function notifyFriendSubmission(c: AppContext, link: FriendLink): Promise<void> {
  try {
    const { adminEmail, siteOrigin } = await getNotificationSettings(c);
    if (!adminEmail) return;
    sendEmail(c, {
      to: adminEmail,
      subject: `[Monolith] 新友链申请待审核: ${link.name}`,
    html: `<p><strong>${escapeEmailHtml(link.name)}</strong> 提交了友链申请。</p>
      <p>站点：<a href="${escapeEmailHtml(link.url)}">${escapeEmailHtml(link.url)}</a></p>
      <p>简介：${escapeEmailHtml(link.description || "无")}</p>
      <p>联系人：${escapeEmailHtml(link.ownerName || "无")}；邮箱：${escapeEmailHtml(link.ownerEmail || "未填写")}</p>
      <p><a href="${siteOrigin}/admin/friends">前往后台审核</a></p>`,
    });
  } catch { /* 通知失败不影响业务 */ }
}

async function notifyFriendReview(c: AppContext, link: FriendLink, approved: boolean): Promise<void> {
  try {
    if (!link.ownerEmail) return;
    const { siteOrigin } = await getNotificationSettings(c);
    const status = approved ? "已通过" : "未通过";
    const detail = approved
      ? `<p>你的站点现已展示在 <a href="${siteOrigin}/friends">友链页面</a>。</p>`
      : "<p>感谢你的申请；本次暂未能收录，敬请谅解。</p>";
    sendEmail(c, {
      to: link.ownerEmail,
      subject: `[Monolith] 友链申请${status}: ${link.name}`,
      html: `<p>你好，${escapeEmailHtml(link.ownerName || link.name)}：</p>
      <p>你提交的站点 <a href="${escapeEmailHtml(link.url)}">${escapeEmailHtml(link.name)}</a> 友链申请${status}。</p>${detail}`,
    });
  } catch { /* 通知失败不影响业务 */ }
}

type BackupPreviewPayload = {
  version?: string;
  exportedAt?: string;
  posts?: CreatePostInput[];
  tags?: { name: string }[];
  settings?: Record<string, string>;
};

type BackupPreviewOptions = {
  mode?: "merge" | "overwrite";
  includeSettings?: boolean;
  source?: string;
};

async function readJson<T>(c: AppContext): Promise<{ ok: true; body: T } | { ok: false; response: Response }> {
  try {
    const body = await c.req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { ok: false, response: c.json({ error: "请求体必须是 JSON 对象" }, 400) };
    }
    return { ok: true, body: body as T };
  } catch {
    return { ok: false, response: c.json({ error: "请求体必须是有效 JSON" }, 400) };
  }
}

function normalizeText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function normalizeOptionalEmail(value: unknown): string {
  const email = normalizeText(value, 160);
  if (!email) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

const DEFAULT_SITE_TIMEZONE = "Asia/Shanghai";

function normalizeSiteTimezone(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_SITE_TIMEZONE;
  const timezone = value.trim();
  if (!timezone) return DEFAULT_SITE_TIMEZONE;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return timezone;
  } catch {
    return DEFAULT_SITE_TIMEZONE;
  }
}

/** 全局强调色：0–359 的整数色相；空串 = 各主题默认主色 */
function normalizeThemeAccent(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!/^\d{1,3}$/.test(text)) return "";
  const hue = Number(text);
  return hue <= 360 ? String(hue % 360) : "";
}

const HOME_LAYOUT_MAX_BYTES = 16_384;
const HOME_LAYOUT_MAX_ARTICLE_OVERRIDES = 60;
const HOME_LAYOUT_PRESET_SET = new Set(["classic", "bento", "editorial", "minimal"]);
const HOME_LAYOUT_SURFACE_SET = new Set(["classic", "soft", "bordered"]);
const HOME_LAYOUT_BLOCK_IDS = [
  "hero", "threads", "kpi", "cadence", "latest", "posts", "author", "tags", "categories", "traffic", "stack",
] as const;
const HOME_LAYOUT_BLOCK_SET = new Set<string>(HOME_LAYOUT_BLOCK_IDS);
const FORBIDDEN_LAYOUT_SLUGS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeHomeLayoutSlug(slug: string): boolean {
  if (!slug || slug.length > 128) return false;
  if (FORBIDDEN_LAYOUT_SLUGS.has(slug)) return false;
  if (slug.trim() !== slug || slug === "." || slug === ".." || slug.includes("..")) return false;
  for (let i = 0; i < slug.length; i += 1) {
    const code = slug.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
    const ch = slug[i];
    if (ch === "/" || ch === "\\" || ch === "#" || ch === "?") return false;
  }
  return true;
}

function clampLayoutInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

/** 严格校验首页 DIY 布局 JSON（区分显式空串重置与非法/超限输入，避免静默清空数据库） */
function validateHomeLayoutJsonServer(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: "" };
  if (typeof value !== "string") return { ok: false, error: "home_layout_json 必须是字符串" };
  const raw = value.trim();
  if (!raw) return { ok: true, value: "" };
  if (new TextEncoder().encode(raw).length > HOME_LAYOUT_MAX_BYTES) {
    return { ok: false, error: `首页布局配置超出 ${HOME_LAYOUT_MAX_BYTES} 字节上限，请减少单卡覆盖数量` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "首页布局配置不是合法 JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "首页布局配置根节点必须是 JSON 对象" };
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1 || !Array.isArray(record.blocks)) {
    return { ok: false, error: "首页布局配置仅支持 Schema v1 且 blocks 必须为数组" };
  }
  const preset = typeof record.preset === "string" && HOME_LAYOUT_PRESET_SET.has(record.preset)
    ? record.preset
    : "bento";
  const surfaceStyle = typeof record.surfaceStyle === "string" && HOME_LAYOUT_SURFACE_SET.has(record.surfaceStyle)
    ? record.surfaceStyle
    : (preset === "classic" ? "classic" : "soft");

  const seen = new Set<string>();
  const blocks: { id: string; visible: boolean; colSpan: number; rowSpan: number }[] = [];
  for (const item of record.blocks) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id : "";
    if (!HOME_LAYOUT_BLOCK_SET.has(id) || seen.has(id)) continue;
    seen.add(id);
    const minCol = id === "posts" ? 6 : id === "hero" || id === "cadence" || id === "latest" ? 4 : 3;
    blocks.push({
      id,
      visible: typeof entry.visible === "boolean" ? entry.visible : true,
      colSpan: clampLayoutInt(entry.colSpan, minCol, 12, minCol),
      rowSpan: clampLayoutInt(entry.rowSpan, 1, 6, 1),
    });
  }
  for (const id of HOME_LAYOUT_BLOCK_IDS) {
    if (!seen.has(id)) {
      blocks.push({ id, visible: true, colSpan: id === "posts" ? 8 : 4, rowSpan: id === "posts" ? 4 : 1 });
    }
  }

  const articleOverrides: Record<string, { colSpan?: number; height?: number; order?: number }> = {};
  if (record.articleOverrides !== undefined) {
    if (!record.articleOverrides || typeof record.articleOverrides !== "object" || Array.isArray(record.articleOverrides)) {
      return { ok: false, error: "articleOverrides 必须是对象映射" };
    }
    const entries = Object.entries(record.articleOverrides as Record<string, unknown>);
    if (entries.length > HOME_LAYOUT_MAX_ARTICLE_OVERRIDES) {
      return { ok: false, error: `文章覆盖数量超出 ${HOME_LAYOUT_MAX_ARTICLE_OVERRIDES} 条上限` };
    }
    for (const [slug, ovRaw] of entries) {
      if (!isSafeHomeLayoutSlug(slug)) {
        return { ok: false, error: `首页布局包含非法文章 slug：${slug}` };
      }
      if (!ovRaw || typeof ovRaw !== "object" || Array.isArray(ovRaw)) continue;
      const ov = ovRaw as Record<string, unknown>;
      const next: { colSpan?: number; height?: number; order?: number } = {};
      if (ov.colSpan !== undefined) next.colSpan = clampLayoutInt(ov.colSpan, 4, 12, 6);
      if (ov.height !== undefined) next.height = clampLayoutInt(ov.height, 156, 420, 220);
      if (ov.order !== undefined) next.order = clampLayoutInt(ov.order, 0, 999, 0);
      if (Object.keys(next).length > 0) {
        articleOverrides[slug] = next;
      }
    }
  }

  return {
    ok: true,
    value: JSON.stringify({
      version: 1,
      preset,
      surfaceStyle,
      blocks,
      articleOverrides,
    }),
  };
}

/** 公开读取容错版：仅用于 /api/settings/public，损坏历史值时回退为空串 */
function normalizeHomeLayoutJson(value: unknown): string {
  const checked = validateHomeLayoutJsonServer(value);
  return checked.ok ? checked.value : "";
}

function normalizeSettings(settings: unknown): Record<string, string> | undefined {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return undefined;
  const normalized = { ...(settings as Record<string, string>) };
  if (Object.prototype.hasOwnProperty.call(normalized, "site_timezone")) {
    normalized.site_timezone = normalizeSiteTimezone(normalized.site_timezone);
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "site_theme_accent")) {
    normalized.site_theme_accent = normalizeThemeAccent(normalized.site_theme_accent);
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "home_layout_json")) {
    const checked = validateHomeLayoutJsonServer(normalized.home_layout_json);
    if (checked.ok) {
      normalized.home_layout_json = checked.value;
    } else {
      delete normalized.home_layout_json;
    }
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "home_layout_visitor_diy")) {
    normalized.home_layout_visitor_diy = normalized.home_layout_visitor_diy === "false" ? "false" : "true";
  }
  if (Object.prototype.hasOwnProperty.call(normalized, "indexnow_key")) {
    normalized.indexnow_key = typeof normalized.indexnow_key === "string" ? normalized.indexnow_key.trim().slice(0, 128) : "";
  }
  return normalized;
}

function normalizePublicUrl(value: unknown): string {
  const raw = normalizeText(value, 500);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    parsed.username = "";
    parsed.password = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  const details = error && typeof error === "object"
    ? error as { code?: unknown; message?: unknown; cause?: unknown }
    : {};
  const code = String(details.code || "");
  const message = String(details.message || error || "").toLowerCase();
  return code === "23505"
    || code === "SQLITE_CONSTRAINT_UNIQUE"
    || code === "SQLITE_CONSTRAINT"
    || message.includes("unique constraint")
    || message.includes("duplicate key")
    || message.includes("already exists")
    || (details.cause !== error && isUniqueConstraintError(details.cause));
}

function parseSocialLinksSetting(value: string): CreateFriendLinkInput[] {
  if (!value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    const links: CreateFriendLinkInput[] = [];
    parsed.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const record = item as Record<string, unknown>;
      const url = normalizePublicUrl(record.url);
      const name = normalizeText(record.label, 80) || normalizeText(record.title, 80);
      const enabled = record.enabled !== false;
      if (!enabled || !url || !name) return;
      links.push({
        name,
        url,
        description: normalizeText(record.description, 240),
        status: "approved",
        source: "imported",
        sortOrder: index,
      });
    });
    return links;
  } catch {
    return [];
  }
}

function publicFriendLink(link: FriendLink) {
  return {
    id: link.id,
    name: link.name,
    url: link.url,
    description: link.description,
    avatarUrl: link.avatarUrl,
    sortOrder: link.sortOrder,
  };
}

function publicGuestbookMessage(message: {
  id: number;
  authorName: string;
  content: string;
  approved: boolean;
  createdAt: string;
}) {
  return {
    id: message.id,
    authorName: message.authorName,
    content: message.content,
    approved: message.approved,
    createdAt: message.createdAt,
  };
}

async function readObjectBody(body: ReadableStream<Uint8Array>): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let done = false;
  while (!done) {
    const result = await reader.read();
    if (result.value) chunks.push(result.value);
    done = result.done;
  }
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

async function buildBackupPreview(
  db: IDatabase,
  data: BackupPreviewPayload,
  options: BackupPreviewOptions = {},
) {
  const mode = options.mode || "merge";
  const includeSettings = options.includeSettings ?? Boolean(data.settings);
  const incomingPosts = Array.isArray(data.posts) ? data.posts : [];
  const incomingTags = Array.isArray(data.tags) ? data.tags : [];
  const settingsKeys = Object.keys(data.settings || {});
  const [existingPosts, existingTags] = await Promise.all([db.getAllPosts(), db.getAllTags()]);
  const existingSlugs = new Set(existingPosts.map((post) => post.slug));
  const existingTagNames = new Set(existingTags.map((tag) => tag.name));

  const willUpdate = incomingPosts.filter((post) => existingSlugs.has(post.slug)).length;
  const willCreate = incomingPosts.length - willUpdate;
  const willSkip = mode === "merge" ? willUpdate : 0;
  const tagWillCreate = incomingTags.filter((tag) => tag?.name && !existingTagNames.has(tag.name)).length;
  const unknownItems = incomingPosts.filter((post) => !post.slug || !post.title).length;
  const warnings: string[] = [];

  if (incomingPosts.length === 0 && incomingTags.length === 0 && settingsKeys.length === 0) {
    warnings.push("备份文件没有包含可恢复的数据。");
  }
  if (unknownItems > 0) {
    warnings.push(`${unknownItems} 条文章缺少 slug 或标题，恢复前需要额外确认。`);
  }
  if (mode === "overwrite" && willUpdate > 0) {
    warnings.push(`覆盖模式会更新 ${willUpdate} 篇已存在文章。`);
  }
  if (includeSettings && settingsKeys.length > 0) {
    warnings.push(`将恢复 ${settingsKeys.length} 项站点设置，可能影响前台展示、SEO 或第三方配置。`);
  }

  const riskLevel = mode === "overwrite" && (willUpdate > 0 || includeSettings)
    ? "high"
    : warnings.length > 0 || willCreate + tagWillCreate > 20
      ? "medium"
      : "low";

  return {
    source: options.source || "upload",
    summary: {
      version: data.version || "unknown",
      exportedAt: data.exportedAt || "unknown",
      postCount: incomingPosts.length,
      tagCount: incomingTags.length,
      settingsCount: settingsKeys.length,
    },
    diff: {
      willCreate,
      willUpdate: mode === "overwrite" ? willUpdate : 0,
      willSkip,
      tagWillCreate,
      willRestoreSettings: includeSettings ? settingsKeys.length : 0,
      unknownItems,
    },
    warnings,
    sample: incomingPosts.slice(0, 20).map((post) => ({
      title: post.title || "未命名文章",
      slug: post.slug || "",
      status: existingSlugs.has(post.slug) ? (mode === "overwrite" ? "update" : "skip") : "create",
    })),
    settingsKeys,
    riskLevel,
  };
}

async function fetchWebdav(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, { ...init, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    throw new Error("WebDAV 目标返回重定向，已拒绝");
  }
  return res;
}

/* ── 健康检查端点 ──────────────────────────── */
app.get("/api/health", async (c) => {
  return c.json({ status: "ok", timestamp: new Date().toISOString() });
});

/* ── 访客埋点端点（CF 专属，AE 不可用时静默 204） ─────────── */
// POST /api/track  body: { website?, path, referer?, screen?, language?, visitorId?, duration? }
// 公开端点，受白名单 + Origin 校验保护，不写 D1（避免高频写穿）

// 埋点配置缓存（isolate 级，短 TTL）：控制台可改采集开关与站点白名单，避免每次埋点读一次 D1
let trackSettingsCache: { whitelist: string; enabled: boolean; fetchedAt: number } | null = null;
const TRACK_SETTINGS_TTL = 15_000;

async function getTrackSettings(db: IDatabase): Promise<{ whitelist: string; enabled: boolean }> {
  const now = Date.now();
  if (trackSettingsCache && now - trackSettingsCache.fetchedAt < TRACK_SETTINGS_TTL) {
    return { whitelist: trackSettingsCache.whitelist, enabled: trackSettingsCache.enabled };
  }
  const settings = await db.getSettings();
  trackSettingsCache = {
    whitelist: settings.analytics_whitelist || "",
    enabled: settings.ae_track_enabled !== "false",
    fetchedAt: now,
  };
  return { whitelist: trackSettingsCache.whitelist, enabled: trackSettingsCache.enabled };
}

app.post("/api/track", async (c) => {
  const trackSettings = await getTrackSettings(c.get("db"));
  // 控制台关闭采集 → 静默 204，前端无感
  if (!trackSettings.enabled) {
    c.status(204);
    return c.body(null);
  }

  // 白名单校验：通过 Origin 头判断站点合法性（控制台设置优先，回退部署变量）
  const origin = c.req.header("Origin") || c.req.header("Referer") || "";
  const effectiveWhitelist = trackSettings.whitelist.trim() || c.env.ANALYTICS_WEBSITE_WHITELIST || "";
  if (!isWebsiteAllowed(origin, effectiveWhitelist)) {
    return c.json({ error: "origin not allowed" }, 403);
  }

  let body: Record<string, unknown> = {};
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid json" }, 400); }

  const path = typeof body.path === "string" ? body.path : "";
  if (!path || path.length > 256) return c.json({ error: "invalid path" }, 400);

  // AE 不可用（Turso/PG 部署）→ 直接 204，前端无感
  if (!c.env.AE) {
    c.status(204);
    return c.body(null);
  }

  writeAnalyticsPoint(
    {
      website: typeof body.website === "string" ? body.website : "default",
      path,
      referer: typeof body.referer === "string" ? body.referer : c.req.header("Referer"),
      screen: typeof body.screen === "string" ? body.screen : "",
      language: typeof body.language === "string" ? body.language : c.req.header("Accept-Language")?.split(",")[0],
      visitorId: typeof body.visitorId === "string" ? body.visitorId : "",
      duration: typeof body.duration === "number" ? body.duration : 0,
    },
    {
      ae: c.env.AE,
      userAgent: c.req.header("User-Agent"),
      country: c.req.header("CF-IPCountry") || "XX",
    },
  );
  c.status(204);
  return c.body(null);
});

/* ── 公开 API ──────────────────────────────── */

// S1 边缘印记：返回本次请求命中的 Cloudflare 边缘节点（PoP IATA 代码），
// 供前台页脚展示「Served from HKG · edge 23ms」。节点随访客位置变化，no-store。
app.get("/api/edge", (c) => {
  const cf = (c.req.raw as Request & { cf?: { colo?: string; country?: string; city?: string } }).cf;
  c.header("Cache-Control", "no-store");
  return c.json({
    colo: typeof cf?.colo === "string" ? cf.colo : null,
    country: typeof cf?.country === "string" ? cf.country : null,
    city: typeof cf?.city === "string" ? cf.city : null,
    ts: Date.now(),
  });
});

// 获取文章列表（仅已发布）
app.get("/api/posts", async (c) => {
  const db = c.get("db");
  c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  const result = await db.getPublishedPosts();
  return c.json(result);
});

// 公开：双向链接知识图谱（优先读取 post_links 索引表，零正文 IO；仅含已公开、已列出、未命中访问锁的文章）
app.get("/api/graph", async (c) => {
  const db = c.get("db");
  c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=60");
  const [links, summaries] = await Promise.all([
    db.getAllPostLinks(),
    db.getPublishedPosts(),
  ]);

  if (links.length === 0 && summaries.length > 0) {
    const withContent = await db.getRecentPublishedPosts(300, { includeContent: true });
    const metaMap = new Map(summaries.map((item) => [item.slug, item]));
    return c.json(
      buildPublicLinkGraph(
        withContent.map((post) => {
          const meta = metaMap.get(post.slug);
          return {
            slug: post.slug,
            title: post.title,
            excerpt: post.excerpt || meta?.excerpt || "",
            category: meta?.category || "",
            tags: meta?.tags || [],
            content: post.content,
            createdAt: post.createdAt,
          };
        }),
      ),
    );
  }

  const nodeBySlug = new Map(
    summaries.map((item) => [
      item.slug,
      {
        slug: item.slug,
        title: item.title,
        excerpt: (item.excerpt || "").trim(),
        category: (item.category || "").trim(),
        tags: Array.isArray(item.tags) ? item.tags : [],
        createdAt: item.createdAt,
        inDegree: 0,
        outDegree: 0,
      },
    ]),
  );
  const slugById = new Map(summaries.map((item) => [item.id, item.slug]));
  const edgeKeys = new Set<string>();
  const edges: { source: string; target: string }[] = [];

  for (const link of links) {
    const sourceSlug = slugById.get(link.sourcePostId);
    if (!sourceSlug || sourceSlug === link.targetSlug) continue;
    const sourceNode = nodeBySlug.get(sourceSlug);
    const targetNode = nodeBySlug.get(link.targetSlug);
    if (!sourceNode || !targetNode) continue;
    const edgeKey = `${sourceSlug}\0${link.targetSlug}`;
    if (edgeKeys.has(edgeKey)) continue;
    edgeKeys.add(edgeKey);
    edges.push({ source: sourceSlug, target: link.targetSlug });
    sourceNode.outDegree += 1;
    targetNode.inDegree += 1;
  }

  return c.json({
    nodes: Array.from(nodeBySlug.values()),
    edges,
  });
});

// 搜索文章
app.get("/api/search", async (c) => {
  const query = c.req.query("q") || "";
  if (!query.trim()) return c.json([]);
  let limit = parseInt(c.req.query("limit") || "20", 10);
  if (isNaN(limit) || limit <= 0) limit = 20;
  limit = Math.min(limit, 50);
  const db = c.get("db");
  const results = await db.searchPosts(query.trim(), limit);
  writeAnalyticsPoint(
    {
      website: "default",
      path: "/search",
      referer: c.req.header("Referer"),
      language: c.req.header("Accept-Language")?.split(",")[0],
      eventType: "search",
      searchQuery: query.trim().slice(0, 96),
      resultCount: results.length,
    },
    {
      ae: c.env.AE,
      userAgent: c.req.header("User-Agent"),
      country: c.req.header("CF-IPCountry") || "XX",
    },
  );
  return c.json(results);
});

function isPublicPost(post: { published: boolean; listed: boolean; publishAt: string | null }): boolean {
  return post.published && (!post.publishAt || Date.parse(post.publishAt) <= Date.now());
}

/* ── 访问密码 / 解锁凭证 ───────────────────── */

const UNLOCK_WINDOW_MS = 15 * 60 * 1000;
const UNLOCK_MAX_PER_SCOPE = 10;
const UNLOCK_MAX_PER_IP = 30;
const UNLOCK_BURST_WINDOW_MS = 60 * 1000;
const UNLOCK_BURST_MAX = 5;
const UNLOCK_BURST_MAX_KEYS = 1000;
const unlockBurst = new Map<string, { count: number; first: number }>();

function setPrivateNoStore(c: AppContext): void {
  c.header("Cache-Control", "private, no-store, max-age=0");
  c.header("Pragma", "no-cache");
  c.header("Vary", "Cookie, Authorization");
}

function burstLimited(key: string): boolean {
  const now = Date.now();

  // 防止大量 IP / slug 组合把 isolate 内存撑爆：先清过期项，再按插入顺序淘汰。
  if (unlockBurst.size > UNLOCK_BURST_MAX_KEYS) {
    for (const [entryKey, entry] of unlockBurst) {
      if (now - entry.first > UNLOCK_BURST_WINDOW_MS) unlockBurst.delete(entryKey);
    }
    while (unlockBurst.size > UNLOCK_BURST_MAX_KEYS) {
      const oldest = unlockBurst.keys().next().value;
      if (!oldest) break;
      unlockBurst.delete(oldest);
    }
  }

  const record = unlockBurst.get(key);
  if (!record || now - record.first > UNLOCK_BURST_WINDOW_MS) {
    unlockBurst.set(key, { count: 1, first: now });
    return false;
  }
  record.count += 1;
  return record.count > UNLOCK_BURST_MAX;
}

type AccessResolution =
  | { status: "not_found" }
  | { status: "ok"; access: PostAccess; grants: UnlockGrant[]; unlockRequired: boolean }
  | { status: "locked"; access: PostAccess; locks: PostLock[] };

async function fingerprintLocks(locks: PostLock[]): Promise<Map<string, string>> {
  const entries = await Promise.all(
    locks.map(async (lock) => [`${lock.kind}:${lock.key}`, await fingerprintPasswordHash(lock.passwordHash)] as const)
  );
  return new Map(entries);
}

async function resolvePostAccess(c: AppContext, slug: string): Promise<AccessResolution> {
  const db = c.get("db");
  const access = await db.getPostAccess(slug);
  if (!access || !isPublicPost(access.post)) return { status: "not_found" };

  if (access.locks.length === 0) {
    return { status: "ok", access, grants: [], unlockRequired: false };
  }

  const secret = getUnlockSecret(c.env);
  const proof = readUnlockProof(c);
  const grants = secret && proof ? await verifyUnlockToken(proof, secret) : null;
  if (!grants) return { status: "locked", access, locks: access.locks };

  const fingerprints = await fingerprintLocks(access.locks);
  const unsatisfied = access.locks.filter(
    (lock) => !grantsSatisfyLock(grants, lock, fingerprints.get(`${lock.kind}:${lock.key}`) || "")
  );

  return unsatisfied.length === 0
    ? { status: "ok", access, grants, unlockRequired: true }
    : { status: "locked", access, locks: unsatisfied };
}

function lockedPostResponse(c: AppContext, access: PostAccess, locks: PostLock[] = access.locks) {
  setPrivateNoStore(c);
  return c.json({
    error: "需要密码",
    code: "post_locked",
    locks: locks.map((lock) => ({ kind: lock.kind, key: lock.key })),
  }, 401);
}

async function checkUnlockLimits(
  db: IDatabase,
  scopeKey: string,
  ip: string
): Promise<{ limited: boolean; windowStart: number; keys: string[] }> {
  const windowStart = Math.floor(Date.now() / UNLOCK_WINDOW_MS) * UNLOCK_WINDOW_MS;
  // 不把原始 IP 写进 D1；短哈希足以做窗口内计数，且降低隐私面。
  const ipKey = `ip:${await shortHash(ip)}`;

  if (burstLimited(`${ipKey}:${scopeKey}`)) {
    return { limited: true, windowStart, keys: [ipKey, scopeKey] };
  }

  const [ipCount, scopeCount] = await Promise.all([
    db.getUnlockAttemptCount(ipKey, windowStart),
    db.getUnlockAttemptCount(scopeKey, windowStart),
  ]);

  return {
    limited: ipCount >= UNLOCK_MAX_PER_IP || scopeCount >= UNLOCK_MAX_PER_SCOPE,
    windowStart,
    keys: [ipKey, scopeKey],
  };
}

async function recordUnlockFailures(db: IDatabase, keys: string[], windowStart: number): Promise<void> {
  const now = Date.now();
  await Promise.all(keys.map((key) => db.recordUnlockFailure(key, windowStart, now).catch(() => 0)));
}

async function clearUnlockFailures(db: IDatabase, keys: string[], windowStart: number): Promise<void> {
  await Promise.all(keys.map((key) => db.clearUnlockFailures(key, windowStart).catch(() => undefined)));
}

/**
 * 锁变更后 best-effort 清一次 Cloudflare 区域缓存。
 * 未配置 ZONE_ID / API_TOKEN 时跳过，列表/feed 仍会在各自 TTL 后自然收敛。
 */
async function purgeZoneCacheBestEffort(c: AppContext): Promise<void> {
  const zoneId = c.env.CLOUDFLARE_ZONE_ID;
  const token = c.env.CLOUDFLARE_API_TOKEN;
  if (!zoneId || !token) return;
  const task = fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ purge_everything: true }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    /* 缓存清理失败不影响锁写入 */
  });

  // 不阻塞管理端保存请求；边缘环境用 waitUntil 保活。
  try {
    if (c.executionCtx?.waitUntil) {
      c.executionCtx.waitUntil(task);
      return;
    }
  } catch {
    /* 无 ExecutionContext 的测试/Node 环境，走阻塞路径 */
  }
  await task;
}

// 获取单篇文章（同时异步递增浏览量）
app.get("/api/posts/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const resolution = await resolvePostAccess(c, slug);
  if (resolution.status === "not_found") {
    setPrivateNoStore(c);
    return c.json({ error: "文章未找到", code: "post_not_found" }, 404);
  }
  if (resolution.status === "locked") {
    return lockedPostResponse(c, resolution.access, resolution.locks);
  }

  const post = resolution.access.post;
  if (resolution.unlockRequired) {
    setPrivateNoStore(c);
  } else {
    c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  }

  const rawUa = c.req.header("User-Agent") || "";
  const ua = rawUa.toLowerCase();
  const isPrerender = c.req.header("X-Monolith-Prerender") === "1" || ua.includes("monolith-prerender");
  // 具名爬虫标识而非裸 `bot` 子串：避免把 CUBOT 之类设备名误判为爬虫，
  // 漏记真实读者的浏览量；覆盖主流搜索引擎与 SEO 爬虫
  const isBot = isPrerender
    || /googlebot|bingbot|duckduckbot|yandexbot|baidubot|sogou|exabot|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|applebot|linkedinbot|crawler|crawl|spider|slurp|googleother|google-extended|bingpreview|facebookexternalhit|twitterbot|slackbot|telegrambot|whatsapp|discordbot/i.test(rawUa);

  if (!isBot) {
    // 异步递增浏览量 + 记录日访问量——不阻塞响应
    try {
      const viewPromise = db.incrementViewCount(slug);
      const dailyPromise = db.recordDailyView();

      // 采集访客信息
      const country = c.req.header("CF-IPCountry") || "XX";
      const referer = c.req.header("Referer") || "";
      let refererDomain = "";
      try { if (referer) refererDomain = new URL(referer).hostname; } catch { /* */ }
      const deviceType = /mobile|android|iphone/i.test(ua) ? "mobile"
        : /tablet|ipad/i.test(ua) ? "tablet" : "desktop";
      const visitPromise = db.recordVisit({ path: `/posts/${slug}`, country, refererDomain, deviceType });

      // CF 专属：同步双写 Analytics Engine（Workers 环境零成本）
      writeAnalyticsPoint(
        { website: "default", path: `/posts/${slug}`, referer },
        { ae: c.env.AE, userAgent: rawUa, country },
      );

      // 边缘环境中使用 waitUntil 确保异步任务完成
      if (c.executionCtx?.waitUntil) {
        c.executionCtx.waitUntil(viewPromise);
        c.executionCtx.waitUntil(dailyPromise);
        c.executionCtx.waitUntil(visitPromise);
      } else {
        viewPromise.catch(() => {});
        dailyPromise.catch(() => {});
        visitPromise.catch(() => {});
      }
    } catch {
      /* 浏览量统计失败不影响文章返回 */
    }
  }

  return c.json(post);
});

// 验证文章访问密码，成功后写入 HttpOnly 解锁 cookie。
// 密码只接受 JSON body，禁止 query 参数（会进入日志 / CDN / Referer）。
app.post("/api/posts/:slug/unlock", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  setPrivateNoStore(c);

  const secret = getUnlockSecret(c.env);
  if (!secret) {
    return c.json({ error: "解锁功能未配置", code: "unlock_not_configured" }, 503);
  }

  const parsed = await readJson<{ password?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const password = normalizePassword(parsed.body?.password);
  if (!password) {
    return c.json({ error: "密码不能为空且不能超过 256 个字符", code: "invalid_request" }, 400);
  }

  const access = await db.getPostAccess(slug);
  if (!access || !isPublicPost(access.post)) {
    return c.json({ error: "文章未找到", code: "post_not_found" }, 404);
  }
  if (access.locks.length === 0) {
    return c.json({ error: "该文章未设置密码", code: "not_locked" }, 400);
  }

  const ip = getClientIp(c);
  const limits = await checkUnlockLimits(db, `post:${slug}`, ip);
  if (limits.limited) {
    c.header("Retry-After", "900");
    return c.json({ error: "尝试过于频繁，请稍后再试", code: "rate_limited" }, 429);
  }

  const matched: UnlockGrant[] = [];
  for (const lock of access.locks) {
    if (await verifyPassword(password, lock.passwordHash)) {
      matched.push({
        k: lock.kind,
        v: lock.key,
        f: await fingerprintPasswordHash(lock.passwordHash),
      });
    }
  }

  if (matched.length === 0) {
    await recordUnlockFailures(db, limits.keys, limits.windowStart);
    return c.json({ error: "密码错误", code: "invalid_password" }, 401);
  }

  await clearUnlockFailures(db, limits.keys, limits.windowStart);
  unlockBurst.delete(`${limits.keys[0]}:${limits.keys[1]}`);

  const existing = await verifyUnlockToken(readUnlockProof(c), secret) || [];
  const fingerprints = await fingerprintLocks(access.locks);
  const stillValid = existing.filter((grant) => {
    const lock = access.locks.find((item) => item.kind === grant.k && item.key === grant.v);
    return Boolean(lock) && grant.f === fingerprints.get(`${lock!.kind}:${lock!.key}`);
  });

  const grants = [...matched, ...stillValid];
  const ttl = resolveUnlockTtlSeconds(c.env);
  const token = await createUnlockToken(grants, secret, ttl);
  setUnlockCookie(c, token, ttl);

  const remaining = access.locks.filter((lock) => {
    const fingerprint = fingerprints.get(`${lock.kind}:${lock.key}`) || "";
    return !grantsSatisfyLock(grants, lock, fingerprint);
  }).length;

  return c.json({
    ok: true,
    fullyUnlocked: remaining === 0,
    remaining,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  });
});

// 获取同系列文章列表
app.get("/api/series/:slug", async (c) => {
  const seriesSlug = c.req.param("slug");
  const db = c.get("db");
  const seriesLock = await db.getContentLock("series", seriesSlug);
  if (seriesLock) {
    setPrivateNoStore(c);
    const secret = getUnlockSecret(c.env);
    const grants = secret ? await verifyUnlockToken(readUnlockProof(c), secret) : null;
    const fingerprint = await fingerprintPasswordHash(seriesLock.passwordHash);
    const unlocked = Boolean(grants) && grants!.some((grant) =>
      grant.k === "series" && grant.v === seriesSlug && grant.f === fingerprint
    );
    if (!unlocked) {
      return c.json({ error: "需要密码", code: "series_locked" }, 401);
    }
  }
  const seriesPosts = await db.getSeriesPosts(seriesSlug);
  return c.json(seriesPosts);
});

// 验证系列访问密码（/docs/:seriesSlug 门禁）
app.post("/api/series/:slug/unlock", async (c) => {
  const seriesSlug = c.req.param("slug");
  const db = c.get("db");
  setPrivateNoStore(c);

  const secret = getUnlockSecret(c.env);
  if (!secret) return c.json({ error: "解锁功能未配置", code: "unlock_not_configured" }, 503);

  const parsed = await readJson<{ password?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const password = normalizePassword(parsed.body?.password);
  if (!password) return c.json({ error: "密码不能为空且不能超过 256 个字符", code: "invalid_request" }, 400);

  const lock = await db.getContentLock("series", seriesSlug);
  if (!lock) return c.json({ error: "该系列未设置密码", code: "not_locked" }, 400);

  const ip = getClientIp(c);
  const limits = await checkUnlockLimits(db, `series:${seriesSlug}`, ip);
  if (limits.limited) {
    c.header("Retry-After", "900");
    return c.json({ error: "尝试过于频繁，请稍后再试", code: "rate_limited" }, 429);
  }

  if (!(await verifyPassword(password, lock.passwordHash))) {
    await recordUnlockFailures(db, limits.keys, limits.windowStart);
    return c.json({ error: "密码错误", code: "invalid_password" }, 401);
  }

  await clearUnlockFailures(db, limits.keys, limits.windowStart);
  unlockBurst.delete(`${limits.keys[0]}:${limits.keys[1]}`);
  const existing = await verifyUnlockToken(readUnlockProof(c), secret) || [];
  const grant: UnlockGrant = {
    k: "series",
    v: seriesSlug,
    f: await fingerprintPasswordHash(lock.passwordHash),
  };
  const ttl = resolveUnlockTtlSeconds(c.env);
  const token = await createUnlockToken([grant, ...existing], secret, ttl);
  setUnlockCookie(c, token, ttl);

  return c.json({ ok: true, fullyUnlocked: true, remaining: 0, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() });
});

// 获取所有标签
app.get("/api/tags", async (c) => {
  const db = c.get("db");
  const allTags = await db.getAllTags();
  return c.json(allTags);
});

// 获取所有分类
app.get("/api/categories", async (c) => {
  const db = c.get("db");
  const categories = await db.getCategories();
  return c.json(categories);
});

// 获取文章评论（仅已审核，不暴露邮箱）
app.get("/api/posts/:slug/comments", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.json({ error: "文章未找到" }, 404);
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);
  const comments = await db.getApprovedComments(slug);
  const safe = comments.map(({ author_email, authorEmail, ...rest }: any) => rest);
  return c.json(safe);
});

// 提交评论（支持访客审核流程与博主免审直发）
app.post("/api/posts/:slug/comments", async (c) => {
  const auth = await authenticateAdminBearer(c.req.header("Authorization"), c.env);
  const isAdmin = auth.ok;

  const slug = c.req.param("slug");
  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  // Honeypot 反垃圾：仅对普通访客生效（任意真值都视为机器人填写）
  if (!isAdmin && body._hp) {
    return c.json({ success: true, message: "评论已提交，等待审核" });
  }

  // 访客限流检查
  if (!isAdmin) {
    const ip = getClientIp(c);
    const rateLimits = await getRateLimitSettings(c.get("db"));
    if (isRateLimited(commentAttempts, ip, Date.now(), rateLimits.comment)) {
      return c.json({ error: "提交过于频繁，请稍后再试" }, 429);
    }
  }

  let authorName: string;
  let authorEmail: string | undefined;
  let content: string;
  let parentId: number | null = null;

  const db = c.get("db");
  const postPromise = db.getPostBySlug(slug);
  // 校验失败的早退 400 不会 await 该查询；挂兜底避免 unhandled rejection
  postPromise.catch(() => {});

  if (isAdmin) {
    if (typeof body.content !== "string" || !body.content.trim()) {
      return c.json({ error: "评论内容不能为空" }, 400);
    }
    if (body.content.trim().length > 2000) {
      return c.json({ error: "评论内容不能超过 2000 字" }, 400);
    }
    if (body.parentId !== undefined && body.parentId !== null) {
      if (typeof body.parentId !== "number" || !Number.isSafeInteger(body.parentId) || body.parentId <= 0) {
        return c.json({ error: "无效的父评论 ID" }, 400);
      }
      parentId = body.parentId;
    }

    // settings 与文章查询相互独立，并发获取
    const [settings, resolvedPost] = await Promise.all([getRequestSettings(c), postPromise]);
    if (!resolvedPost || !isPublicPost(resolvedPost)) return c.json({ error: "文章未找到" }, 404);

    // 博主可自定义名字，或默认使用博客作者名/“博主”
    const rawName = typeof body.authorName === "string" ? body.authorName.trim() : "";
    authorName = rawName.slice(0, 50) || settings.author_name || "博主";
    authorEmail = settings.email || "";
    content = body.content.trim();
  } else {
    const validated = parsePublicCommentInput(body);
    if (!validated.ok) {
      return c.json({ error: validated.error }, 400);
    }
    authorName = validated.value.authorName;
    authorEmail = validated.value.authorEmail;
    content = validated.value.content;
    parentId = validated.value.parentId;
  }

  // 访问密码门禁：普通访客必须已解锁；博主可直接评论锁定文章。
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.json({ error: "文章未找到" }, 404);
  if (access.status === "locked" && !isAdmin) return lockedPostResponse(c, access.access, access.locks);
  if (access.status === "ok" && access.unlockRequired) setPrivateNoStore(c);
  const post = access.access.post;

  try {
    const created = await db.addComment({
      postSlug: slug,
      authorName,
      authorEmail,
      content,
      parentId,
      isAdmin,
    });

    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const { adminEmail, siteOrigin } = await getNotificationSettings(c);

    if (isAdmin) {
      // 博主回复他人时，若父评论有邮箱且已审核，立即发送邮件通知
      if (parentId != null) {
        try {
          const parent = await db.getCommentById(parentId);
          if (parent && shouldNotifyCommentReply(parent)) {
            await sendEmail(c, {
              to: parent.authorEmail,
              ...buildCommentReplyEmail({
                recipientName: parent.authorName,
                replyAuthorName: authorName,
                replyContent: content,
                postTitle: post.title,
                postSlug: slug,
                parentCommentId: parent.id,
                siteOrigin,
              }),
            });
          }
        } catch {
          // 邮件发送失败不阻断评论创建
        }
      }
      return c.json({
        success: true,
        message: parentId ? "回复已发布" : "评论已发布",
        comment: {
          id: created.id,
          postId: created.postId,
          authorName: created.authorName,
          content: created.content,
          approved: created.approved,
          parentId: created.parentId,
          isAdmin: created.isAdmin,
          createdAt: created.createdAt,
        },
      });
    }

    // 访客提交需审核，通知管理员
    await sendEmail(c, {
      to: adminEmail,
      subject: `[Monolith] 新评论待审核: ${slug}`,
      html: `<p><strong>${escHtml(authorName)}</strong> 刚刚在文章 <code>${escHtml(slug)}</code> 提交了评论：</p>
             <blockquote style="border-left: 4px solid #eee; padding-left: 10px; color: #555;">${escHtml(content)}</blockquote>
             <p>邮箱: ${escHtml(authorEmail || "无")}</p>
             <p><a href="${siteOrigin}/admin/comments">前往后台审核</a></p>`,
    });

    return c.json({ success: true, message: parentId ? "回复已提交，审核通过后公开" : "评论已提交，等待审核" });
  } catch (err) {
    const failure = toPublicCommentSubmissionErrorResponse(err, { isReply: parentId != null });
    return c.json({ error: failure.error }, failure.status);
  }
});

// 获取留言板留言（仅已审核，不暴露邮箱）
app.get("/api/guestbook", async (c) => {
  const beforeId = Number.parseInt(c.req.query("before") || "", 10);
  const pageSize = 20;
  const messages = await c.get("db").getApprovedGuestbookMessages(
    pageSize + 1,
    Number.isInteger(beforeId) && beforeId > 0 ? beforeId : undefined,
  );
  const hasMore = messages.length > pageSize;
  const items = messages.slice(0, pageSize).map(publicGuestbookMessage);
  return c.json({
    items,
    nextCursor: hasMore ? items.at(-1)?.id ?? null : null,
  });
});

// 获取公开碎碎念列表（/notes · /now）
app.get("/api/notes", async (c) => {
  const beforeId = Number.parseInt(c.req.query("before") || "", 10);
  const rawLimit = Number.parseInt(c.req.query("limit") || "20", 10);
  const pageSize = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20;
  const rows = await c.get("db").getPublishedNotes(
    pageSize + 1,
    Number.isInteger(beforeId) && beforeId > 0 ? beforeId : undefined,
  );
  const hasMore = rows.length > pageSize;
  const items = rows.slice(0, pageSize);
  c.header("Cache-Control", "public, max-age=15, s-maxage=60, stale-while-revalidate=30");
  return c.json({
    items,
    hasMore,
    nextBeforeId: hasMore ? items.at(-1)?.id ?? null : null,
  });
});

// 提交留言板留言（公开接口，需审核后才显示）
app.post("/api/guestbook", async (c) => {
  const ip = getClientIp(c);
  const rateLimits = await getRateLimitSettings(c.get("db"));
  if (isRateLimited(guestbookAttempts, ip, Date.now(), rateLimits.guestbook)) {
    return c.json({ error: "提交过于频繁，请稍后再试" }, 429);
  }

  const parsed = await readJson<{
    authorName: string;
    authorEmail?: string;
    content: string;
    _hp?: string;
  }>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  if (body._hp) return c.json({ success: true, message: "留言已提交，等待审核" });

  const authorName = normalizeText(body.authorName, 50);
  const authorEmail = normalizeOptionalEmail(body.authorEmail);
  const content = normalizeText(body.content, 2000);

  if (!authorName || !content) {
    return c.json({ error: "昵称和留言内容不能为空" }, 400);
  }
  if (body.authorEmail && !authorEmail) {
    return c.json({ error: "邮箱格式无效" }, 400);
  }

  const message = await c.get("db").addGuestbookMessage({
    authorName,
    authorEmail,
    content,
  });
  await triggerWebhook(c, "guestbook_message_submitted", { id: message.id, authorName });
  return c.json({ success: true, message: "留言已提交，等待审核" }, 201);
});

// 获取文章表情反应统计
app.get("/api/posts/:slug/reactions", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.json({ error: "文章未找到" }, 404);
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);
  const reactions = await db.getReactions(slug);
  return c.json(reactions);
});

// 切换表情反应（无需登录，IP 去重）
app.post("/api/posts/:slug/reactions", async (c) => {
  const slug = c.req.param("slug");
  const parsed = await readJson<{ type: string }>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const validTypes = ["like", "heart", "celebrate", "think"];
  if (!validTypes.includes(body.type)) {
    return c.json({ error: "无效的反应类型" }, 400);
  }

  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.json({ error: "文章未找到" }, 404);
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);

  // IP hash 去重（使用环境变量盐值，避免源码泄露后可反推）
  const ip = c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For") || "unknown";
  const reactionSalt = c.env.REACTION_SALT || "monolith-reaction-default";
  const encoder = new TextEncoder();
  const data = encoder.encode(ip + ":" + reactionSalt);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const ipHash = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");

  const result = await db.toggleReaction(slug, body.type, ipHash);
  const reactions = await db.getReactions(slug);
  return c.json({ ...result, reactions });
});

/* ── 修订历史（公开）────────────────────────────────────────────
   前台「本文修订」面板的数据源。列表接口只给时间、标题与字数，不返回旧正文：
   旧版本不应成为可被搜索引擎单独收录的重复内容。正文仅在选定某一版后、
   与当前正文对比时返回。访问校验与文章页一致：未发布 404，受保护 401。 */

const REVISION_HISTORY_LIMIT = 50;

/**
 * 修订历史共用的快照排序：时间倒序，同一时间再按 ID 倒序。
 * `getPostVersions` 只按时间排序，而 D1 / Turso 的时间戳精确到秒，同一秒内的多份快照
 * 顺序不确定。ID 自增，正好给出同秒内的保存先后。排序放在路由层，三个存储适配器都不用改。
 */
function sortSnapshots<T extends { id: number; createdAt: string }>(snapshots: T[]): T[] {
  return [...snapshots].sort((a, b) => {
    const byTime = b.createdAt.localeCompare(a.createdAt);
    return byTime !== 0 ? byTime : b.id - a.id;
  });
}

/** 版本 ID 必须整个参数都是十进制数字；`parseInt` 会把 `1abc`、`1.5` 当成 1 */
function parseRevisionId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

app.get("/api/posts/:slug/revisions", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") {
    setPrivateNoStore(c);
    return c.json({ error: "文章未找到", code: "post_not_found" }, 404);
  }
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);
  else c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");

  const post = access.access.post;
  // 完整集合：第 N 份的「上一版」要从完整序列里取，先截断会把第 51 份误标成初版
  const snapshots = sortSnapshots(await db.getPostVersions(slug));
  const versions = snapshots.slice(0, REVISION_HISTORY_LIMIT).map((snapshot, index) => {
    const previous = snapshots[index + 1];
    return {
      id: snapshot.id,
      createdAt: snapshot.createdAt,
      title: snapshot.title,
      chars: countContentChars(snapshot.content),
      // 与更早一份快照相比的净增删；只有真正的最早一份没有比较对象
      delta: previous ? netContentDelta(previous.content, snapshot.content) : null,
    };
  });

  return c.json({
    current: { updatedAt: post.updatedAt, chars: countContentChars(post.content) },
    // 当前正文相对最新一份快照的净增删。净值为 0 只说明篇幅没变，不能据此认为正文一致，
    // 所以另给一个按内容比较的明确标志。
    currentDelta: snapshots.length > 0 ? netContentDelta(snapshots[0].content, post.content) : null,
    currentMatchesLatest: snapshots.length > 0 && snapshots[0].content === post.content,
    versions,
  });
});

app.get("/api/posts/:slug/revisions/:id", async (c) => {
  const slug = c.req.param("slug");
  const versionId = parseRevisionId(c.req.param("id"));
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") {
    setPrivateNoStore(c);
    return c.json({ error: "文章未找到", code: "post_not_found" }, 404);
  }
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);
  else c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  if (versionId === null) return c.json({ error: "无效的版本 ID" }, 400);

  // 只接受属于本文章、且在展示上限内的快照（排序与列表接口一致）
  const snapshot = sortSnapshots(await db.getPostVersions(slug))
    .slice(0, REVISION_HISTORY_LIMIT)
    .find((item) => item.id === versionId);
  if (!snapshot) return c.json({ error: "版本不存在", code: "revision_not_found" }, 404);

  return c.json({
    id: snapshot.id,
    createdAt: snapshot.createdAt,
    title: snapshot.title,
    diff: diffMarkdown(snapshot.content, access.access.post.content),
  });
});

// 公开：获取前台需要的设置（不含敏感信息）
app.get("/api/settings/public", async (c) => {
  const db = c.get("db");
  const all = await db.getSettings();
  return c.json({
    site_title: all.site_title || "Monolith",
    site_description: all.site_description || "",
    site_tagline: all.site_tagline || "",
    hero_kicker: all.hero_kicker || "",
    hero_subtitle: all.hero_subtitle || "",
    hero_description: all.hero_description || "",
    hero_actions: all.hero_actions || "",
    hero_topics: all.hero_topics || "",
    site_icon: all.site_icon || "",
    site_og_image: all.site_og_image || "",
    footer_text: all.footer_text || "",
    author_name: all.author_name || "Monolith",
    author_title: all.author_title || "",
    author_bio: all.author_bio || "",
    author_avatar: all.author_avatar || "",
    github_url: all.github_url || "",
    twitter_url: all.twitter_url || "",
    email: all.email || "",
    social_links: all.social_links || "",
    rss_enabled: all.rss_enabled || "true",
    custom_header: all.custom_header || "",
    custom_footer: all.custom_footer || "",
    site_timezone: normalizeSiteTimezone(all.site_timezone),
    date_precision: all.date_precision === "datetime_seconds"
      ? "datetime_seconds"
      : all.date_precision === "datetime" ? "datetime" : "date",
    turnstile_enabled: all.turnstile_enabled === "true" ? "true" : "false",
    turnstile_sitekey: all.turnstile_sitekey || "",
    newsletter_enabled: all.newsletter_enabled === "true" ? "true" : "false",
    newsletter_turnstile_enabled: all.newsletter_turnstile_enabled === "true" ? "true" : "false",
    webmention_enabled: all.webmention_enabled === "true" ? "true" : "false",
    site_theme_mode: all.site_theme_mode === "light" || all.site_theme_mode === "dark" ? all.site_theme_mode : "system",
    site_theme_design: all.site_theme_design === "apple" || all.site_theme_design === "pixel" || all.site_theme_design === "voxel" ? all.site_theme_design : "classic",
    site_theme_accent: normalizeThemeAccent(all.site_theme_accent),
    custom_theme_json: (() => {
      const raw = all.custom_theme_json || "";
      if (!raw.trim()) return "";
      const checked = validateCustomThemeJson(raw);
      return checked.ok ? JSON.stringify(checked.theme) : "";
    })(),
    home_layout_json: normalizeHomeLayoutJson(all.home_layout_json),
    home_layout_visitor_diy: all.home_layout_visitor_diy === "false" ? "false" : "true",
    custom_snippets: all.custom_snippets || "",
  });
});

app.get("/api/friends", async (c) => {
  const db = c.get("db");
  const links = await db.getApprovedFriendLinks();
  if (links.length > 0) {
    return c.json(links.map(publicFriendLink));
  }

  const settings = await db.getSettings();
  const legacyLinks = parseSocialLinksSetting(settings.social_links || "");
  return c.json(legacyLinks.map((link, index) => ({
    id: -index - 1,
    name: link.name,
    url: link.url,
    description: link.description || "",
    avatarUrl: link.avatarUrl || "",
    sortOrder: link.sortOrder ?? index,
  })));
});

// 公开：友链「朋友圈」RSS 聚合流（每站最多近期 3 条防刷屏，仅纯文本与 http/https 外链）
app.get("/api/friends/feed", async (c) => {
  const rows = await c.get("db").getFriendFeedItems(120);
  const perFriendCount = new Map<number, number>();
  const items = [];
  for (const row of rows) {
    const count = perFriendCount.get(row.friendId) ?? 0;
    if (count >= 3) continue;
    perFriendCount.set(row.friendId, count + 1);
    items.push({
      id: row.id,
      friendId: row.friendId,
      friendName: row.friendName,
      friendUrl: row.friendUrl,
      friendAvatarUrl: row.friendAvatarUrl,
      title: row.title,
      url: row.url,
      summary: row.summary,
      publishedAt: row.publishedAt,
    });
    if (items.length >= 60) break;
  }
  c.header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=60");
  return c.json({ items });
});

app.post("/api/friends/apply", async (c) => {
  const ip = getClientIp(c);
  const rateLimits = await getRateLimitSettings(c.get("db"));
  if (isRateLimited(friendLinkAttempts, ip, Date.now(), rateLimits.friendLink)) {
    return c.json({ error: "提交过于频繁，请稍后再试" }, 429);
  }

  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const name = normalizeText(body.name, 80);
  const url = normalizePublicUrl(body.url);
  const description = normalizeText(body.description, 240);
  const avatarUrl = normalizePublicUrl(body.avatarUrl);
  const ownerName = normalizeText(body.ownerName, 80);
  const ownerEmail = normalizeOptionalEmail(body.ownerEmail);

  if (!name || !url || !description) {
    return c.json({ error: "请填写站点名称、有效 URL 和简介" }, 400);
  }
  if (body.ownerEmail && !ownerEmail) {
    return c.json({ error: "联系邮箱格式无效" }, 400);
  }

  try {
    const link = await c.get("db").createFriendLink({
      name,
      url,
      description,
      avatarUrl,
      ownerName,
      ownerEmail,
      status: "pending",
      source: "submission",
    });
    await triggerWebhook(c, "friend_link_submitted", { id: link.id, name, url });
    notifyFriendSubmission(c, link);
    return c.json({ success: true }, 201);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return c.json({ error: "该站点 URL 已提交或已存在" }, 409);
    }
    console.error("Failed to create friend link submission", error);
    return c.json({ error: "友链申请暂时无法提交，请稍后再试" }, 500);
  }
});

// 公开流量统计（侧边栏折线图）
app.get("/api/stats/traffic", async (c) => {
  const db = c.get("db");
  const [chart, stats] = await Promise.all([
    db.getDailyViews(14),
    db.getViewStats(1),   // 只取 top1 即可，主要用 totalViews
  ]);
  return c.json({
    totalViews: stats.totalViews,
    totalPosts: stats.topPosts.length > 0 ? undefined : 0, // 前端已有文章数，无需重复传
    chart,
  });
});

const parseUtcDate = (raw?: string | null): Date => {
  if (!raw) return new Date(NaN);
  const trimmed = raw.trim();
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+$/.test(trimmed)
      ? `${trimmed.replace(" ", "T")}Z`
      : trimmed;
  return new Date(normalized);
};

// RSS 2.0 XML feed
app.get("/rss.xml", async (c) => {
  const db = c.get("db");

  // 读取站点信息（一次查 settings 即可同时判断 rss_enabled）
  const settings = await db.getSettings();
  if (settings.rss_enabled === "false") return c.text("RSS 未开启", 404);

  // Pages 用同一条公开文章查询批量取正文；普通 XML 请求仍只读取摘要。
  const withMarkdown = c.req.method === "GET" && c.req.query("format") === RSS_DATA_FORMAT;
  const posts = await db.getRecentPublishedPosts(20, { includeContent: withMarkdown });
  const configuredOrigin = normalizeRssOrigin(settings.site_origin) ?? normalizeRssOrigin(c.env.SITE_ORIGIN);
  const buildDate = new Date().toUTCString();
  const feed: RssFeed = {
    siteTitle: settings.site_title || "Monolith",
    siteDescription: settings.site_description || "",
    // Leave the origin unset in feed data so Pages can supply its public request origin.
    siteOrigin: configuredOrigin ?? (withMarkdown ? "" : new URL(c.req.url).origin),
    buildDate,
    items: posts.map((post) => {
      const pubDate = parseUtcDate(post.createdAt);
      return {
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt || "",
        pubDate: Number.isNaN(pubDate.getTime()) ? buildDate : pubDate.toUTCString(),
        ...(withMarkdown ? { markdown: post.content } : {}),
      };
    }),
  };

  if (withMarkdown) return c.json(feed, 200, { "Cache-Control": "no-store" });

  return new Response(renderRssFeed(feed), {
    headers: { "Content-Type": RSS_CONTENT_TYPE, "Cache-Control": RSS_CACHE_CONTROL },
  });
});

// 独立碎碎念 RSS 2.0 源（/notes/rss.xml，仅输出已发布公开动态）
app.get("/notes/rss.xml", async (c) => {
  const db = c.get("db");
  const settings = await db.getSettings();
  if (settings.rss_enabled === "false") return c.text("RSS 未开启", 404);

  const items = await db.getPublishedNotes(30);
  const configuredOrigin = normalizeRssOrigin(settings.site_origin) ?? normalizeRssOrigin(c.env.SITE_ORIGIN);
  const siteOrigin = configuredOrigin ?? new URL(c.req.url).origin;
  const buildDate = new Date().toUTCString();

  const xml = renderNotesRssFeed({
    siteTitle: settings.site_title || "Monolith",
    siteDescription: settings.site_description || "",
    siteOrigin,
    buildDate,
    items: items.map((note) => {
      const pubDate = parseUtcDate(note.createdAt);
      return {
        id: note.id,
        content: note.content,
        linkUrl: note.linkUrl,
        linkTitle: note.linkTitle,
        mediaUrls: note.mediaUrls,
        tags: note.tags,
        pubDate: Number.isNaN(pubDate.getTime()) ? buildDate : pubDate.toUTCString(),
      };
    }),
  });

  return new Response(xml, {
    headers: { "Content-Type": RSS_CONTENT_TYPE, "Cache-Control": RSS_CACHE_CONTROL },
  });
});

// sitemap.xml — 动态站点地图
app.get("/sitemap.xml", async (c) => {
  const db = c.get("db");
  const settings = await db.getSettings();
  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);

  const [allPosts, allPages] = await Promise.all([
    db.getRecentPublishedPosts(1000, { includeContent: false }),
    db.getPublishedPages(),
  ]);

  const escXml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const urls: string[] = [];
  const seenLocs = new Set<string>([`${siteUrl}/`]);

  let homeLastMod = "";
  let latestMs = -1;
  for (const post of allPosts) {
    const parsed = parseUtcDate(post.updatedAt || post.createdAt);
    const ms = parsed.getTime();
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      homeLastMod = parsed.toISOString().split("T")[0];
    }
  }

  // 首页
  urls.push(`  <url>
    <loc>${escXml(siteUrl)}/</loc>
    ${homeLastMod ? `<lastmod>${homeLastMod}</lastmod>\n    ` : ""}<changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>`);

  // 归档页（控制台可关）
  if (settings.sitemap_include_archive !== "false") {
    urls.push(`  <url>
    <loc>${escXml(siteUrl)}/archive</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`);
    seenLocs.add(`${siteUrl}/archive`);
  }

  // 内置公开导航页
  const builtInPaths = ["/about", "/friends", "/guestbook", "/notes", "/now", "/circle", "/colophon"];
  if (settings.newsletter_enabled === "true") builtInPaths.push("/newsletter");
  for (const builtInPath of builtInPaths) {
    const builtInLoc = `${siteUrl}${builtInPath}`;
    if (seenLocs.has(builtInLoc)) continue;
    seenLocs.add(builtInLoc);
    urls.push(`  <url>
    <loc>${escXml(builtInLoc)}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`);
  }

  // 文章
  for (const post of allPosts) {
    urls.push(`  <url>
    <loc>${escXml(siteUrl)}/posts/${escXml(post.slug)}</loc>
    ${(() => { const d = parseUtcDate(post.updatedAt || post.createdAt); return `<lastmod>${Number.isNaN(d.getTime()) ? new Date().toISOString().split("T")[0] : d.toISOString().split("T")[0]}</lastmod>`; })()}
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>`);
    seenLocs.add(`${siteUrl}/posts/${post.slug}`);
  }

  // 独立页面 — frontend route is /page/:slug (see client/src/app.tsx)
  for (const page of allPages) {
    urls.push(`  <url>
    <loc>${escXml(siteUrl)}/page/${escXml(page.slug)}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`);
    seenLocs.add(`${siteUrl}/page/${page.slug}`);
  }

  // 额外 URL（控制台配置；支持绝对地址或以 / 开头的相对路径）
  for (const raw of (settings.sitemap_extra_urls || "").split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // URL 内不允许出现空白、反斜杠或引号等非法字符
    if (/[\s"'<>\\]/.test(trimmed)) continue;
    const absolute = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `${siteUrl}/${trimmed.replace(/^\/+/, "")}`;
    try {
      new URL(absolute);
    } catch {
      continue;
    }
    if (seenLocs.has(absolute)) continue;
    seenLocs.add(absolute);
    urls.push(`  <url>
    <loc>${escXml(absolute)}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`);
  }

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`;

  return new Response(sitemap, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
});

// robots.txt — 爬虫规则
app.get("/robots.txt", async (c) => {
  const settings = await c.get("db").getSettings();
  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);

  const lines: string[] = ["User-agent: *", "Allow: /"];
  if (settings.robots_default_block !== "false") {
    lines.push("Disallow: /admin", "Disallow: /api/admin");
  }
  // 自定义规则：逐行白名单校验，仅放行常见指令与注释行
  const allowedRule = /^(User-agent|Allow|Disallow|Crawl-delay|Sitemap):/i;
  for (const raw of (settings.robots_extra_rules || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (!allowedRule.test(line)) continue;
    lines.push(line);
  }
  lines.push("", `Sitemap: ${siteUrl}/sitemap.xml`);

  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
});

// IndexNow 密钥文件 — 搜索引擎收到提交后抓取此文件校验站点所有权（内容即密钥）
app.get("/indexnow-key.txt", async (c) => {
  const key = sanitizeIndexNowKey(await c.get("db").getSetting("indexnow_key"));
  if (!key) return c.text("IndexNow key not configured", 404);
  return new Response(key, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
});

/* ── AI 内容接口：llms.txt / llms-full.txt / /posts/:slug.md ────────── */

// llms.txt — AI/Agent 友好站点索引（llmstxt.org），由发布数据直接构建，不爬自己
app.get("/llms.txt", async (c) => {
  const db = c.get("db");
  if (await db.getSetting("llms_enabled") === "false") return c.text("llms.txt 未开启", 404);
  const settings = await db.getSettings();
  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);
  const [posts, pages] = await Promise.all([db.getPublishedPosts(), db.getPublishedPages()]);
  const body = renderLlmsTxt(
    { title: settings.site_title || "Monolith", description: settings.site_description || "" },
    posts.map((p) => ({ title: p.title, url: `${siteUrl}/posts/${p.slug}`, description: p.excerpt || "", category: p.category })),
    pages.map((p) => ({ title: p.title, url: `${siteUrl}/page/${p.slug}` })),
  );
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
});

// llms-full.txt — 全文输出（最近 500 篇）；弱 ETag 由数量与最新更新时间构成，支持 304
app.get("/llms-full.txt", async (c) => {
  const db = c.get("db");
  if (await db.getSetting("llms_enabled") === "false") return c.text("llms.txt 未开启", 404);
  const settings = await db.getSettings();
  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);
  const posts = await db.getRecentPublishedPosts(500);
  const maxUpdated = posts.reduce((acc, p) => {
    const t = new Date(p.updatedAt || p.createdAt).getTime();
    return Number.isFinite(t) && t > acc ? t : acc;
  }, 0);
  const etag = `W/"llms-full-${posts.length}-${maxUpdated}"`;
  if (c.req.header("If-None-Match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }
  const body = renderLlmsFullTxt(
    { title: settings.site_title || "Monolith", description: settings.site_description || "" },
    posts.map((p) => ({ title: p.title, url: `${siteUrl}/posts/${p.slug}`, description: p.excerpt || "", markdown: p.content })),
  );
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600", ETag: etag },
  });
});

// /posts/:slug.md — 文章 Markdown 输出（frontmatter + 原文），供 Agent / 工具链消费；
// 可见性与 HTML 版一致（仅已发布且到发布时间的文章），不受 llms_enabled 开关影响
app.get("/posts/:filename{.+\\.md}", async (c) => {
  const slug = c.req.param("filename").replace(/\.md$/i, "");
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.text("文章不存在或未发布", 404);
  if (access.status === "locked") {
    setPrivateNoStore(c);
    return c.text("需要密码", 401);
  }
  const post = access.access.post;
  const cacheControl = access.unlockRequired
    ? "private, no-store, max-age=0"
    : "public, max-age=600";

  const settings = await db.getSettings();
  const siteUrl = pickSiteOrigin(settings, c.env, c.req.url);
  const etag = `W/"md-${slug}-${post.updatedAt || post.createdAt}"`;
  if (c.req.header("If-None-Match") === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        ...(access.unlockRequired
          ? { "Cache-Control": cacheControl, Vary: "Cookie, Authorization" }
          : {}),
      },
    });
  }

  const frontmatter = [
    "---",
    `title: ${JSON.stringify(post.title)}`,
    `date: ${post.createdAt}`,
    `updated: ${post.updatedAt}`,
    ...(post.category ? [`category: ${JSON.stringify(post.category)}`] : []),
    ...(post.tags?.length ? [`tags: ${JSON.stringify(post.tags)}`] : []),
    `canonical: ${siteUrl}/posts/${post.slug}`,
    "---",
    "",
  ].join("\n");
  return new Response(`${frontmatter}${post.content}\n`, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": cacheControl,
      ETag: etag,
      ...(access.unlockRequired ? { Vary: "Cookie, Authorization" } : {}),
    },
  });
});

/* ── 速率限制（控制台可配，短 TTL 缓存避免每次命中读 D1）─────────────────── */
type AttemptRecord = { count: number; firstAttempt: number };
const loginAttempts = new Map<string, AttemptRecord>();
const friendLinkAttempts = new Map<string, AttemptRecord>();
const guestbookAttempts = new Map<string, AttemptRecord>();
const commentAttempts = new Map<string, AttemptRecord>();
const newsletterAttempts = new Map<string, AttemptRecord>();
const webmentionAttempts = new Map<string, AttemptRecord>();
const RATE_LIMIT_MAX_KEYS = 1000;

function clampIntSetting(value: string | undefined, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

type RateLimitRule = { limit: number; windowMs: number };
let rateLimitSettingsCache: {
  login: RateLimitRule;
  friendLink: RateLimitRule;
  guestbook: RateLimitRule;
  comment: RateLimitRule;
  newsletter: RateLimitRule;
  webmention: RateLimitRule;
  fetchedAt: number;
} | null = null;
const RATE_LIMIT_SETTINGS_TTL = 15_000;

async function getRateLimitSettings(db: IDatabase) {
  const now = Date.now();
  if (rateLimitSettingsCache && now - rateLimitSettingsCache.fetchedAt < RATE_LIMIT_SETTINGS_TTL) {
    return rateLimitSettingsCache;
  }
  let settings: Record<string, string> = {};
  try { settings = await db.getSettings(); } catch { /* 失败回退默认值 */ }
  rateLimitSettingsCache = {
    login: {
      limit: clampIntSetting(settings.login_rate_limit, 1, 100, 5),
      windowMs: clampIntSetting(settings.login_rate_window_minutes, 1, 1440, 15) * 60_000,
    },
    friendLink: {
      limit: clampIntSetting(settings.friendlink_rate_limit, 1, 100, 3),
      windowMs: clampIntSetting(settings.friendlink_rate_window_hours, 1, 720, 1) * 3_600_000,
    },
    guestbook: {
      limit: clampIntSetting(settings.guestbook_rate_limit, 1, 100, 5),
      windowMs: clampIntSetting(settings.guestbook_rate_window_hours, 1, 720, 1) * 3_600_000,
    },
    comment: {
      limit: clampIntSetting(settings.comment_rate_limit, 1, 100, 3),
      windowMs: clampIntSetting(settings.comment_rate_window_minutes, 1, 1440, 5) * 60_000,
    },
    newsletter: {
      limit: clampIntSetting(settings.newsletter_rate_limit, 1, 100, 5),
      windowMs: clampIntSetting(settings.newsletter_rate_window_hours, 1, 720, 1) * 3_600_000,
    },
    webmention: {
      limit: clampIntSetting(settings.webmention_rate_limit, 1, 100, 10),
      windowMs: clampIntSetting(settings.webmention_rate_window_hours, 1, 720, 1) * 3_600_000,
    },
    fetchedAt: now,
  };
  return rateLimitSettingsCache;
}

function getClientIp(c: any): string {
  const cfIp = c.req.header("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  return c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
}

function isRateLimited(
  map: Map<string, AttemptRecord>,
  ip: string,
  now: number,
  rule: RateLimitRule,
): boolean {
  for (const [key, record] of map.entries()) {
    if ((now - record.firstAttempt) >= rule.windowMs) map.delete(key);
  }
  while (map.size > RATE_LIMIT_MAX_KEYS) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
  const record = map.get(ip);
  if (record && record.count >= rule.limit && (now - record.firstAttempt) < rule.windowMs) {
    return true;
  }
  if (!record || (now - record.firstAttempt) >= rule.windowMs) {
    map.set(ip, { count: 1, firstAttempt: now });
  } else {
    record.count++;
  }
  return false;
}

function getMissingAuthSecrets(env: Partial<Bindings>) {
  return [
    ["ADMIN_PASSWORD", env.ADMIN_PASSWORD],
    ["JWT_SECRET", env.JWT_SECRET],
  ].filter(([, value]) => typeof value !== "string" || value.length === 0).map(([key]) => key);
}

/* ── Cloudflare Turnstile（登录人机验证）──── */

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

async function verifyTurnstileToken(token: string, secret: string, ip: string): Promise<boolean> {
  try {
    const form = new URLSearchParams({ secret, response: token });
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!res.ok) return false;
    const data = await res.json() as { success?: boolean };
    return data.success === true;
  } catch {
    // 校验服务不可达时按失败处理，避免防护被网络错误绕过
    return false;
  }
}

/* ── 认证 API ──────────────────────────────── */

// 登录
app.post("/api/auth/login", async (c) => {
  c.header("Cache-Control", "no-store");
  const missingSecrets = getMissingAuthSecrets(c.env);
  if (missingSecrets.length > 0) {
    return c.json({
      error: "后台认证未完成配置，请在 Cloudflare Workers 中配置 ADMIN_PASSWORD 和 JWT_SECRET 后重新部署。",
      missing: missingSecrets,
    }, 503);
  }

  const ip = getClientIp(c);

  // 速率限制（控制台可配）
  const rateLimits = await getRateLimitSettings(c.get("db"));
  if (isRateLimited(loginAttempts, ip, Date.now(), rateLimits.login)) {
    return c.json({ error: "尝试次数过多，请稍后再试" }, 429);
  }

  const parsed = await readJson<{ password: string; turnstile_token?: string }>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  // Cloudflare Turnstile 人机验证：控制台开启且已填写 Site Key 时生效
  const settings = await c.get("db").getSettings();
  if (settings.turnstile_enabled === "true" && settings.turnstile_sitekey?.trim()) {
    if (!c.env.TURNSTILE_SECRET) {
      return c.json({
        error: "已开启登录人机验证，但 Workers 未配置 TURNSTILE_SECRET。请执行 npx wrangler secret put TURNSTILE_SECRET --name monolith-server 后重试。",
        code: "turnstile_secret_missing",
      }, 503);
    }
    if (!body.turnstile_token) {
      return c.json({ error: "请先完成人机验证", code: "turnstile_required" }, 400);
    }
    const verified = await verifyTurnstileToken(body.turnstile_token, c.env.TURNSTILE_SECRET, ip);
    if (!verified) {
      return c.json({ error: "人机验证未通过，请重试", code: "turnstile_invalid" }, 403);
    }
  }

  if (typeof body.password !== "string" || !body.password || !(await secretEquals(body.password, c.env.ADMIN_PASSWORD))) {
    return c.json({ error: "密码错误" }, 401);
  }

  // 登录成功后清除速率限制
  loginAttempts.delete(ip);

  const now2 = Math.floor(Date.now() / 1000);
  // 会话时长：控制台 jwt_session_days（1-90 天），默认 7 天
  const sessionDays = clampIntSetting(settings.jwt_session_days, 1, 90, 7);
  const token = await sign(
    { sub: "admin", scope: "admin", iat: now2, exp: now2 + sessionDays * 86400 },
    c.env.JWT_SECRET,
    "HS256"
  );

  return c.json({ token });
});

// 验证当前登录状态
app.get("/api/auth/me", async (c) => {
  c.header("Cache-Control", "no-store");
  const auth = await authenticateAdminBearer(c.req.header("Authorization"), c.env);
  if (!auth.ok) {
    return c.json({ authenticated: false });
  }
  return c.json({ authenticated: true, user: "admin" });
});

/* ── 内置远程 MCP 端点（Streamable HTTP，无状态 JSON-RPC 2.0）── */
app.all("/api/mcp", async (c) => {
  if (c.req.method === "OPTIONS") {
    return c.body(null, 204);
  }
  const auth = await authenticateAdminBearer(c.req.header("Authorization"), c.env);
  if (!auth.ok) {
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Authorization");
    if (auth.reason === "missing_header") {
      return c.json({ error: "未认证：请携带 Authorization: Bearer <MCP_API_TOKEN>" }, 401);
    }
    return c.json({ error: "认证无效或已过期", code: "admin_unauthorized" }, 401);
  }

  const db = c.get("db");
  const settings = await db.getSettings().catch(() => ({} as Record<string, string>));
  const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);

  return handleMcpHttpRequest(c.req.raw, {
    db,
    siteOrigin,
    normalizeSettings,
    validateHomeLayoutJson: validateHomeLayoutJsonServer,
    extractFirstImage,
    onPostMutated: async (post, action, isLocked) => {
      await triggerWebhook(
        c,
        action === "created" ? "post_created" : "post_updated",
        isLocked ? { slug: post.slug, locked: true } : post,
      );
      if (isPostPubliclyVisible(post) && !isLocked) {
        await notifyIndexNow(c, [`posts/${post.slug}`]);
        if (settings[WEBMENTION_OUTBOUND_ENABLED_KEY] === "true") {
          scheduleBestEffort(c, sendWebmentionsForPost(db, post.slug, { siteOrigin }));
        }
      }
    },
  });
});

/* ── 管理 API（需要认证）─────────────────── */

// 管理员鉴权中间件（支持 MCP_API_TOKEN 恒时校验与 JWT_SECRET HS256 验签）
app.use("/api/admin/*", async (c, next) => {
  const auth = await authenticateAdminBearer(c.req.header("Authorization"), c.env);
  if (!auth.ok) {
    if (auth.reason === "missing_header") {
      return c.json({ error: "未认证" }, 401);
    }
    return c.json({ error: "认证无效或已过期", code: "admin_unauthorized" }, 401);
  }
  c.set("jwtPayload", auth.payload);
  await next();
});

// 获取所有文章（含未发布，管理后台用）
app.get("/api/admin/posts", async (c) => {
  const db = c.get("db");
  const result = await db.getAllPosts();
  setPrivateNoStore(c);
  return c.json(result);
});

// 获取单篇文章（后台编辑器专用：不受访问密码拦截，但绝不返回密码哈希）
app.get("/api/admin/posts/:slug", async (c) => {
  const db = c.get("db");
  const access = await db.getPostAccess(c.req.param("slug"));
  setPrivateNoStore(c);
  if (!access) return c.json({ error: "文章未找到" }, 404);

  // 只返回锁的 kind/key，不返回哈希；同时让编辑器知道单篇锁之外的继承锁。
  return c.json({
    ...access.post,
    hasPassword: access.locks.some((lock) => lock.kind === "post"),
    inheritedLocks: access.locks
      .filter((lock) => lock.kind !== "post")
      .map((lock) => ({ kind: lock.kind, key: lock.key })),
  });
});

// 访问控制：列出 / 设置 / 移除文章、标签、分类、系列密码
const CONTENT_LOCK_KINDS = new Set<ContentLockKind>(["post", "tag", "category", "series"]);

app.get("/api/admin/locks", async (c) => {
  const locks = await c.get("db").listContentLocks();
  setPrivateNoStore(c);
  return c.json(locks);
});

app.put("/api/admin/locks", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ kind?: unknown; name?: unknown; password?: unknown }>(c);
  if (!parsed.ok) return parsed.response;

  const kind = parsed.body.kind;
  if (typeof kind !== "string" || !CONTENT_LOCK_KINDS.has(kind as ContentLockKind)) {
    return c.json({ error: "无效的锁类型", code: "invalid_kind" }, 400);
  }
  const lockKind = kind as ContentLockKind;

  const name = typeof parsed.body.name === "string" ? parsed.body.name.trim() : "";
  if (!name || name.length > 128) {
    return c.json({ error: "名称不能为空且不能超过 128 个字符", code: "invalid_name" }, 400);
  }

  const db = c.get("db");
  const rawPassword = parsed.body.password;
  if (rawPassword === null || rawPassword === undefined || rawPassword === "") {
    // 移除锁不要求目标仍存在：文章/分组删除后留下的孤儿锁也必须能清理。
    await db.setContentLock(lockKind, name, null);
    await purgeZoneCacheBestEffort(c);
    return c.json({ success: true, locked: false });
  }

  if (!(await db.contentGroupExists(lockKind, name))) {
    return c.json({ error: "目标文章 / 标签 / 分类 / 系列不存在", code: "group_not_found" }, 404);
  }

  const password = normalizePassword(rawPassword);
  if (!password) {
    return c.json({ error: "密码不能为空且不能超过 256 个字符", code: "invalid_password" }, 400);
  }

  const hash = await hashPassword(password, resolvePbkdf2Iterations(c.env));
  await db.setContentLock(lockKind, name, hash);
  await purgeZoneCacheBestEffort(c);
  return c.json({ success: true, locked: true });
});

// 阅读统计数据
app.get("/api/admin/stats", async (c) => {
  const db = c.get("db");
  const stats = await db.getViewStats(10);
  return c.json(stats);
});

// 访客分析数据
app.get("/api/admin/analytics", async (c) => {
  let days = parseInt(c.req.query("days") || "7", 10);
  if (isNaN(days) || days <= 0) days = 7;
  const db = c.get("db");
  const safeDays = Math.min(days, 90);
  const [analytics, broaderAnalytics, posts] = await Promise.all([
    db.getAnalytics(safeDays),
    db.getAnalytics(Math.min(safeDays * 2, 180)),
    db.getPublishedPosts(),
  ]);
  const currentDates = new Set(analytics.visitsByDay.map((item) => item.date));
  const previousVisitsByDay = broaderAnalytics.visitsByDay
    .filter((item) => !currentDates.has(item.date))
    .slice(-safeDays);
  return c.json(attachAnalyticsInsights(analytics, {
    days: safeDays,
    previousVisitsByDay,
    posts,
  }));
});

// 访客分析数据 — AE 增强版（CF 专属，仅在 D1 后端 + 配置好 API Token 时可用）
app.get("/api/admin/analytics/ae", async (c) => {
  // 守卫：仅 D1 后端支持 AE（默认未设 DB_PROVIDER 视为 d1）
  const provider = (c.env.DB_PROVIDER || "d1").toLowerCase();
  if (provider !== "d1") {
    return c.json({
      error: "AE analytics is Cloudflare-only (D1 deployment)",
      provider,
    }, 501);
  }
  const settings = await c.get("db").getSettings();
  const accountId = settings.cloudflare_account_id?.trim() || c.env.CLOUDFLARE_ACCOUNT_ID || "";
  if (!accountId || !c.env.CLOUDFLARE_API_TOKEN) {
    return c.json({
      error: "Missing CLOUDFLARE_API_TOKEN or Cloudflare account ID; configure the token as a Worker secret and the account ID in the admin console or wrangler vars.",
    }, 503);
  }

  let days = parseInt(c.req.query("days") || "7", 10);
  if (isNaN(days) || days <= 0) days = 7;

  try {
    const db = c.get("db");
    const posts = await db.getPublishedPosts();
    const data = await queryAEAnalytics(
      { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: c.env.CLOUDFLARE_API_TOKEN },
      Math.min(days, 31),
      posts,
    );
    return c.json(data);
  } catch (err) {
    return c.json({
      error: err instanceof Error ? err.message : "AE query failed",
    }, 502);
  }
});

// 获取所有评论（管理后台）
app.get("/api/admin/comments", async (c) => {
  const db = c.get("db");
  const comments = await db.getAllComments();
  return c.json(comments);
});

// 审核评论
app.post("/api/admin/comments/:id/approve", async (c) => {
  const id = parseInt(c.req.param("id"));
  if (isNaN(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const result = await db.approveComment(id);
  if (!result.found) return c.json({ error: "评论不存在" }, 404);
  if (result.becameApproved && result.comment && result.parent && shouldNotifyCommentReply(result.parent)) {
    const { siteOrigin } = await getNotificationSettings(c);
    await sendEmail(c, { to: result.parent.authorEmail, ...buildCommentReplyEmail({ recipientName: result.parent.authorName, replyAuthorName: result.comment.authorName, replyContent: result.comment.content, postTitle: result.comment.postTitle, postSlug: result.comment.postSlug, parentCommentId: result.parent.id, siteOrigin }) });
  }
  return c.json({ success: true });
});

// 管理员回复任意已审核评论（直接公开）
app.post("/api/admin/comments/:id/replies", async (c) => {
  const parentId = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(parentId) || parentId <= 0) return c.json({ error: "无效 ID" }, 400);
  const parsed = await readJson<{ authorName?: unknown; content?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  let authorName = "博主";
  if (parsed.body.authorName !== undefined && parsed.body.authorName !== null) {
    if (typeof parsed.body.authorName !== "string") {
      return c.json({ error: "回复昵称必须为字符串" }, 400);
    }
    const trimmedName = parsed.body.authorName.trim();
    if (trimmedName.length > 50) {
      return c.json({ error: "回复昵称不能超过 50 字" }, 400);
    }
    if (trimmedName) authorName = trimmedName;
  }
  if (typeof parsed.body.content !== "string") {
    return c.json({ error: "回复内容必须为字符串" }, 400);
  }
  const content = parsed.body.content.trim();
  if (!content) return c.json({ error: "回复内容不能为空" }, 400);
  if (content.length > 2000) return c.json({ error: "回复内容不能超过 2000 字" }, 400);
  try {
    const { reply, parent } = await c.get("db").addCommentReply(parentId, { authorName, content });
    if (shouldNotifyCommentReply(parent)) {
      const { siteOrigin } = await getNotificationSettings(c);
      await sendEmail(c, { to: parent.authorEmail, ...buildCommentReplyEmail({ recipientName: parent.authorName, replyAuthorName: reply.authorName, replyContent: reply.content, postTitle: parent.postTitle, postSlug: parent.postSlug, parentCommentId: parent.id, siteOrigin }) });
    }
    return c.json(reply, 201);
  } catch (err) {
    const failure = toCommentReplyErrorResponse(err);
    return c.json({ error: failure.error }, failure.status);
  }
});

// 删除评论
app.delete("/api/admin/comments/:id", async (c) => {
  const id = parseInt(c.req.param("id"));
  if (isNaN(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const ok = await db.deleteComment(id);
  if (!ok) return c.json({ error: "评论不存在" }, 404);
  return c.json({ success: true });
});

// 获取所有留言（管理后台）
app.get("/api/admin/guestbook", async (c) => {
  const db = c.get("db");
  const beforeId = Number.parseInt(c.req.query("before") || "", 10);
  const pageSize = 50;
  const messages = await db.getAllGuestbookMessages(
    pageSize + 1,
    Number.isInteger(beforeId) && beforeId > 0 ? beforeId : undefined,
  );
  const items = messages.slice(0, pageSize);
  return c.json({
    items,
    nextCursor: messages.length > pageSize ? items.at(-1)?.id ?? null : null,
  });
});

// 审核留言
app.post("/api/admin/guestbook/:id/approve", async (c) => {
  const id = parseInt(c.req.param("id"), 10);
  if (isNaN(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const ok = await db.approveGuestbookMessage(id);
  if (!ok) return c.json({ error: "留言不存在" }, 404);
  return c.json({ success: true });
});

// 删除留言
app.delete("/api/admin/guestbook/:id", async (c) => {
  const id = parseInt(c.req.param("id"), 10);
  if (isNaN(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const ok = await db.deleteGuestbookMessage(id);
  if (!ok) return c.json({ error: "留言不存在" }, 404);
  return c.json({ success: true });
});

// 碎碎念管理（复用管理员鉴权 + MCP_API_TOKEN 快捷发文）
app.get("/api/admin/notes", async (c) => {
  const beforeId = Number.parseInt(c.req.query("before") || "", 10);
  const rawLimit = Number.parseInt(c.req.query("limit") || "50", 10);
  const pageSize = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
  const rows = await c.get("db").getAllNotes(
    pageSize + 1,
    Number.isInteger(beforeId) && beforeId > 0 ? beforeId : undefined,
  );
  const hasMore = rows.length > pageSize;
  const items = rows.slice(0, pageSize);
  return c.json({
    items,
    hasMore,
    nextBeforeId: hasMore ? items.at(-1)?.id ?? null : null,
  });
});

app.post("/api/admin/notes", async (c) => {
  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const validated = parseCreateNoteInput(parsed.body);
  if (!validated.ok) return c.json({ error: validated.error }, 400);
  const created = await c.get("db").createNote(validated.data);
  return c.json(created, 201);
});

app.put("/api/admin/notes/:id", async (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const validated = parseUpdateNoteInput(parsed.body);
  if (!validated.ok) return c.json({ error: validated.error }, 400);
  const updated = await c.get("db").updateNote(id, validated.data);
  if (!updated) return c.json({ error: "碎碎念不存在" }, 404);
  return c.json(updated);
});

app.delete("/api/admin/notes/:id", async (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const ok = await c.get("db").deleteNote(id);
  if (!ok) return c.json({ error: "碎碎念不存在" }, 404);
  return c.json({ success: true });
});

// 石碑风化报告（P3.1）：死链、旧文与双链巡检（仅管理员）
app.get("/api/admin/audit", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const rawRunId = c.req.query("runId");
  let runId: number | undefined;
  if (rawRunId !== undefined && rawRunId.trim() !== "") {
    const parsedId = Number.parseInt(rawRunId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      return c.json({ error: "无效 runId" }, 400);
    }
    runId = parsedId;
  }

  const [runs, current, rawIgnoreDomains, allSettings] = await Promise.all([
    db.listAuditRuns(10),
    db.getAuditRunWithIssues(runId),
    db.getSetting(AUDIT_IGNORE_DOMAINS_KEY),
    db.getSettings(),
  ]);
  const resendFrom = allSettings.resend_from?.trim() || c.env.RESEND_FROM?.trim() || "";
  const rawHooks = allSettings.webhook_urls?.trim() || c.env.WEBHOOK_URLS || "";
  return c.json({
    runs,
    current,
    ignoreDomains: parseIgnoredAuditDomains(rawIgnoreDomains),
    digestConfig: {
      enabled: allSettings[AUDIT_DIGEST_ENABLED_KEY] === "true",
      email: allSettings[AUDIT_DIGEST_EMAIL_KEY] || "",
      resendConfigured: Boolean(c.env.RESEND_API_KEY?.trim() && resendFrom),
      webhookConfigured: rawHooks.split(/[\n,]/).some((item) => isSafeOutboundHttpsUrl(item.trim())),
    },
  });
});

app.put("/api/admin/audit/digest", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ enabled?: unknown; email?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const patch: Record<string, string> = {};
  if (typeof parsed.body.enabled === "boolean") {
    patch[AUDIT_DIGEST_ENABLED_KEY] = parsed.body.enabled ? "true" : "false";
  }
  if (parsed.body.email !== undefined) {
    const rawEmail = typeof parsed.body.email === "string" ? parsed.body.email.trim() : "";
    if (!rawEmail) {
      patch[AUDIT_DIGEST_EMAIL_KEY] = "";
    } else {
      const normalized = normalizeSubscriberEmail(rawEmail);
      if (!normalized) return c.json({ error: "请输入有效的周报接收邮箱" }, 400);
      patch[AUDIT_DIGEST_EMAIL_KEY] = normalized;
    }
  }
  if (Object.keys(patch).length === 0) {
    return c.json({ error: "没有可更新的配置项" }, 400);
  }
  const db = c.get("db");
  await db.saveSettings(patch);
  const allSettings = await db.getSettings();
  const resendFrom = allSettings.resend_from?.trim() || c.env.RESEND_FROM?.trim() || "";
  const rawHooks = allSettings.webhook_urls?.trim() || c.env.WEBHOOK_URLS || "";
  return c.json({
    digestConfig: {
      enabled: allSettings[AUDIT_DIGEST_ENABLED_KEY] === "true",
      email: allSettings[AUDIT_DIGEST_EMAIL_KEY] || "",
      resendConfigured: Boolean(c.env.RESEND_API_KEY?.trim() && resendFrom),
      webhookConfigured: rawHooks.split(/[\n,]/).some((item) => isSafeOutboundHttpsUrl(item.trim())),
    },
  });
});

app.post("/api/admin/audit/digest/test", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const [latest, settings] = await Promise.all([
    db.getAuditRunWithIssues(),
    db.getSettings(),
  ]);
  if (!latest) return c.json({ error: "还没有巡检记录，请先执行一次巡检" }, 400);
  const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
  const delivery = await sendAuditWeeklyDigest(latest, {
    settings,
    env: c.env,
    siteOrigin,
    force: true,
  });
  return c.json(delivery);
});

app.post("/api/admin/graph/rebuild", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const allPosts = await db.getAllPosts();
  let totalEdges = 0;
  for (const post of allPosts) {
    const targets = extractWikilinks(post.content || "").map((ref) => ref.slug);
    await db.syncPostLinks(post.id, targets);
    totalEdges += targets.length;
  }
  return c.json({ indexedPosts: allPosts.length, totalEdges });
});

app.post("/api/admin/audit/run", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  let staleDays: number | undefined;
  const contentType = c.req.header("Content-Type") || "";
  if (contentType.includes("application/json")) {
    const parsed = await readJson<{ staleDays?: unknown }>(c);
    if (parsed.ok && parsed.body.staleDays !== undefined) {
      const candidate = Number(parsed.body.staleDays);
      if (Number.isFinite(candidate) && candidate >= 1 && candidate <= 3650) {
        staleDays = Math.floor(candidate);
      }
    }
  }

  const result = await runContentAudit(db, { trigger: "manual", staleDays });
  const [runs, rawIgnoreDomains] = await Promise.all([
    db.listAuditRuns(10),
    db.getSetting(AUDIT_IGNORE_DOMAINS_KEY),
  ]);
  return c.json({
    run: result.run,
    issues: result.issues,
    runs,
    ignoreDomains: parseIgnoredAuditDomains(rawIgnoreDomains),
  });
});

app.post("/api/admin/audit/issues/:id/ignore", async (c) => {
  setPrivateNoStore(c);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const parsed = await readJson<{ ignored?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const ignored = parsed.body.ignored === undefined ? true : Boolean(parsed.body.ignored);
  const updated = await c.get("db").setAuditIssueIgnored(id, ignored);
  if (!updated) return c.json({ error: "巡检问题不存在" }, 404);
  return c.json({ issue: updated });
});

app.put("/api/admin/audit/ignore-domains", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ domains?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const raw = Array.isArray(parsed.body.domains)
    ? parsed.body.domains.filter((item): item is string => typeof item === "string").join("\n")
    : typeof parsed.body.domains === "string"
      ? parsed.body.domains
      : "";
  const normalized = parseIgnoredAuditDomains(raw);
  await c.get("db").saveSettings({ [AUDIT_IGNORE_DOMAINS_KEY]: normalized.join("\n") });
  return c.json({ ignoreDomains: normalized });
});

/* ── 邮件订阅公开与管理 API（P2.4 · 双确认 Resend Newsletter）── */

app.post("/api/newsletter/subscribe", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const settings = await getRequestSettings(c);
  if (settings[NEWSLETTER_ENABLED_KEY] !== "true") {
    return c.json({ error: "站点暂未开启邮件订阅" }, 403);
  }

  const parsed = await readJson<{ email?: unknown; turnstile_token?: unknown; website?: unknown }>(c);
  if (!parsed.ok) return parsed.response;

  // 蜜罐命中静默返回，防止探测
  if (typeof parsed.body.website === "string" && parsed.body.website.trim().length > 0) {
    return c.json({ success: true, message: NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE });
  }

  const ip = getClientIp(c);
  const rateLimits = await getRateLimitSettings(db);
  if (isRateLimited(newsletterAttempts, ip, Date.now(), rateLimits.newsletter)) {
    return c.json({ error: "请求过于频繁，请稍后再试" }, 429);
  }

  if (settings[NEWSLETTER_TURNSTILE_KEY] === "true" && settings.turnstile_sitekey?.trim()) {
    if (!c.env.TURNSTILE_SECRET) {
      return c.json({ error: "已开启订阅人机验证，但服务端未配置 TURNSTILE_SECRET" }, 503);
    }
    const token = typeof parsed.body.turnstile_token === "string" ? parsed.body.turnstile_token.trim() : "";
    if (!token) {
      return c.json({ error: "请先完成人机验证", code: "turnstile_required" }, 400);
    }
    const verified = await verifyTurnstileToken(token, c.env.TURNSTILE_SECRET, ip);
    if (!verified) {
      return c.json({ error: "人机验证未通过，请重试", code: "turnstile_invalid" }, 403);
    }
  }

  const email = normalizeSubscriberEmail(parsed.body.email);
  if (!email) {
    return c.json({ error: "请输入有效的邮箱地址" }, 400);
  }

  // 防枚举：已确认订阅的邮箱返回完全相同的提示，不改状态也不重发邮件
  const existing = await db.getSubscriberByEmail(email);
  if (existing?.status === "active") {
    return c.json({ success: true, message: NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE });
  }

  const rawToken = generateNewsletterToken();
  const tokenHash = await hashNewsletterToken(rawToken);
  await db.upsertPendingSubscriber(email, tokenHash);

  const apiKey = c.env.RESEND_API_KEY?.trim() || "";
  const resendFrom = settings.resend_from?.trim() || c.env.RESEND_FROM?.trim() || "";
  if (apiKey && resendFrom) {
    const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
    const confirmUrl = `${siteOrigin}/newsletter?action=confirm&token=${encodeURIComponent(rawToken)}`;
    const confirmMail = buildConfirmSubscriptionEmail({
      siteTitle: settings.site_title || "Monolith",
      confirmUrl,
    });
    const sendPromise = sendResendSingleEmail({
      apiKey,
      from: resendFrom,
      to: email,
      subject: confirmMail.subject,
      html: confirmMail.html,
    }).catch((err) => {
      console.error("Newsletter confirm email failed", err);
    });
    let waitUntil: ((p: Promise<unknown>) => void) | undefined;
    try {
      waitUntil = c.executionCtx?.waitUntil?.bind(c.executionCtx);
    } catch {
      /* app.request() 测试环境可能无 ExecutionContext */
    }
    if (waitUntil) waitUntil(sendPromise);
    else await sendPromise;
  }

  return c.json({ success: true, message: NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE });
});

app.post("/api/newsletter/confirm", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ token?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const rawToken = typeof parsed.body.token === "string" ? parsed.body.token.trim() : "";
  if (!rawToken || rawToken.length > 256) {
    return c.json({ error: "确认链接无效或已失效" }, 400);
  }

  const db = c.get("db");
  const tokenHash = await hashNewsletterToken(rawToken);
  const subscriber = await db.getSubscriberByTokenHash(tokenHash);
  if (!subscriber || subscriber.status !== "pending") {
    return c.json({ error: "确认链接无效或已失效" }, 400);
  }

  await db.confirmSubscriber(subscriber.id, new Date().toISOString());
  return c.json({ success: true, status: "active" });
});

app.post("/api/newsletter/unsubscribe", async (c) => {
  setPrivateNoStore(c);
  let token = (c.req.query("token") || "").trim();
  if (!token) {
    const contentType = c.req.header("Content-Type") || "";
    if (contentType.includes("application/json")) {
      const parsed = await readJson<{ token?: unknown }>(c);
      if (parsed.ok && typeof parsed.body.token === "string") {
        token = parsed.body.token.trim();
      }
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const formText = await c.req.text().catch(() => "");
      token = (new URLSearchParams(formText).get("token") || "").trim();
    }
  }
  if (!token || token.length > 256) {
    return c.json({ error: "退订链接无效" }, 400);
  }

  const secret = getNewsletterSecret(c.env);
  if (!secret) {
    return c.json({ error: "服务端未配置签名密钥" }, 503);
  }

  const subscriberId = parseUnsubscribeTokenId(token);
  if (!subscriberId) {
    return c.json({ error: "退订链接无效" }, 400);
  }

  const db = c.get("db");
  const subscriber = await db.getSubscriberById(subscriberId);
  if (!subscriber) {
    return c.json({ error: "退订链接无效" }, 400);
  }

  const valid = await verifyUnsubscribeToken(secret, token, subscriber);
  if (!valid) {
    return c.json({ error: "退订链接无效" }, 400);
  }

  await db.unsubscribeSubscriber(subscriber.id, new Date().toISOString());
  return c.json({ success: true, status: "unsubscribed" });
});

app.get("/api/admin/newsletter", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const rawStatus = (c.req.query("status") || "all").trim();
  const statusFilter = rawStatus === "active" || rawStatus === "pending" || rawStatus === "unsubscribed"
    ? rawStatus
    : undefined;
  const query = (c.req.query("q") || "").trim().toLowerCase();

  const [allSubscribers, filteredSubscribers, dispatches, allPosts, locks, settings] = await Promise.all([
    db.listSubscribers({ limit: 500 }),
    db.listSubscribers({ status: statusFilter, query: query || undefined, limit: 200 }),
    db.listNewsletterDispatches(50),
    db.getAllPosts(),
    db.listContentLocks(),
    db.getSettings(),
  ]);

  let active = 0;
  let pending = 0;
  let unsubscribed = 0;
  for (const sub of allSubscribers) {
    if (sub.status === "active") active += 1;
    else if (sub.status === "pending") pending += 1;
    else unsubscribed += 1;
  }

  const lockedPosts = new Set<string>();
  const lockedTags = new Set<string>();
  const lockedCategories = new Set<string>();
  const lockedSeries = new Set<string>();
  for (const lock of locks) {
    if (lock.kind === "post") lockedPosts.add(lock.name);
    else if (lock.kind === "tag") lockedTags.add(lock.name);
    else if (lock.kind === "category") lockedCategories.add(lock.name);
    else if (lock.kind === "series") lockedSeries.add(lock.name);
  }

  const dispatchByPostId = new Map(dispatches.map((item) => [item.postId, item]));
  const now = Date.now();
  const eligiblePosts = allPosts
    .filter((post) => {
      if (!post.published || !post.listed) return false;
      if (post.publishAt) {
        const publishMs = Date.parse(post.publishAt);
        if (Number.isFinite(publishMs) && publishMs > now) return false;
      }
      if (lockedPosts.has(post.slug)) return false;
      if (post.category && lockedCategories.has(post.category)) return false;
      if (post.seriesSlug && lockedSeries.has(post.seriesSlug)) return false;
      if (post.tags.some((tag) => lockedTags.has(tag))) return false;
      return true;
    })
    .map((post) => {
      const dispatched = dispatchByPostId.get(post.id);
      return {
        id: post.id,
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt || "",
        createdAt: post.createdAt,
        dispatchedAt: dispatched?.sentAt ?? null,
        sentCount: dispatched?.sentCount ?? 0,
      };
    });

  const resendFrom = settings.resend_from?.trim() || c.env.RESEND_FROM?.trim() || "";
  return c.json({
    stats: {
      active,
      pending,
      unsubscribed,
      total: allSubscribers.length,
      dispatchCount: dispatches.length,
    },
    subscribers: filteredSubscribers.map((sub) => ({
      id: sub.id,
      email: sub.email,
      status: sub.status,
      confirmedAt: sub.confirmedAt,
      unsubscribedAt: sub.unsubscribedAt,
      createdAt: sub.createdAt,
    })),
    dispatches,
    eligiblePosts,
    config: {
      newsletterEnabled: settings[NEWSLETTER_ENABLED_KEY] === "true",
      turnstileEnabled: settings[NEWSLETTER_TURNSTILE_KEY] === "true",
      turnstileSitekeyConfigured: Boolean(settings.turnstile_sitekey?.trim()),
      resendConfigured: Boolean(c.env.RESEND_API_KEY?.trim() && resendFrom),
      resendFrom,
    },
  });
});

app.put("/api/admin/newsletter/settings", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ newsletter_enabled?: unknown; newsletter_turnstile_enabled?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const patch: Record<string, string> = {};
  if (typeof parsed.body.newsletter_enabled === "boolean") {
    patch[NEWSLETTER_ENABLED_KEY] = parsed.body.newsletter_enabled ? "true" : "false";
  }
  if (typeof parsed.body.newsletter_turnstile_enabled === "boolean") {
    patch[NEWSLETTER_TURNSTILE_KEY] = parsed.body.newsletter_turnstile_enabled ? "true" : "false";
  }
  if (Object.keys(patch).length === 0) {
    return c.json({ error: "没有可更新的配置项" }, 400);
  }
  await c.get("db").saveSettings(patch);
  return c.json({ success: true, ...patch });
});

app.delete("/api/admin/subscribers/:id", async (c) => {
  setPrivateNoStore(c);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const ok = await c.get("db").deleteSubscriber(id);
  if (!ok) return c.json({ error: "订阅记录不存在" }, 404);
  return c.json({ success: true });
});

app.post("/api/admin/newsletter/send", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ slug?: unknown; force?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const slug = typeof parsed.body.slug === "string" ? parsed.body.slug.trim() : "";
  const force = parsed.body.force === true;
  const db = c.get("db");
  const settings = await getRequestSettings(c);
  const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
  const result = await dispatchPostNewsletter(db, c.env, settings, slug, {
    force,
    siteOrigin,
  });
  if (!result.ok) {
    return c.json(
      { error: result.error, ...(result.dispatch ? { dispatch: result.dispatch } : {}) },
      result.status,
    );
  }
  return c.json(result);
});

/* ── IndieWeb Webmention 公开与管理 API（P2.5）── */

function scheduleBestEffort(c: AppContext, task: Promise<unknown>): void {
  const safeTask = task.catch((err) => {
    console.error("Background task failed:", err);
  });
  let waitUntil: ((p: Promise<unknown>) => void) | undefined;
  try {
    waitUntil = c.executionCtx?.waitUntil?.bind(c.executionCtx);
  } catch {
    /* app.request() 测试环境可能无 ExecutionContext */
  }
  if (waitUntil) waitUntil(safeTask);
}

app.post("/api/webmentions", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const settings = await getRequestSettings(c);
  if (settings[WEBMENTION_ENABLED_KEY] !== "true") {
    return c.json({ error: "站点暂未开启 Webmention 接收" }, 403);
  }

  const ip = getClientIp(c);
  const rateLimits = await getRateLimitSettings(db);
  if (isRateLimited(webmentionAttempts, ip, Date.now(), rateLimits.webmention)) {
    return c.json({ error: "请求过于频繁，请稍后再试" }, 429);
  }

  let source = "";
  let target = "";
  const contentType = c.req.header("Content-Type") || "";
  if (contentType.includes("application/json")) {
    const parsed = await readJson<{ source?: unknown; target?: unknown }>(c);
    if (!parsed.ok) return parsed.response;
    source = typeof parsed.body.source === "string" ? parsed.body.source : "";
    target = typeof parsed.body.target === "string" ? parsed.body.target : "";
  } else {
    const rawBody = await c.req.text().catch(() => "");
    if (rawBody.length > 4096) return c.json({ error: "请求体过大" }, 400);
    const params = new URLSearchParams(rawBody);
    source = params.get("source") || "";
    target = params.get("target") || "";
  }

  const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
  const result = await receiveWebmention(db, { source, target, siteOrigin });
  if (!result.ok) {
    return c.json({ error: result.error }, result.status);
  }
  return c.json(
    {
      accepted: true,
      id: result.webmention.id,
      status: result.webmention.status,
    },
    202,
  );
});

app.get("/api/posts/:slug/webmentions", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const access = await resolvePostAccess(c, slug);
  if (access.status === "not_found") return c.json({ error: "文章未找到" }, 404);
  if (access.status === "locked") return lockedPostResponse(c, access.access, access.locks);
  if (access.unlockRequired) setPrivateNoStore(c);

  const settings = await getRequestSettings(c);
  if (settings[WEBMENTION_ENABLED_KEY] !== "true") {
    return c.json([]);
  }

  const items = await db.getApprovedWebmentions(slug);
  return c.json(
    items.map((item) => ({
      id: item.id,
      sourceUrl: item.sourceUrl,
      sourceTitle: item.sourceTitle,
      authorName: item.authorName,
      excerpt: item.excerpt,
      createdAt: item.createdAt,
    })),
  );
});

app.get("/api/admin/webmentions", async (c) => {
  setPrivateNoStore(c);
  const db = c.get("db");
  const rawStatus = (c.req.query("status") || "all").trim();
  const statusFilter = rawStatus === "pending" || rawStatus === "approved" || rawStatus === "rejected"
    ? rawStatus
    : undefined;

  const [allItems, filteredItems, outbox, allPosts, locks, settings] = await Promise.all([
    db.listWebmentions({ limit: 300 }),
    db.listWebmentions({ status: statusFilter, limit: 150 }),
    db.listWebmentionOutbox(50),
    db.getAllPosts(),
    db.listContentLocks(),
    db.getSettings(),
  ]);

  let pending = 0;
  let approved = 0;
  let rejected = 0;
  for (const item of allItems) {
    if (item.status === "approved") approved += 1;
    else if (item.status === "rejected") rejected += 1;
    else pending += 1;
  }

  const lockedPosts = new Set<string>();
  const lockedTags = new Set<string>();
  const lockedCategories = new Set<string>();
  const lockedSeries = new Set<string>();
  for (const lock of locks) {
    if (lock.kind === "post") lockedPosts.add(lock.name);
    else if (lock.kind === "tag") lockedTags.add(lock.name);
    else if (lock.kind === "category") lockedCategories.add(lock.name);
    else if (lock.kind === "series") lockedSeries.add(lock.name);
  }

  const now = Date.now();
  const eligiblePosts = allPosts
    .filter((post) => {
      if (!post.published || !post.listed) return false;
      if (post.publishAt) {
        const publishMs = Date.parse(post.publishAt);
        if (Number.isFinite(publishMs) && publishMs > now) return false;
      }
      if (lockedPosts.has(post.slug)) return false;
      if (post.category && lockedCategories.has(post.category)) return false;
      if (post.seriesSlug && lockedSeries.has(post.seriesSlug)) return false;
      if (post.tags.some((tag) => lockedTags.has(tag))) return false;
      return true;
    })
    .map((post) => ({
      slug: post.slug,
      title: post.title,
      createdAt: post.createdAt,
    }));

  return c.json({
    stats: {
      pending,
      approved,
      rejected,
      total: allItems.length,
      outboxSent: outbox.filter((row) => row.status === "sent").length,
    },
    items: filteredItems,
    outbox,
    eligiblePosts,
    config: {
      webmentionEnabled: settings[WEBMENTION_ENABLED_KEY] === "true",
      outboundEnabled: settings[WEBMENTION_OUTBOUND_ENABLED_KEY] === "true",
    },
  });
});

app.put("/api/admin/webmentions/settings", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ webmention_enabled?: unknown; webmention_outbound_enabled?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const patch: Record<string, string> = {};
  if (typeof parsed.body.webmention_enabled === "boolean") {
    patch[WEBMENTION_ENABLED_KEY] = parsed.body.webmention_enabled ? "true" : "false";
  }
  if (typeof parsed.body.webmention_outbound_enabled === "boolean") {
    patch[WEBMENTION_OUTBOUND_ENABLED_KEY] = parsed.body.webmention_outbound_enabled ? "true" : "false";
  }
  if (Object.keys(patch).length === 0) {
    return c.json({ error: "没有可更新的配置项" }, 400);
  }
  await c.get("db").saveSettings(patch);
  return c.json({ success: true, ...patch });
});

app.post("/api/admin/webmentions/:id/approve", async (c) => {
  setPrivateNoStore(c);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const updated = await c.get("db").updateWebmentionStatus(id, "approved");
  if (!updated) return c.json({ error: "Webmention 记录不存在" }, 404);
  return c.json({ item: updated });
});

app.post("/api/admin/webmentions/:id/reject", async (c) => {
  setPrivateNoStore(c);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const updated = await c.get("db").updateWebmentionStatus(id, "rejected");
  if (!updated) return c.json({ error: "Webmention 记录不存在" }, 404);
  return c.json({ item: updated });
});

app.delete("/api/admin/webmentions/:id", async (c) => {
  setPrivateNoStore(c);
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "无效 ID" }, 400);
  const ok = await c.get("db").deleteWebmention(id);
  if (!ok) return c.json({ error: "Webmention 记录不存在" }, 404);
  return c.json({ success: true });
});

app.post("/api/admin/webmentions/send", async (c) => {
  setPrivateNoStore(c);
  const parsed = await readJson<{ slug?: unknown }>(c);
  if (!parsed.ok) return parsed.response;
  const slug = typeof parsed.body.slug === "string" ? parsed.body.slug.trim() : "";
  const db = c.get("db");
  const settings = await getRequestSettings(c);
  const siteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
  const result = await sendWebmentionsForPost(db, slug, { siteOrigin });
  if (!result.ok) {
    return c.json({ error: result.error }, result.status);
  }
  return c.json(result);
});

// 从 markdown 中提取首张图片 URL，作为封面缺省兜底
function extractFirstImage(markdown: string): string {
  if (!markdown) return "";
  // PDF 嵌入语法走内嵌文档预览而非图片，不能充当封面图。
  // 只按路径扩展名判定：?file=x.pdf 之类的查询串与客户端渲染语义对齐，
  // 尾部斜杠（/file.pdf/）与客户端取末段扩展名的行为保持一致。
  const isPdfEmbed = (url: string) => /\.pdf$/i.test(url.split(/[?#]/)[0].replace(/\/+$/, ""));
  // 优先匹配 ![](url)；只允许非空白与非右括号字符，避免回溯灾难
  for (const md of markdown.matchAll(/!\[[^\]]*\]\(([^\s)]+)/g)) {
    if (md[1] && !isPdfEmbed(md[1])) return md[1];
  }
  // 兜底匹配 <img src="url">：跳过 PDF，取首个真正的图片
  for (const img of markdown.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
    if (img[1] && !isPdfEmbed(img[1])) return img[1];
  }
  return "";
}

// 创建文章
app.post("/api/admin/posts", async (c) => {
  const parsed = await readJson<any>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const db = c.get("db");
  if (!body.coverImage) {
    body.coverImage = extractFirstImage(body.content || "");
  }

  // 访问密码：只接受明文 password，由服务端哈希；禁止客户端直接提交 passwordHash。
  const passwordTouched = Object.prototype.hasOwnProperty.call(body, "password");
  delete body.passwordHash;
  if (Object.prototype.hasOwnProperty.call(body, "password")) {
    const raw = body.password;
    if (raw === null || raw === "") {
      body.passwordHash = null;
    } else if (typeof raw === "string") {
      const normalized = normalizePassword(raw);
      if (!normalized) {
        return c.json({ error: "密码不能为空且不能超过 256 个字符", code: "invalid_password" }, 400);
      }
      body.passwordHash = await hashPassword(normalized, resolvePbkdf2Iterations(c.env));
    } else {
      return c.json({ error: "密码格式无效", code: "invalid_password" }, 400);
    }
    delete body.password;
  }

  const newPost = await db.createPost(body);
  await db.syncPostLinks(newPost.id, extractWikilinks(newPost.content || "").map((ref) => ref.slug)).catch(() => {});
  const newAccess = await db.getPostAccess(newPost.slug);
  const isLocked = (newAccess?.locks.length ?? 0) > 0;
  if (passwordTouched || isLocked) await purgeZoneCacheBestEffort(c);
  await triggerWebhook(
    c,
    "post_created",
    isLocked ? { slug: newPost.slug, locked: true } : newPost,
  );
  if (isPostPubliclyVisible(newPost) && !isLocked) {
    await notifyIndexNow(c, [`posts/${newPost.slug}`]);
    const wmSettings = await getRequestSettings(c);
    if (wmSettings[WEBMENTION_OUTBOUND_ENABLED_KEY] === "true") {
      const siteOrigin = pickSiteOrigin(wmSettings, c.env, c.req.url);
      scheduleBestEffort(c, sendWebmentionsForPost(db, newPost.slug, { siteOrigin }));
    }
  }
  return c.json(newPost, 201);
});

// 更新文章（同时创建版本快照如果是自动保存外的核心提交，不过我们可以简化，在每次保存时如果内容变更较大则创建版本，或者直接在保存时暴露保存新版本的选项。这里我们在更新接口本身提供一个 saveVersion 参数，或者每次 updatePost 之后根据是否新建版本保存）
app.put("/api/admin/posts/:slug", async (c) => {
  const slug = c.req.param("slug");
  const parsed = await readJson<any>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const db = c.get("db");
  // 若用户清空了封面但正文有图，自动回填首图
  if (body.content !== undefined && (body.coverImage === undefined || body.coverImage === "")) {
    body.coverImage = extractFirstImage(body.content);
  }

  delete body.passwordHash;
  const passwordTouched = Object.prototype.hasOwnProperty.call(body, "password");
  if (Object.prototype.hasOwnProperty.call(body, "password")) {
    const raw = body.password;
    if (raw === null || raw === "") {
      body.passwordHash = null;
    } else if (typeof raw === "string") {
      const normalized = normalizePassword(raw);
      if (!normalized) {
        return c.json({ error: "密码不能为空且不能超过 256 个字符", code: "invalid_password" }, 400);
      }
      body.passwordHash = await hashPassword(normalized, resolvePbkdf2Iterations(c.env));
    } else {
      return c.json({ error: "密码格式无效", code: "invalid_password" }, 400);
    }
    delete body.password;
  }

  const updated = await db.updatePost(slug, body);
  if (!updated) return c.json({ error: "文章未找到" }, 404);
  await db.syncPostLinks(updated.id, extractWikilinks(updated.content || "").map((ref) => ref.slug)).catch(() => {});
  if (passwordTouched) await purgeZoneCacheBestEffort(c);
  
  if (body.saveVersion) {
    await db.createPostVersion(slug);
  }
  const updatedAccess = await db.getPostAccess(updated.slug);
  const isLocked = (updatedAccess?.locks.length ?? 0) > 0;
  await triggerWebhook(
    c,
    "post_updated",
    isLocked ? { slug: updated.slug, locked: true } : updated,
  );
  if (isPostPubliclyVisible(updated) && !isLocked) {
    await notifyIndexNow(c, [`posts/${updated.slug}`]);
    const wmSettings = await getRequestSettings(c);
    if (wmSettings[WEBMENTION_OUTBOUND_ENABLED_KEY] === "true") {
      const siteOrigin = pickSiteOrigin(wmSettings, c.env, c.req.url);
      scheduleBestEffort(c, sendWebmentionsForPost(db, updated.slug, { siteOrigin }));
    }
  }
  return c.json(updated);
});

// 获取文章历史版本
app.get("/api/admin/posts/:slug/versions", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const versions = await db.getPostVersions(slug);
  return c.json(versions);
});

// 恢复文章至指定版本
app.post("/api/admin/posts/:slug/versions/:id/restore", async (c) => {
  const slug = c.req.param("slug");
  const idStr = c.req.param("id");
  const db = c.get("db");
  const versionId = parseInt(idStr);
  if (isNaN(versionId)) return c.json({ error: "无效的快照 ID" }, 400);

  // 恢复前先将当前状态建立一个快照，以防后续后悔（保留 Undo 能力）
  await db.createPostVersion(slug);

  const post = await db.restorePostVersion(slug, versionId);
  if (!post) return c.json({ error: "恢复失败，版本或文章不存在" }, 400);
  await db.syncPostLinks(post.id, extractWikilinks(post.content || "").map((ref) => ref.slug)).catch(() => {});
  
  return c.json({ success: true, post });
});

// 批量操作文章：发布 / 撤回发布 / 删除
app.post("/api/admin/posts/batch", async (c) => {
  const parsed = await readJson<{ slugs: string[]; action: "publish" | "unpublish" | "delete" }>(c);
  if (!parsed.ok) return parsed.response;
  const { slugs, action } = parsed.body;
  if (!["publish", "unpublish", "delete"].includes(action)) {
    return c.json({ error: "非法的批处理操作" }, 400);
  }
  if (!slugs || !Array.isArray(slugs) || slugs.length === 0) {
    return c.json({ error: "参数不正确" }, 400);
  }
  const db = c.get("db");
  const count = await db.batchOperatePosts(slugs, action);
  await triggerWebhook(c, "post_batch_operated", { action, slugs, count });
  if (action === "publish") {
    // 只向 IndexNow 提交公开且未加锁的文章 URL，避免把受保护内容的存在性推给搜索引擎。
    const publicUrls: string[] = [];
    for (const slug of slugs) {
      const access = await db.getPostAccess(slug);
      if (access && access.locks.length === 0 && isPostPubliclyVisible(access.post)) {
        publicUrls.push(`posts/${slug}`);
      }
    }
    await notifyIndexNow(c, publicUrls);
  }
  return c.json({ success: true, count, message: `成功处理 ${count} 篇文章` });
});

// 删除文章
app.delete("/api/admin/posts/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const deleted = await db.deletePost(slug);
  if (!deleted) return c.json({ error: "文章未找到" }, 404);
  await triggerWebhook(c, "post_deleted", { slug });
  return c.json({ success: true });
});

// ── 外链图片转本地 ─────────────────────────────

/** 从 Markdown 内容中提取所有外链图片 URL */
function extractExternalImageUrls(content: string): string[] {
  const urls = new Set<string>();
  const mdRegex = /!\[[^\]]*\]\(([^\s"')]+)/g;
  let match;
  while ((match = mdRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url && !url.startsWith("/") && !url.startsWith("data:")) {
      try { new URL(url); urls.add(url); } catch { /* non-URL skip */ }
    }
  }
  const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
  while ((match = imgRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url && !url.startsWith("/") && !url.startsWith("data:")) {
      try { new URL(url); urls.add(url); } catch { /* skip */ }
    }
  }
  return Array.from(urls);
}

/** SSRF 防护：仅允许 https:// 开头的外部图片地址（复用统一出站 URL 校验） */
function isSafeImageUrl(url: string): boolean {
  return isSafeOutboundHttpsUrl(url);
}

async function fetchImageWithLimit(url: string, redirectCount = 0): Promise<{ body: ArrayBuffer; contentType: string }> {
  if (redirectCount > 3) throw new Error("图片重定向次数过多");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Monolith-Bot/1.0" },
      signal: controller.signal,
      // 手动跟随重定向并逐跳校验，避免公开 URL 302 到内网 / 非 https 目标。
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("图片重定向缺少 Location");
      let next: string;
      try {
        next = new URL(location, url).toString();
      } catch {
        throw new Error("图片重定向地址无效");
      }
      if (!isSafeImageUrl(next)) throw new Error("图片重定向目标不允许");
      return fetchImageWithLimit(next, redirectCount + 1);
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) throw new Error("响应不是图片");
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 10 * 1024 * 1024) {
      throw new Error("图片超过 10MB 限制");
    }
    if (!response.body) throw new Error("图片响应没有内容");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 10 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("图片超过 10MB 限制");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: body.buffer, contentType };
  } finally {
    clearTimeout(timeout);
  }
}

// 单篇文章：外链图片转本地
app.post("/api/admin/posts/:slug/localize-images", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const storage = c.get("storage");

  const post = await db.getPostBySlug(slug);
  if (!post) return c.json({ error: "文章未找到" }, 404);

  const externalUrls = extractExternalImageUrls(post.content);
  if (externalUrls.length === 0) {
    return c.json({ replaced: 0, failed: 0, message: "未发现外链图片" });
  }

  // imgbed 提供者下，已在图床上的直链已是「本地」存储，跳过避免重复下载回传
  const imgbedStorage = storage instanceof ImgbedAdapter ? storage : null;

  let replaced = 0;
  let failed = 0;
  const errors: string[] = [];
  let content = post.content;

  for (const url of externalUrls) {
    if (imgbedStorage?.ownsUrl(url)) continue;
    if (!isSafeImageUrl(url)) {
      failed++;
      errors.push(`${url}: 仅允许 HTTPS 外部图片地址`);
      continue;
    }
    try {
      const { body: arrayBuf, contentType } = await fetchImageWithLimit(url);
      const ext = contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg"
        : contentType.includes("png") ? "png"
        : contentType.includes("gif") ? "gif"
        : contentType.includes("webp") ? "webp"
        : contentType.includes("svg") ? "svg"
        : "png";

      const key = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(arrayBuf));
          controller.close();
        },
      });
      const putResult = await storage.put(key, stream, { contentType });

      const localUrl = putResult.url || `/cdn/${key}`;
      // 全局替换该 URL（Markdown 和 HTML 中都替换）
      content = content.split(url).join(localUrl);
      replaced++;
    } catch (err) {
      failed++;
      errors.push(`${url}: ${err instanceof Error ? err.message : "未知错误"}`);
    }
  }

  // 只在有替换时更新文章
  if (replaced > 0) {
    await db.updatePost(slug, { content });
  }

  return c.json({ replaced, failed, total: externalUrls.length, errors });
});

// 批量：所有文章外链图片转本地
app.post("/api/admin/localize-all-images", async (c) => {
  const db = c.get("db");
  const storage = c.get("storage");
  const allPosts = await db.getAllPosts();

  let totalReplaced = 0;
  let totalFailed = 0;
  const results: { slug: string; title: string; replaced: number; failed: number }[] = [];

  // imgbed 提供者下，已在图床上的直链已是「本地」存储，跳过避免重复下载回传
  const imgbedStorage = storage instanceof ImgbedAdapter ? storage : null;

  for (const post of allPosts) {
    const externalUrls = extractExternalImageUrls(post.content);
    if (externalUrls.length === 0) continue;

    let replaced = 0;
    let failed = 0;
    let content = post.content;

    for (const url of externalUrls) {
      if (imgbedStorage?.ownsUrl(url)) continue;
      if (!isSafeImageUrl(url)) { failed++; continue; }
      try {
        const { body: arrayBuf, contentType } = await fetchImageWithLimit(url);
        const ext = contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg"
          : contentType.includes("png") ? "png"
          : contentType.includes("gif") ? "gif"
          : contentType.includes("webp") ? "webp"
          : contentType.includes("svg") ? "svg"
          : "png";

        const key = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(arrayBuf));
            controller.close();
          },
        });
        const putResult = await storage.put(key, stream, { contentType });
        content = content.split(url).join(putResult.url || `/cdn/${key}`);
        replaced++;
      } catch {
        failed++;
      }
    }

    if (replaced > 0) {
      await db.updatePost(post.slug, { content });
    }

    totalReplaced += replaced;
    totalFailed += failed;
    results.push({ slug: post.slug, title: post.title, replaced, failed });
  }

      return c.json({ totalReplaced, totalFailed, posts: results });
});

// ── 转存图床（imgbed）─────────────────────────
// 存量媒体（R2/S3 → 图床）与外链直传（外链 → 图床）两个入口；
// IMGBED_* 独立于 STORAGE_PROVIDER 配置，正文引用重写为图床直链，
// 原 R2/S3 对象保留作备份。

const TRANSFER_IMAGE_EXTS = /\.(jpe?g|png|gif|webp|svg|avif|bmp)$/i;
const TRANSFER_VIDEO_EXTS = /\.(mp4|webm|ogg|mov)$/i;

type TransferMediaKind = "image" | "video" | "other";

function transferMediaKind(url: string): TransferMediaKind {
  if (TRANSFER_VIDEO_EXTS.test(url)) return "video";
  if (TRANSFER_IMAGE_EXTS.test(url)) return "image";
  return "other";
}

/** 转存请求共通参数校验：默认只转图片，视频需显式勾选 */
async function readTransferRequest(
  c: AppContext
): Promise<{ ok: true; body: { scope: "post" | "all"; slug?: string; wantImage: boolean; wantVideo: boolean } } | { ok: false; response: Response }> {
  const parsed = await readJson<{
    scope?: "post" | "all";
    slug?: string;
    types?: { image?: boolean; video?: boolean };
  }>(c);
  if (!parsed.ok) return parsed;
  const { scope = "all", slug, types } = parsed.body;
  const wantImage = types?.image !== false;
  const wantVideo = types?.video === true;
  if (!wantImage && !wantVideo) {
    return { ok: false, response: c.json({ error: "请至少选择一种媒体类型" }, 400) };
  }
  if (scope !== "post" && scope !== "all") {
    return { ok: false, response: c.json({ error: "scope 只支持 post 或 all" }, 400) };
  }
  if (scope === "post" && !slug) {
    return { ok: false, response: c.json({ error: "缺少文章 slug" }, 400) };
  }
  return { ok: true, body: { scope, slug, wantImage, wantVideo } };
}

/** 从内容中提取 /cdn/uploads/* 引用键（Markdown 与 HTML 属性两种形态） */
function extractCdnUploadKeys(content: string): string[] {
  const keys = new Set<string>();
  const regex = /\/cdn\/(uploads\/[^\s"')\]]+)/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    keys.add(match[1]);
  }
  return Array.from(keys);
}

/** 把存储对象流读成完整 ArrayBuffer（图床上传需要） */
async function readObjectBuffer(body: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/** 外链媒体下载：图片 10MB，视频 50MB；视频按扩展名判定后放宽 content-type */
async function fetchTransferMedia(
  url: string,
  kind: "image" | "video",
  redirectCount = 0
): Promise<{ body: ArrayBuffer; contentType: string }> {
  const maxBytes = kind === "video" ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
  if (redirectCount > 3) throw new Error("重定向次数过多");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Monolith-Bot/1.0" },
      signal: controller.signal,
      // 手动跟随重定向并逐跳校验，避免公开 URL 302 到内网 / 非 https 目标。
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("重定向缺少 Location");
      let next: string;
      try {
        next = new URL(location, url).toString();
      } catch {
        throw new Error("重定向地址无效");
      }
      if (!isSafeImageUrl(next)) throw new Error("重定向目标不允许");
      return fetchTransferMedia(next, kind, redirectCount + 1);
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    const contentTypeOk = kind === "video"
      ? contentType.startsWith("video/") || contentType === "application/octet-stream"
      : contentType.startsWith("image/");
    if (!contentTypeOk) throw new Error(`响应 content-type 不是预期的媒体类型 (${contentType || "未知"})`);
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`);
    }
    if (!response.body) throw new Error("响应没有内容");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: body.buffer, contentType };
  } finally {
    clearTimeout(timeout);
  }
}

/** 构造转存目标图床客户端；未配置时返回 400 */
function resolveTransferImgbed(c: AppContext): { ok: true; imgbed: ImgbedAdapter } | { ok: false; response: Response } {
  try {
    return { ok: true, imgbed: createImgbedAdapter(c.env as unknown as Record<string, unknown>) };
  } catch (err) {
    return { ok: false, response: c.json({ error: err instanceof Error ? err.message : "图床未配置" }, 400) };
  }
}

// 本地存量媒体转存图床：读当前存储对象 → 上传图床 → 重写正文引用
app.post("/api/admin/imgbed/transfer-local", async (c) => {
  const request = await readTransferRequest(c);
  if (!request.ok) return request.response;
  const { scope, slug, wantImage, wantVideo } = request.body;

  const db = c.get("db");
  const storage = c.get("storage");

  const posts = scope === "post"
    ? [await db.getPostBySlug(slug!)]
    : await db.getAllPosts();

  let imgbed: ImgbedAdapter;
  const imgbedResolved = resolveTransferImgbed(c);
  if (!imgbedResolved.ok) return imgbedResolved.response;
  imgbed = imgbedResolved.imgbed;

  const urlCache = new Map<string, string>(); // key → 图床直链，跨文章去重复传
  const errors: string[] = [];
  let totalTransferred = 0;
  let totalFailed = 0;
  const results: { slug: string; title: string; transferred: number; failed: number }[] = [];

  for (const post of posts) {
    if (!post) continue;
    const keys = extractCdnUploadKeys(post.content).filter((key) => {
      const kind = transferMediaKind(key);
      if (kind === "image") return wantImage;
      if (kind === "video") return wantVideo;
      return false; // 未知扩展名不转存
    });
    if (keys.length === 0) continue;

    let content = post.content;
    let transferred = 0;
    let failed = 0;

    for (const key of keys) {
      const localUrl = `/cdn/${key}`;
      if (!content.includes(localUrl)) continue;
      let imgbedUrl = urlCache.get(key);
      if (!imgbedUrl) {
        try {
          const object = await storage.get(key);
          if (!object) throw new Error("对象不存在于当前存储");
          const bytes = await readObjectBuffer(object.body);
          const put = await imgbed.put(key, bytes, { contentType: object.contentType });
          imgbedUrl = put.url;
          if (!imgbedUrl) throw new Error("图床未返回直链");
          urlCache.set(key, imgbedUrl);
        } catch (err) {
          failed++;
          errors.push(`${key}: ${err instanceof Error ? err.message : "未知错误"}`);
          continue;
        }
      }
      content = content.split(localUrl).join(imgbedUrl);
      transferred++;
    }

    if (transferred > 0) await db.updatePost(post.slug, { content });
    totalTransferred += transferred;
    totalFailed += failed;
    if (transferred > 0 || failed > 0) {
      results.push({ slug: post.slug, title: post.title, transferred, failed });
    }
  }

  return c.json({ totalTransferred, totalFailed, posts: results, errors: errors.slice(0, 20) });
});

// 媒体库单（多）文件转存：只重写引用指定 key 的文章
app.post("/api/admin/imgbed/transfer-keys", async (c) => {
  const parsed = await readJson<{ keys?: string[]; types?: { image?: boolean; video?: boolean } }>(c);
  if (!parsed.ok) return parsed.response;
  const keys = (parsed.body.keys || []).filter((key) => typeof key === "string" && key.startsWith("uploads/"));
  if (keys.length === 0) return c.json({ error: "缺少有效的文件 keys" }, 400);

  const wantImage = parsed.body.types?.image !== false;
  const wantVideo = parsed.body.types?.video === true;

  const db = c.get("db");
  const storage = c.get("storage");

  let imgbed: ImgbedAdapter;
  const imgbedResolved = resolveTransferImgbed(c);
  if (!imgbedResolved.ok) return imgbedResolved.response;
  imgbed = imgbedResolved.imgbed;

  const targetKeys = new Set(keys);
  const errors: string[] = [];
  let totalTransferred = 0;
  let totalFailed = 0;
  const results: { slug: string; title: string; transferred: number; failed: number }[] = [];

  const allPosts = await db.getAllPosts();
  for (const post of allPosts) {
    const referenced = extractCdnUploadKeys(post.content).filter((key) => targetKeys.has(key));
    if (referenced.length === 0) continue;

    let content = post.content;
    let transferred = 0;
    let failed = 0;

    for (const key of referenced) {
      const kind = transferMediaKind(key);
      if (kind === "image" && !wantImage) continue;
      if (kind === "video" && !wantVideo) continue;

      const localUrl = `/cdn/${key}`;
      if (!content.includes(localUrl)) continue;
      try {
        const object = await storage.get(key);
        if (!object) throw new Error("对象不存在于当前存储");
        const bytes = await readObjectBuffer(object.body);
        const put = await imgbed.put(key, bytes, { contentType: object.contentType });
        if (!put.url) throw new Error("图床未返回直链");
        content = content.split(localUrl).join(put.url);
        transferred++;
      } catch (err) {
        failed++;
        errors.push(`${key}: ${err instanceof Error ? err.message : "未知错误"}`);
      }
    }

    if (transferred > 0) await db.updatePost(post.slug, { content });
    totalTransferred += transferred;
    totalFailed += failed;
    if (transferred > 0 || failed > 0) {
      results.push({ slug: post.slug, title: post.title, transferred, failed });
    }
  }

  return c.json({ totalTransferred, totalFailed, posts: results, errors: errors.slice(0, 20) });
});

// 非图床外链直传图床：下载外链 → 直传图床（不落 R2/S3）→ 重写正文引用
app.post("/api/admin/imgbed/transfer-external", async (c) => {
  const request = await readTransferRequest(c);
  if (!request.ok) return request.response;
  const { scope, slug, wantImage, wantVideo } = request.body;

  const db = c.get("db");

  let imgbed: ImgbedAdapter;
  const imgbedResolved = resolveTransferImgbed(c);
  if (!imgbedResolved.ok) return imgbedResolved.response;
  imgbed = imgbedResolved.imgbed;

  const posts = scope === "post"
    ? [await db.getPostBySlug(slug!)]
    : await db.getAllPosts();

  const errors: string[] = [];
  let totalTransferred = 0;
  let totalFailed = 0;
  const results: { slug: string; title: string; transferred: number; failed: number }[] = [];

  for (const post of posts) {
    if (!post) continue;
    const externalUrls = extractExternalImageUrls(post.content).filter((url) => {
      // 已在图床上的直链不再回传
      if (imgbed.ownsUrl(url)) return false;
      const kind = transferMediaKind(url);
      // 明确视频扩展名走视频勾选；图片与无扩展名外链走图片勾选
      // （对齐 localize-all-images 的识别范围），content-type 校验兜底
      if (kind === "video") return wantVideo;
      return wantImage;
    });
    if (externalUrls.length === 0) continue;

    let content = post.content;
    let transferred = 0;
    let failed = 0;

    for (const url of externalUrls) {
      let kind = transferMediaKind(url);
      if (kind === "other") kind = "image"; // 无扩展名外链按图片下载，content-type 校验兜底
      if (!isSafeImageUrl(url)) {
        failed++;
        errors.push(`${url}: 仅允许 HTTPS 外部媒体地址`);
        continue;
      }
      try {
        const { body: arrayBuf, contentType } = await fetchTransferMedia(url, kind);
        const urlExt = TRANSFER_IMAGE_EXTS.test(url) || TRANSFER_VIDEO_EXTS.test(url)
          ? (url.split("?")[0].split("#")[0].split(".").pop() || "").toLowerCase()
          : "";
        const ext = urlExt || (contentType.includes("mp4") ? "mp4"
          : contentType.includes("webm") ? "webm"
          : contentType.includes("ogg") ? "ogg"
          : contentType.includes("quicktime") ? "mov"
          : contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg"
          : contentType.includes("png") ? "png"
          : contentType.includes("gif") ? "gif"
          : contentType.includes("webp") ? "webp"
          : contentType.includes("svg") ? "svg"
          : "bin");
        const key = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const put = await imgbed.put(key, arrayBuf, { contentType });
        if (!put.url) throw new Error("图床未返回直链");
        content = content.split(url).join(put.url);
        transferred++;
      } catch (err) {
        failed++;
        errors.push(`${url}: ${err instanceof Error ? err.message : "未知错误"}`);
      }
    }

    if (transferred > 0) await db.updatePost(post.slug, { content });
    totalTransferred += transferred;
    totalFailed += failed;
    if (transferred > 0 || failed > 0) {
      results.push({ slug: post.slug, title: post.title, transferred, failed });
    }
  }

  return c.json({ totalTransferred, totalFailed, posts: results, errors: errors.slice(0, 20) });
});


// 探测当前存储是否支持自动上传生成的 OG 封面（仅返回布尔值，不暴露存储服务商）
app.get("/api/admin/og/status", async (c) => {
  setPrivateNoStore(c);
  const storage = c.get("storage");
  return c.json({ autoUploadSupported: !(storage instanceof ImgbedAdapter) });
});

// 上传图片
app.post("/api/admin/upload", async (c) => {
  const formData = await c.req.formData();
  const file = formData.get("file") as File | null;

  if (!file) return c.json({ error: "未提供文件" }, 400);

  const folder = String(formData.get("folder") || "").trim();
  const rawSlug = String(formData.get("slug") || "").trim();
  const ext = (file.name.split(".").pop() || "png").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "png";
  let key: string;
  if (folder === "og") {
    const safeSlug = rawSlug.replace(/[^a-zA-Z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64) || "post";
    const shortHash = Math.random().toString(36).slice(2, 10);
    key = `uploads/og/${safeSlug}-${shortHash}.${ext}`;
  } else {
    key = `uploads/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  }

  const storage = c.get("storage");
  const { url: publicUrl } = await storage.put(key, file.stream(), { contentType: file.type });

  // 图床等直传后端返回公开直链；R2/S3 沿用 /cdn/:key
  return c.json({ url: publicUrl || `/cdn/${key}`, key });
});

// 媒体库：列出所有上传的文件
app.get("/api/admin/media", async (c) => {
  const storage = c.get("storage");
  const items = await storage.list("uploads/", 500);

  const media = items.map((obj) => ({
    key: obj.key,
    name: obj.key.replace("uploads/", ""),
    // 图床等直传后端返回公开直链；R2/S3 沿用 /cdn/:key
    url: obj.url || `/cdn/${obj.key}`,
    size: obj.size,
    uploaded: obj.uploaded,
  }));
  media.sort((a, b) => b.uploaded.localeCompare(a.uploaded));

  return c.json(media);
});

// 媒体库：删除指定文件
app.delete("/api/admin/media/:key{.+}", async (c) => {
  const key = c.req.param("key");
  if (!key.startsWith("uploads/")) {
    return c.json({ error: "只能删除 uploads/ 下的文件" }, 400);
  }
  const storage = c.get("storage");
  await storage.delete(key);
  return c.json({ success: true });
});

// 通过 Worker 代理访问存储文件
// 只允许公开媒体前缀；backups/ 等内部对象必须走 /api/admin/* 鉴权接口，
// 不能被匿名直读。
app.get("/cdn/:key{.+}", async (c) => {
  const key = c.req.param("key");
  if (!key.startsWith("uploads/") || key.includes("..")) {
    return c.json({ error: "文件未找到" }, 404);
  }
  const storage = c.get("storage");
  const object = await storage.get(key);

  if (!object) return c.json({ error: "文件未找到" }, 404);

  const headers = new Headers();
  object.writeHeaders(headers);

  // 图片：长缓存（Worker 原样回传 R2 字节，不加 Vary: Accept 避免碎片化边缘缓存）
  const isImage = /\.(jpe?g|png|gif|webp|svg|avif|bmp)$/i.test(key);
  if (isImage) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  }

  return new Response(object.body, { headers });
});

/* ── 站点设置 ──────────────────────────────── */

app.get("/api/admin/settings", async (c) => {
  const db = c.get("db");
  const settings = await db.getSettings();
  return c.json(settings);
});

app.put("/api/admin/settings", async (c) => {
  const db = c.get("db");
  const parsed = await readJson<Record<string, string>>(c);
  if (!parsed.ok) return parsed.response;
  if (parsed.body && typeof parsed.body === "object" && Object.prototype.hasOwnProperty.call(parsed.body, "home_layout_json")) {
    const checked = validateHomeLayoutJsonServer(parsed.body.home_layout_json);
    if (!checked.ok) {
      return c.json({ error: checked.error }, 400);
    }
  }
  await db.saveSettings(normalizeSettings(parsed.body) || {});
  return c.json({ success: true });
});

// Turnstile 服务端密钥配置状态（仅返回布尔值，不暴露密钥本身）
app.get("/api/admin/turnstile-status", async (c) => {
  return c.json({ secretConfigured: typeof c.env.TURNSTILE_SECRET === "string" && c.env.TURNSTILE_SECRET.length > 0 });
});

// AE 配置状态（仅返回布尔值；凭据必须留在 Workers secret/var，不进 D1 设置）
app.get("/api/admin/ae-status", async (c) => {
  const settings = await c.get("db").getSettings();
  return c.json({
    tokenConfigured: typeof c.env.CLOUDFLARE_API_TOKEN === "string" && c.env.CLOUDFLARE_API_TOKEN.length > 0,
    accountConfigured: Boolean(settings.cloudflare_account_id?.trim() || c.env.CLOUDFLARE_ACCOUNT_ID),
    effectiveAccountId: settings.cloudflare_account_id?.trim() || c.env.CLOUDFLARE_ACCOUNT_ID || "",
    aeBindingAvailable: Boolean(c.env.AE),
  });
});

// Webhook 测试：向已保存的目标发送测试请求，返回各自状态码
app.post("/api/admin/test-webhook", async (c) => {
  let settings: Record<string, string> = {};
  try { settings = await c.get("db").getSettings(); } catch { /* 容错 */ }
  const raw = settings.webhook_urls?.trim() || c.env.WEBHOOK_URLS || "";
  const urls = raw.split(/[\n,]/).map((u) => u.trim()).filter(Boolean);
  if (urls.length === 0) return c.json({ error: "未配置 webhook 目标，请先填写并保存" }, 400);
  const results = await Promise.all(urls.map(async (url) => {
    if (!isSafeOutboundHttpsUrl(url)) {
      return { url, status: 0, ok: false, error: "仅允许 HTTPS 外部地址（禁止内网与凭据）" };
    }
    try {
      const res = await fetchWebhookSafely(
        url,
        JSON.stringify({ event: "test", timestamp: new Date().toISOString(), payload: { source: "monolith-console" } }),
      );
      return { url, status: res.status, ok: res.ok };
    } catch (err) {
      const error = err instanceof Error && err.message.includes("重定向") ? err.message : "连接失败";
      return { url, status: 0, ok: false, error };
    }
  }));
  return c.json({ results });
});

// 集成配置状态（布尔值与生效域名；secret 留在 Workers 侧）
app.get("/api/admin/integration-status", async (c) => {
  const settings = await c.get("db").getSettings();
  const effectiveSiteOrigin = pickSiteOrigin(settings, c.env, c.req.url);
  return c.json({
    resendKeyConfigured: typeof c.env.RESEND_API_KEY === "string" && c.env.RESEND_API_KEY.length > 0,
    webhookConfigured: Boolean((settings.webhook_urls?.trim() || c.env.WEBHOOK_URLS || "").trim()),
    mcpTokenConfigured: typeof c.env.MCP_API_TOKEN === "string" && c.env.MCP_API_TOKEN.trim().length > 0,
    mcpToolCount: MCP_TOOL_COUNT,
    effectiveSiteOrigin,
  });
});

app.get("/api/admin/friends", async (c) => {
  const links = await c.get("db").getAllFriendLinks();
  return c.json(links);
});

app.post("/api/admin/friends", async (c) => {
  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const name = normalizeText(body.name, 80);
  const url = normalizePublicUrl(body.url);
  if (!name || !url) return c.json({ error: "请填写名称和有效 URL" }, 400);

  let feedUrl = "";
  if (typeof body.feedUrl === "string" && body.feedUrl.trim()) {
    const candidate = body.feedUrl.trim();
    if (!isSafeOutboundHttpsUrl(candidate)) {
      return c.json({ error: "订阅源仅允许安全的公网 HTTPS 地址" }, 400);
    }
    feedUrl = candidate;
  }

  try {
    const link = await c.get("db").createFriendLink({
      name,
      url,
      description: normalizeText(body.description, 240),
      avatarUrl: normalizePublicUrl(body.avatarUrl),
      ownerName: normalizeText(body.ownerName, 80),
      ownerEmail: normalizeOptionalEmail(body.ownerEmail),
      status: body.status === "pending" || body.status === "rejected" ? body.status : "approved",
      source: "manual",
      sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : 0,
      feedUrl,
      feedEnabled: Boolean(body.feedEnabled) && Boolean(feedUrl),
    });
    return c.json(link, 201);
  } catch {
    return c.json({ error: "该 URL 已存在" }, 409);
  }
});

app.put("/api/admin/friends/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "无效 ID" }, 400);
  const parsed = await readJson<Record<string, unknown>>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const url = body.url === undefined ? undefined : normalizePublicUrl(body.url);
  if (body.url !== undefined && !url) return c.json({ error: "URL 无效" }, 400);

  let feedUrl: string | undefined;
  if (body.feedUrl !== undefined) {
    const trimmed = typeof body.feedUrl === "string" ? body.feedUrl.trim() : "";
    if (!trimmed) {
      feedUrl = "";
    } else if (!isSafeOutboundHttpsUrl(trimmed)) {
      return c.json({ error: "订阅源仅允许安全的公网 HTTPS 地址" }, 400);
    } else {
      feedUrl = trimmed;
    }
  }

  const updated = await c.get("db").updateFriendLink(id, {
    ...(body.name !== undefined && { name: normalizeText(body.name, 80) }),
    ...(url !== undefined && { url }),
    ...(body.description !== undefined && { description: normalizeText(body.description, 240) }),
    ...(body.avatarUrl !== undefined && { avatarUrl: normalizePublicUrl(body.avatarUrl) }),
    ...(body.ownerName !== undefined && { ownerName: normalizeText(body.ownerName, 80) }),
    ...(body.ownerEmail !== undefined && { ownerEmail: normalizeOptionalEmail(body.ownerEmail) }),
    ...(body.status === "pending" || body.status === "approved" || body.status === "rejected" ? { status: body.status } : {}),
    ...(typeof body.sortOrder === "number" && { sortOrder: body.sortOrder }),
    ...(feedUrl !== undefined && { feedUrl }),
    ...(typeof body.feedEnabled === "boolean" && { feedEnabled: feedUrl === "" ? false : body.feedEnabled }),
  });
  if (!updated) return c.json({ error: "友链不存在" }, 404);
  return c.json(updated);
});

app.post("/api/admin/friends/:id/refresh-feed", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const friend = (await db.getAllFriendLinks()).find((item) => item.id === id);
  if (!friend) return c.json({ error: "友链不存在" }, 404);
  const result = await syncSingleFriendFeed(db, friend);
  return c.json(result);
});

app.post("/api/admin/friends/refresh-feeds", async (c) => {
  const results = await syncDueFriendFeeds(c.get("db"), 5);
  return c.json({ results });
});

app.post("/api/admin/friends/:id/approve", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const link = (await db.getAllFriendLinks()).find((item) => item.id === id);
  if (!link) return c.json({ error: "友链不存在" }, 404);
  const ok = await db.approveFriendLink(id);
  if (!ok) return c.json({ error: "友链不存在" }, 404);
  notifyFriendReview(c, link, true);
  return c.json({ success: true });
});

app.post("/api/admin/friends/:id/reject", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "无效 ID" }, 400);
  const db = c.get("db");
  const link = (await db.getAllFriendLinks()).find((item) => item.id === id);
  if (!link) return c.json({ error: "友链不存在" }, 404);
  const ok = await db.rejectFriendLink(id);
  if (!ok) return c.json({ error: "友链不存在" }, 404);
  notifyFriendReview(c, link, false);
  return c.json({ success: true });
});

app.delete("/api/admin/friends/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "无效 ID" }, 400);
  const ok = await c.get("db").deleteFriendLink(id);
  if (!ok) return c.json({ error: "友链不存在" }, 404);
  return c.json({ success: true });
});

app.post("/api/admin/friends/import-social-links", async (c) => {
  const settings = await c.get("db").getSettings();
  const links = parseSocialLinksSetting(settings.social_links || "");
  const imported = await c.get("db").importFriendLinks(links);
  return c.json({ imported });
});

/* ── 数据备份 ──────────────────────────────── */

// 导出备份 JSON
app.get("/api/admin/backup/export", async (c) => {
  const db = c.get("db");
  const data = await db.exportAll();
  return c.json(data);
});

// 备份到对象存储
app.post("/api/admin/backup/r2", async (c) => {
  const db = c.get("db");
  const storage = c.get("storage");
  if (storage.supportsInternalObjects === false) {
    return c.json({ error: "当前存储提供者是图床 (imgbed)，不承载备份对象；请使用 R2/S3 提供者" }, 400);
  }

  const data = await db.exportAll();
  const json = JSON.stringify(data, null, 2);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const key = `backups/monolith-backup-${timestamp}.json`;

  await storage.put(key, json, {
    contentType: "application/json",
    customMetadata: { type: "backup", version: "1.0" },
  });

  return c.json({ success: true, key, size: json.length, timestamp: data.exportedAt });
});

// 列出备份历史
app.get("/api/admin/backup/r2-list", async (c) => {
  const storage = c.get("storage");
  if (storage.supportsInternalObjects === false) {
    return c.json({ error: "当前存储提供者是图床 (imgbed)，不承载备份对象；请使用 R2/S3 提供者" }, 400);
  }
  const items = await storage.list("backups/", 50);

  const backups = items.map((obj) => ({
    key: obj.key,
    size: obj.size,
    uploaded: obj.uploaded,
    name: obj.key.replace("backups/", ""),
  }));
  backups.sort((a, b) => b.uploaded.localeCompare(a.uploaded));

  return c.json(backups);
});

// 删除备份
app.post("/api/admin/backup/r2-delete", async (c) => {
  const parsed = await readJson<{ name: string }>(c);
  if (!parsed.ok) return parsed.response;
  const { name } = parsed.body;
  if (!name) return c.json({ error: "缺少文件名" }, 400);

  const storage = c.get("storage");
  if (storage.supportsInternalObjects === false) {
    return c.json({ error: "当前存储提供者是图床 (imgbed)，不承载备份对象；请使用 R2/S3 提供者" }, 400);
  }
  await storage.delete(`backups/${name}`);

  return c.json({ success: true });
});

// 预览备份内容摘要
app.post("/api/admin/backup/r2-preview", async (c) => {
  const parsed = await readJson<{ name: string; mode?: "merge" | "overwrite"; includeSettings?: boolean }>(c);
  if (!parsed.ok) return parsed.response;
  const { name, mode, includeSettings } = parsed.body;
  const storage = c.get("storage");
  if (storage.supportsInternalObjects === false) {
    return c.json({ error: "当前存储提供者是图床 (imgbed)，不承载备份对象；请使用 R2/S3 提供者" }, 400);
  }
  const object = await storage.get(`backups/${name}`);

  if (!object) return c.json({ error: "备份文件不存在" }, 404);

  const text = await readObjectBody(object.body);

  try {
    const data = JSON.parse(text) as BackupPreviewPayload;
    const db = c.get("db");
    return c.json(await buildBackupPreview(db, data, { mode, includeSettings, source: name }));
  } catch {
    return c.json({ error: "备份文件格式无效" }, 400);
  }
});

// 预检本地备份或多平台迁移数据
app.post("/api/admin/backup/preview", async (c) => {
  const parsed = await readJson<BackupPreviewPayload & BackupPreviewOptions>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const db = c.get("db");
  return c.json(await buildBackupPreview(db, body, {
    mode: body.mode,
    includeSettings: body.includeSettings,
    source: body.source,
  }));
});

// 备份里的 postTags 使用原始 id；恢复时映射回 slug 对应的 tags 数组，
// 否则 importAll 无法重建文章-标签关联（备份会静默丢标签）。
function hydrateBackupPostTags(posts: any, tags: any, postTags: any): any {
  if (!Array.isArray(posts) || !Array.isArray(tags) || !Array.isArray(postTags)) return posts;

  const tagNameById = new Map<number, string>();
  for (const tag of tags) {
    if (tag && typeof tag.id === "number" && typeof tag.name === "string") {
      tagNameById.set(tag.id, tag.name);
    }
  }

  const tagsByPostId = new Map<number, string[]>();
  for (const link of postTags) {
    if (!link || typeof link.postId !== "number" || typeof link.tagId !== "number") continue;
    const name = tagNameById.get(link.tagId);
    if (!name) continue;
    const list = tagsByPostId.get(link.postId) || [];
    if (!list.includes(name)) list.push(name);
    tagsByPostId.set(link.postId, list);
  }

  return posts.map((post: any) => {
    if (!post || typeof post !== "object" || typeof post.id !== "number") return post;
    const names = tagsByPostId.get(post.id);
    if (!names || names.length === 0) return post;
    const existing = Array.isArray(post.tags) ? post.tags : [];
    return { ...post, tags: [...new Set([...existing, ...names])] };
  });
}

// 从 JSON 文件恢复/导入数据
app.post("/api/admin/backup/restore", async (c) => {
  const parsed = await readJson<any>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const db = c.get("db");
  const includeSettings = body.includeSettings ?? Boolean(body.settings);

  try {
    const imported = await db.importAll({
      posts: hydrateBackupPostTags(body.posts, body.tags, body.postTags),
      tags: body.tags,
      settings: includeSettings ? normalizeSettings(body.settings) : undefined,
      mode: body.mode || "merge",
    });
    return c.json({ success: true, imported, mode: body.mode || "merge" });
  } catch (err) {
    return c.json({ error: `恢复失败: ${err instanceof Error ? err.message : "未知错误"}` }, 500);
  }
});

// 从 R2 备份文件直接恢复数据（真正的恢复逻辑）
app.post("/api/admin/backup/r2-restore", async (c) => {
  const parsed = await readJson<{ name: string; mode?: "merge" | "overwrite"; includeSettings?: boolean }>(c);
  if (!parsed.ok) return parsed.response;
  const { name, mode, includeSettings } = parsed.body;
  if (!name) return c.json({ error: "缺少备份文件名" }, 400);

  const storage = c.get("storage");
  const db = c.get("db");

  if (storage.supportsInternalObjects === false) {
    return c.json({ error: "当前存储提供者是图床 (imgbed)，不承载备份对象；请使用 R2/S3 提供者" }, 400);
  }
  const object = await storage.get(`backups/${name}`);
  if (!object) return c.json({ error: "备份文件不存在" }, 404);

  const text = await readObjectBody(object.body);

  let data: { posts?: unknown[]; tags?: unknown[]; settings?: Record<string, string> };
  try {
    data = JSON.parse(text);
  } catch {
    return c.json({ error: "备份文件格式无效，无法解析 JSON" }, 400);
  }

  if (!data.posts && !data.tags && !data.settings) {
    return c.json({ error: "备份文件缺少有效数据字段（posts / tags / settings）" }, 400);
  }

  try {
    const imported = await db.importAll({
      posts: hydrateBackupPostTags(data.posts, data.tags, (data as any).postTags),
      tags: data.tags as Parameters<typeof db.importAll>[0]["tags"],
      settings: (includeSettings ?? true) ? normalizeSettings(data.settings) : undefined,
      mode: mode || "merge",
    });
    return c.json({ success: true, imported, source: name, mode: mode || "merge" });
  } catch (err) {
    return c.json({ error: `恢复失败: ${err instanceof Error ? err.message : "未知错误"}` }, 500);
  }
});



// WebDAV 备份
app.post("/api/admin/backup/webdav", async (c) => {
  const parsed = await readJson<{
    url: string; username: string; password: string; path?: string;
  }>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  // SSRF 防护：仅允许 https:// 的外部 URL
  const target = validateWebdavTarget(body.url);
  if (!target.ok) return c.json({ error: target.error }, 400);

  const db = c.get("db");
  const data = await db.exportAll();
  const json = JSON.stringify(data, null, 2);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `monolith-backup-${timestamp}.json`;
  const remotePath = (body.path || "/").replace(/\/$/, "");
  const fullUrl = `${target.baseUrl}${remotePath}/${filename}`;

  try {
    await fetchWebdav(`${target.baseUrl}${remotePath}/`, {
      method: "MKCOL",
      headers: { Authorization: "Basic " + btoa(`${body.username}:${body.password}`) },
    });

    const res = await fetchWebdav(fullUrl, {
      method: "PUT",
      headers: {
        Authorization: "Basic " + btoa(`${body.username}:${body.password}`),
        "Content-Type": "application/json",
      },
      body: json,
    });

    if (!res.ok && res.status !== 201 && res.status !== 204) {
      return c.json({ error: `WebDAV 上传失败: ${res.status} ${res.statusText}` }, 500);
    }

    return c.json({ success: true, url: fullUrl, size: json.length, timestamp: data.exportedAt });
  } catch (err) {
    return c.json({ error: `WebDAV 连接失败: ${err instanceof Error ? err.message : "未知错误"}` }, 500);
  }
});

app.post("/api/admin/backup/webdav-test", async (c) => {
  const parsed = await readJson<{
    url: string; username: string; password: string; path?: string;
  }>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (!body.url || !body.username || !body.password) {
    return c.json({ error: "请完整填写 WebDAV 地址、用户名和密码" }, 400);
  }
  const target = validateWebdavTarget(body.url);
  if (!target.ok) return c.json({ error: target.error }, 400);

  const remotePath = (body.path || "/").replace(/\/$/, "");
  const auth = "Basic " + btoa(`${body.username}:${body.password}`);
  const directoryUrl = `${target.baseUrl}${remotePath}/`;
  const testUrl = `${target.baseUrl}${remotePath}/.monolith-webdav-test.txt`;

  try {
    await fetchWebdav(directoryUrl, { method: "MKCOL", headers: { Authorization: auth } });
    const res = await fetchWebdav(testUrl, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": "text/plain" },
      body: `monolith webdav test ${new Date().toISOString()}`,
    });
    if (!res.ok && res.status !== 201 && res.status !== 204) {
      return c.json({ error: `WebDAV 写入测试失败: ${res.status} ${res.statusText}` }, 500);
    }
    await fetchWebdav(testUrl, { method: "DELETE", headers: { Authorization: auth } });
    return c.json({ success: true, path: remotePath || "/" });
  } catch (err) {
    return c.json({ error: `WebDAV 测试失败: ${err instanceof Error ? err.message : "未知错误"}` }, 500);
  }
});

// ── Halo 博客数据导入 ─────────────────────────

/** 将 Halo 导出的 JSON 数据转换为 Monolith 的导入格式 */
function convertHaloData(haloData: any): {
  posts: any[];
  tags: { name: string }[];
  preview: { postCount: number; tagCount: number; categoryCount: number; commentCount: number };
} {
  // 构建 tag ID → name 映射
  const tagMap = new Map<number, string>();
  const tags: { name: string }[] = [];
  if (Array.isArray(haloData.tags)) {
    for (const t of haloData.tags) {
      tagMap.set(t.id, t.name);
      tags.push({ name: t.name });
    }
  }

  // 构建 category ID → name 映射（分类也作为标签导入）
  const catMap = new Map<number, string>();
  if (Array.isArray(haloData.categories)) {
    for (const c of haloData.categories) {
      catMap.set(c.id, c.name);
      if (!tags.find((t) => t.name === c.name)) {
        tags.push({ name: c.name });
      }
    }
  }

  // 构建 postId → tag names 映射
  const postTagNames = new Map<number, string[]>();
  if (Array.isArray(haloData.post_tags)) {
    for (const pt of haloData.post_tags) {
      const name = tagMap.get(pt.tagId);
      if (name) {
        if (!postTagNames.has(pt.postId)) postTagNames.set(pt.postId, []);
        postTagNames.get(pt.postId)!.push(name);
      }
    }
  }
  // 分类也关联到文章标签
  if (Array.isArray(haloData.post_categories)) {
    for (const pc of haloData.post_categories) {
      const name = catMap.get(pc.categoryId);
      if (name) {
        if (!postTagNames.has(pc.postId)) postTagNames.set(pc.postId, []);
        const arr = postTagNames.get(pc.postId)!;
        if (!arr.includes(name)) arr.push(name);
      }
    }
  }

  // 转换文章
  const posts: any[] = [];
  if (Array.isArray(haloData.posts)) {
    for (const p of haloData.posts) {
      // Halo 1.x 用 originalContent（Markdown），2.x 可能用 content.raw
      const content = p.originalContent || p.content?.raw || p.formatContent || "";
      const excerpt = p.summary || p.excerpt || "";
      const slug = p.slug || `post-${p.id}`;
      const title = p.title || "无标题";

      // 状态映射（Halo 1.x: 0=PUBLISHED, 1=DRAFT, 2=RECYCLE）
      const status = p.status;
      const published = status === "PUBLISHED" || status === "published" || status === 0 || status === "0";
      const pinned = Number(p.topPriority || p.priority || 0) > 0;

      posts.push({
        slug,
        title,
        content,
        excerpt,
        published,
        pinned,
        listed: true,
        tags: postTagNames.get(p.id) || [],
      });
    }
  }

  return {
    posts,
    tags,
    preview: {
      postCount: posts.length,
      tagCount: tags.length,
      categoryCount: catMap.size,
      commentCount: Array.isArray(haloData.comments) ? haloData.comments.length : 0,
    },
  };
}

// 预览 Halo 导入数据（不写入）
app.post("/api/admin/import/halo/preview", async (c) => {
  try {
    const parsed = await readJson<any>(c);
    if (!parsed.ok) return parsed.response;
    const haloData = parsed.body;
    const result = convertHaloData(haloData);
    return c.json({
      success: true,
      preview: result.preview,
      postTitles: result.posts.slice(0, 20).map((p: any) => ({ title: p.title, slug: p.slug })),
      tagNames: result.tags.map((t) => t.name),
    });
  } catch (err) {
    return c.json({ error: `解析 Halo 数据失败: ${err instanceof Error ? err.message : "格式错误"}` }, 400);
  }
});

// 正式导入 Halo 数据
app.post("/api/admin/import/halo", async (c) => {
  try {
    const parsed = await readJson<any>(c);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const haloData = body.data || body;
    const mode = body.mode || "merge";
    const db = c.get("db");

    const { posts, tags } = convertHaloData(haloData);

    const imported = await db.importAll({
      posts,
      tags,
      mode,
    });

    return c.json({ success: true, imported, mode });
  } catch (err) {
    return c.json({ error: `导入失败: ${err instanceof Error ? err.message : "未知错误"}` }, 500);
  }
});

/* ── 独立页 API ─────────────────────────────── */


// 公开：获取已发布的独立页列表（导航用）
app.get("/api/pages", async (c) => {
  const db = c.get("db");
  const allPages = await db.getPublishedPages();
  return c.json(allPages);
});

// 公开：获取单个独立页内容
app.get("/api/pages/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const page = await db.getPublishedPageBySlug(slug);
  if (!page) return c.json({ error: "页面不存在" }, 404);
  return c.json(page);
});

// 管理：获取所有独立页（含未发布）
app.get("/api/admin/pages", async (c) => {
  const db = c.get("db");
  const allPages = await db.getAllPages();
  return c.json(allPages);
});

// 管理：获取单个独立页
app.get("/api/admin/pages/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = c.get("db");
  const page = await db.getPageBySlug(slug);
  if (!page) return c.json({ error: "页面不存在" }, 404);
  return c.json(page);
});

// 管理：创建或更新独立页
app.post("/api/admin/pages", async (c) => {
  const parsed = await readJson<any>(c);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const db = c.get("db");
  const result = await db.upsertPage(body);
  return c.json({ success: true, slug: body.slug, action: result.action });
});

// 管理：删除独立页
app.post("/api/admin/pages/delete", async (c) => {
  const parsed = await readJson<{ slug: string }>(c);
  if (!parsed.ok) return parsed.response;
  const { slug } = parsed.body;
  const db = c.get("db");
  await db.deletePage(slug);
  return c.json({ success: true });
});

/* ── Durable Object / 导出 ──────────────────── */
export { app };
export default {
  fetch: app.fetch,
  async scheduled(event: any, env: Bindings, ctx: any) {
    const db = await createDatabase(env as unknown as Record<string, unknown>);
    if (event?.cron === "0 */6 * * *") {
      const feedSync = syncDueFriendFeeds(db, 5)
        .then((results) => {
          console.log(`[Cron] Synced ${results.length} friend feeds.`);
        })
        .catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(feedSync);
      else await feedSync;
      return;
    }

    if (event?.cron === "0 4 * * 1") {
      const auditTask = runContentAudit(db, { trigger: "cron" })
        .then(async (result) => {
          console.log(
            `[Cron] Content audit finished: run=${result.run.id} broken=${result.run.brokenCount} review=${result.run.reviewCount}`,
          );
          const settings = await db.getSettings();
          const siteOrigin = normalizeRssOrigin(settings.site_origin) ?? normalizeRssOrigin(env.SITE_ORIGIN) ?? "https://localhost";
          const digest = await sendAuditWeeklyDigest(result, { settings, env, siteOrigin });
          if (digest.emailSent || digest.webhookSent > 0) {
            console.log(`[Cron] Audit digest sent: email=${digest.emailSent} webhooks=${digest.webhookSent}`);
          }
        })
        .catch((err) => {
          console.error("[Cron] Content audit failed:", err);
        });
      if (ctx?.waitUntil) ctx.waitUntil(auditTask);
      else await auditTask;
      return;
    }

    const count = await db.publishScheduledPosts();
    if (count > 0) {
      console.log(`[Cron] Published ${count} scheduled posts.`);
    }
    // 清理 24 小时前的解锁失败计数，避免新表无限增长
    const cleanup = db.pruneUnlockAttempts(Date.now() - 24 * 60 * 60 * 1000).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(cleanup);
    else await cleanup;
  }
};
