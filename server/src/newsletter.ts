import type {
  IDatabase,
  NewsletterDispatch,
  Subscriber,
} from "./storage/interfaces";

/* ═══════════════════════════════════════════════════════════════════
   邮件订阅与推送（P2.4 · 双确认 Resend Newsletter）
   - 零 Node 内置模块，全部密码学逻辑使用 Workers 原生 WebCrypto
   - 确认令牌仅存 SHA-256 哈希，退订令牌使用域分离 HMAC-SHA256 签名
   - 推送阶段二次硬性校验公开状态与 content_locks，杜绝锁文章泄漏
   ═══════════════════════════════════════════════════════════════════ */

export const NEWSLETTER_ENABLED_KEY = "newsletter_enabled";
export const NEWSLETTER_TURNSTILE_KEY = "newsletter_turnstile_enabled";
export const NEWSLETTER_GENERIC_SUBSCRIBE_MESSAGE =
  "若邮箱有效且尚未完成订阅，确认邮件已发送，请检查收件箱。";

const RESEND_BATCH_SIZE = 50;
const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const RESEND_BATCH_URL = "https://api.resend.com/emails/batch";

const encoder = new TextEncoder();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/")
      + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
}

function timingSafeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 线性校验并规范化订阅邮箱（无回溯正则） */
export function normalizeSubscriberEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  for (let i = 0; i < email.length; i += 1) {
    const code = email.charCodeAt(i);
    if (code <= 32 || code === 127) return null;
  }
  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) return null;
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (local.length === 0 || local.length > 64) return null;
  if (domain.length < 3 || domain.length > 253) return null;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  if (
    !domain.includes(".")
    || domain.startsWith(".")
    || domain.endsWith(".")
    || domain.includes("..")
  ) {
    return null;
  }
  const labels = domain.split(".");
  for (const label of labels) {
    if (!label || label.length > 63 || label.startsWith("-") || label.endsWith("-")) {
      return null;
    }
    if (!/^[a-z0-9-]+$/.test(label)) return null;
  }
  return email;
}

/** 生成 32 字节随机确认令牌（仅用于构造一次性邮件链接） */
export function generateNewsletterToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toBase64Url(bytes);
}

/** 计算令牌 SHA-256 十六进制哈希（数据库只存哈希） */
export async function hashNewsletterToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

export function getNewsletterSecret(env: {
  UNLOCK_SECRET?: string;
  JWT_SECRET?: string;
  MCP_API_TOKEN?: string;
}): string {
  const candidates = [env.UNLOCK_SECRET, env.JWT_SECRET, env.MCP_API_TOKEN];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

async function importUnsubscribeKey(secret: string): Promise<CryptoKey> {
  const derived = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`monolith-newsletter-unsub-v1:${secret}`),
  );
  return crypto.subtle.importKey(
    "raw",
    derived,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function unsubscribeMessage(subscriber: Pick<Subscriber, "id" | "email" | "confirmedAt">): string {
  return `unsub:${subscriber.id}:${subscriber.email}:${subscriber.confirmedAt ?? ""}`;
}

export async function createUnsubscribeToken(
  secret: string,
  subscriber: Pick<Subscriber, "id" | "email" | "confirmedAt">,
): Promise<string> {
  const key = await importUnsubscribeKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(unsubscribeMessage(subscriber))),
  );
  return `mn1.${subscriber.id}.${toBase64Url(sig)}`;
}

export function parseUnsubscribeTokenId(token: string): number | null {
  if (typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "mn1") return null;
  if (!/^\d+$/.test(parts[1])) return null;
  const id = Number.parseInt(parts[1], 10);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

export async function verifyUnsubscribeToken(
  secret: string,
  token: string,
  subscriber: Pick<Subscriber, "id" | "email" | "confirmedAt">,
): Promise<boolean> {
  if (!secret || typeof token !== "string") return false;
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "mn1") return false;
  if (Number.parseInt(parts[1], 10) !== subscriber.id) return false;
  const providedSig = fromBase64Url(parts[2]);
  if (!providedSig || providedSig.length !== 32) return false;

  const key = await importUnsubscribeKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(unsubscribeMessage(subscriber))),
  );
  return timingSafeBytesEqual(providedSig, expectedSig);
}

export function buildConfirmSubscriptionEmail(input: {
  siteTitle: string;
  confirmUrl: string;
}): { subject: string; html: string } {
  const siteTitle = input.siteTitle.trim() || "Monolith";
  const safeTitle = escapeHtml(siteTitle);
  const safeUrl = escapeHtml(input.confirmUrl);
  return {
    subject: `[${siteTitle}] 请确认你的邮件订阅`,
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.6;color:#111;max-width:560px;margin:0 auto;">
  <h2 style="font-size:18px;margin:0 0 12px;">确认订阅 ${safeTitle}</h2>
  <p style="margin:0 0 16px;">你好，我们收到了你的新文章邮件订阅请求。点击下方按钮完成双确认（Double Opt-In）后，才会在有公开新文章时收到通知：</p>
  <p style="margin:0 0 20px;">
    <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">确认订阅</a>
  </p>
  <p style="font-size:12px;color:#555;margin:0;">如果这不是你本人的操作，请直接忽略此邮件，我们不会向你发送后续推送。</p>
</div>`,
  };
}

export function buildNewsletterPostEmail(input: {
  siteTitle: string;
  siteOrigin: string;
  postTitle: string;
  postSlug: string;
  excerpt: string;
  unsubscribeUrl: string;
}): { subject: string; html: string } {
  const siteTitle = input.siteTitle.trim() || "Monolith";
  const origin = input.siteOrigin.replace(/\/+$/, "");
  const postUrl = `${origin}/posts/${encodeURIComponent(input.postSlug)}`;
  const safeSiteTitle = escapeHtml(siteTitle);
  const safePostTitle = escapeHtml(input.postTitle);
  const safePostUrl = escapeHtml(postUrl);
  const safeUnsubUrl = escapeHtml(input.unsubscribeUrl);
  const excerptText = input.excerpt.trim();
  const excerptHtml = excerptText
    ? `<p style="margin:0 0 20px;color:#444;">${escapeHtml(excerptText)}</p>`
    : "";

  return {
    subject: `[${siteTitle}] 新文章：${input.postTitle}`,
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.65;color:#111;max-width:600px;margin:0 auto;">
  <p style="font-size:12px;color:#666;margin:0 0 8px;">${safeSiteTitle} · 新文章推送</p>
  <h2 style="font-size:20px;margin:0 0 12px;">
    <a href="${safePostUrl}" style="color:#111;text-decoration:none;">${safePostTitle}</a>
  </h2>
  ${excerptHtml}
  <p style="margin:0 0 28px;">
    <a href="${safePostUrl}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">阅读全文</a>
  </p>
  <hr style="border:none;border-top:1px solid #e5e5e5;margin:24px 0 14px;" />
  <p style="font-size:12px;color:#666;margin:0;">
    你收到此邮件是因为你确认订阅了 ${safeSiteTitle}。不想继续接收？<a href="${safeUnsubUrl}" style="color:#111;">一键退订</a>
  </p>
</div>`,
  };
}

export async function sendResendSingleEmail(input: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status: number }> {
  const fetchFn = input.fetchImpl ?? fetch;
  const payload: Record<string, unknown> = {
    from: input.from,
    to: [input.to],
    subject: input.subject,
    html: input.html,
  };
  if (input.headers && Object.keys(input.headers).length > 0) {
    payload.headers = input.headers;
  }
  const response = await fetchFn(RESEND_EMAILS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return { ok: response.ok, status: response.status };
}

export type DispatchNewsletterResult =
  | {
      ok: true;
      sentCount: number;
      failedCount: number;
      dispatch: NewsletterDispatch | null;
      message?: string;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      error: string;
      dispatch?: NewsletterDispatch;
    };

/**
 * 批量向已确认订阅者推送单篇公开无锁文章。
 * - 使用 Resend Batch API（每批 50 封）
 * - 每封邮件携带独立 HMAC 退订链接与 RFC 8058 List-Unsubscribe 头
 */
export async function dispatchPostNewsletter(
  db: IDatabase,
  env: {
    RESEND_API_KEY?: string;
    RESEND_FROM?: string;
    UNLOCK_SECRET?: string;
    JWT_SECRET?: string;
    MCP_API_TOKEN?: string;
  },
  siteSettings: Record<string, string>,
  slug: string,
  options: {
    force?: boolean;
    siteOrigin: string;
    fetchImpl?: typeof fetch;
  },
): Promise<DispatchNewsletterResult> {
  const trimmedSlug = slug.trim();
  if (!trimmedSlug) {
    return { ok: false, status: 400, error: "缺少文章 slug" };
  }

  const access = await db.getPostAccess(trimmedSlug);
  if (!access) {
    return { ok: false, status: 404, error: "文章不存在" };
  }
  if (!access.post.published || !access.post.listed) {
    return { ok: false, status: 400, error: "仅支持推送已发布且公开列出的文章" };
  }
  if (access.post.publishAt) {
    const publishMs = Date.parse(access.post.publishAt);
    if (Number.isFinite(publishMs) && publishMs > Date.now()) {
      return { ok: false, status: 400, error: "定时文章尚未到达发布时间，无法推送" };
    }
  }
  if (access.locks.length > 0) {
    return { ok: false, status: 403, error: "受访问锁保护的文章严禁通过邮件订阅推送" };
  }

  const existing = await db.getNewsletterDispatchByPostId(access.post.id);
  if (existing && !options.force) {
    return {
      ok: false,
      status: 409,
      error: "该文章已推送过订阅邮件",
      dispatch: existing,
    };
  }

  const apiKey = env.RESEND_API_KEY?.trim() || "";
  const resendFrom = siteSettings.resend_from?.trim() || env.RESEND_FROM?.trim() || "";
  if (!apiKey || !resendFrom) {
    return {
      ok: false,
      status: 400,
      error: "请先配置 RESEND_API_KEY 与发件人邮箱（resend_from）",
    };
  }

  const secret = getNewsletterSecret(env);
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: "服务端未配置签名密钥，无法生成退订令牌",
    };
  }

  const activeSubscribers = await db.listActiveSubscribers();
  if (activeSubscribers.length === 0) {
    return {
      ok: true,
      sentCount: 0,
      failedCount: 0,
      dispatch: null,
      message: "当前没有已确认的订阅者",
    };
  }

  const origin = options.siteOrigin.replace(/\/+$/, "");
  const siteTitle = siteSettings.site_title?.trim() || "Monolith";
  const fetchFn = options.fetchImpl ?? fetch;

  let sentCount = 0;
  let failedCount = 0;

  for (let i = 0; i < activeSubscribers.length; i += RESEND_BATCH_SIZE) {
    const chunk = activeSubscribers.slice(i, i + RESEND_BATCH_SIZE);
    const messages = await Promise.all(
      chunk.map(async (sub) => {
        const unsubToken = await createUnsubscribeToken(secret, sub);
        const encoded = encodeURIComponent(unsubToken);
        const oneClickUrl = `${origin}/api/newsletter/unsubscribe?token=${encoded}`;
        const pageUnsubUrl = `${origin}/newsletter?action=unsubscribe&token=${encoded}`;
        const emailContent = buildNewsletterPostEmail({
          siteTitle,
          siteOrigin: origin,
          postTitle: access.post.title,
          postSlug: access.post.slug,
          excerpt: access.post.excerpt || "",
          unsubscribeUrl: pageUnsubUrl,
        });
        return {
          from: resendFrom,
          to: [sub.email],
          subject: emailContent.subject,
          html: emailContent.html,
          headers: {
            "List-Unsubscribe": `<${oneClickUrl}>, <${pageUnsubUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        };
      }),
    );

    try {
      const response = await fetchFn(RESEND_BATCH_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(messages),
      });
      if (response.ok) {
        sentCount += chunk.length;
      } else {
        failedCount += chunk.length;
      }
    } catch {
      failedCount += chunk.length;
    }
  }

  const dispatch = await db.upsertNewsletterDispatch({
    postId: access.post.id,
    postSlug: access.post.slug,
    postTitle: access.post.title,
    sentCount,
    failedCount,
    sentAt: new Date().toISOString(),
  });

  return {
    ok: true,
    sentCount,
    failedCount,
    dispatch,
  };
}
