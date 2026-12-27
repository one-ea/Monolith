import {
  collectStaticPostAuditIssues,
  extractAuditUrls,
  isAuditDomainIgnored,
  parseIgnoredAuditDomains,
} from "@monolith/seo-core";
import { isSafeOutboundHttpsUrl } from "./security/outbound-url";
import { safeOutboundFetch } from "./security/safe-fetch";
import type {
  AuditRunWithIssues,
  AuditTrigger,
  CreateAuditIssueInput,
  IDatabase,
} from "./storage/interfaces";

export const MAX_AUDIT_URLS = 40;
export const AUDIT_CONCURRENCY = 4;
export const AUDIT_TIMEOUT_MS = 4500;
export const AUDIT_FALLBACK_MAX_BYTES = 16384;
export const DEFAULT_STALE_DAYS = 365;
export const AUDIT_IGNORE_DOMAINS_KEY = "audit_ignore_domains";
const MAX_REFS_PER_URL = 5;

interface ProbeTarget {
  url: string;
  kind: "link" | "image";
  refs: { slug: string; title: string }[];
}

interface ProbeOutcome {
  issue?: {
    type: "broken_link" | "broken_image" | "review_link";
    statusCode: number | null;
    detail: string;
  };
}

function normalizeCandidateUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return null;
  return trimmed;
}

function addProbeRef(
  map: Map<string, ProbeTarget>,
  url: string,
  kind: "link" | "image",
  ref: { slug: string; title: string },
): void {
  const existing = map.get(url);
  if (!existing) {
    map.set(url, { url, kind, refs: [ref] });
    return;
  }
  if (kind === "image") existing.kind = "image";
  if (existing.refs.length < MAX_REFS_PER_URL && !existing.refs.some((item) => item.slug === ref.slug)) {
    existing.refs.push(ref);
  }
}

async function probeUrl(
  target: ProbeTarget,
  fetchImpl?: typeof fetch,
): Promise<ProbeOutcome> {
  const brokenType = target.kind === "image" ? "broken_image" : "broken_link";
  const headResult = await safeOutboundFetch(target.url, {
    method: "HEAD",
    timeoutMs: AUDIT_TIMEOUT_MS,
    maxRedirects: 3,
    fetchImpl,
  });

  if (!headResult.ok) {
    if (headResult.reason === "blocked_url") {
      return {
        issue: {
          type: "review_link",
          statusCode: headResult.status ?? null,
          detail: headResult.message,
        },
      };
    }
    return {
      issue: {
        type: brokenType,
        statusCode: headResult.status ?? null,
        detail: headResult.message,
      },
    };
  }

  let finalStatus = headResult.status;

  if (finalStatus === 405 || finalStatus === 501 || finalStatus === 403) {
    const getResult = await safeOutboundFetch(target.url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      timeoutMs: AUDIT_TIMEOUT_MS,
      maxRedirects: 3,
      maxBytes: AUDIT_FALLBACK_MAX_BYTES,
      fetchImpl,
    });

    if (!getResult.ok) {
      // 目标站点可能忽略 Range 并返回 >16KB 的 2xx 正文，视作可达避免误报
      if (
        getResult.reason === "body_too_large"
        && getResult.status !== undefined
        && getResult.status >= 200
        && getResult.status < 300
      ) {
        return {};
      }
      if (getResult.reason === "blocked_url") {
        return {
          issue: {
            type: "review_link",
            statusCode: getResult.status ?? null,
            detail: getResult.message,
          },
        };
      }
      return {
        issue: {
          type: brokenType,
          statusCode: getResult.status ?? null,
          detail: getResult.message,
        },
      };
    }
    finalStatus = getResult.status;
  }

  if (finalStatus >= 200 && finalStatus < 400) {
    return {};
  }

  if (finalStatus === 403 || finalStatus === 429) {
    return {
      issue: {
        type: "review_link",
        statusCode: finalStatus,
        detail: finalStatus === 429
          ? "目标站点限流（HTTP 429），需人工复核"
          : "目标站点拒绝自动探测（HTTP 403），需人工复核",
      },
    };
  }

  return {
    issue: {
      type: brokenType,
      statusCode: finalStatus,
      detail: `HTTP ${finalStatus}`,
    },
  };
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) break;
        await worker(items[index]);
      }
    }),
  );
}

export async function runContentAudit(
  db: IDatabase,
  options: {
    trigger: AuditTrigger;
    staleDays?: number;
    now?: number;
    fetchImpl?: typeof fetch;
    keepLatest?: number;
  },
): Promise<AuditRunWithIssues> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const staleDays = Number.isFinite(options.staleDays) && (options.staleDays ?? 0) >= 1
    ? Math.min(3650, Math.floor(options.staleDays!))
    : DEFAULT_STALE_DAYS;
  const now = options.now ?? startedMs;

  const [allPosts, rawIgnoreDomains] = await Promise.all([
    db.getAllPosts(),
    db.getSetting(AUDIT_IGNORE_DOMAINS_KEY),
  ]);

  const publishedPosts = allPosts.filter((post) => post.published);
  const ignoredDomains = parseIgnoredAuditDomains(rawIgnoreDomains);
  const knownSlugs = new Set(publishedPosts.map((post) => post.slug));

  const issues: CreateAuditIssueInput[] = collectStaticPostAuditIssues(publishedPosts, {
    staleDays,
    now,
    knownSlugs,
  });

  const urlMap = new Map<string, ProbeTarget>();
  for (const post of publishedPosts) {
    const extracted = extractAuditUrls(post.content || "");
    const ref = { slug: post.slug, title: post.title };

    for (const img of extracted.images) {
      const normalized = normalizeCandidateUrl(img.url);
      if (!normalized || isAuditDomainIgnored(normalized, ignoredDomains)) continue;
      addProbeRef(urlMap, normalized, "image", ref);
    }

    for (const link of extracted.links) {
      const normalized = normalizeCandidateUrl(link);
      if (!normalized || isAuditDomainIgnored(normalized, ignoredDomains)) continue;
      addProbeRef(urlMap, normalized, "link", ref);
    }
  }

  const safeTargets: ProbeTarget[] = [];
  for (const target of urlMap.values()) {
    if (!isSafeOutboundHttpsUrl(target.url)) {
      const isPlainHttp = target.url.toLowerCase().startsWith("http://");
      for (const ref of target.refs) {
        issues.push({
          type: "review_link",
          postSlug: ref.slug,
          postTitle: ref.title,
          target: target.url,
          statusCode: null,
          detail: isPlainHttp
            ? "使用明文 HTTP 链接，已跳过自动探测，建议升级 HTTPS"
            : "目标地址未通过 HTTPS / SSRF 安全校验，已跳过自动探测",
        });
      }
      continue;
    }
    safeTargets.push(target);
  }

  const truncatedUrls = Math.max(0, safeTargets.length - MAX_AUDIT_URLS);
  const probeTargets = safeTargets.slice(0, MAX_AUDIT_URLS);

  await runWithConcurrency(probeTargets, AUDIT_CONCURRENCY, async (target) => {
    const outcome = await probeUrl(target, options.fetchImpl);
    if (!outcome.issue) return;
    for (const ref of target.refs) {
      issues.push({
        type: outcome.issue.type,
        postSlug: ref.slug,
        postTitle: ref.title,
        target: target.url,
        statusCode: outcome.issue.statusCode,
        detail: outcome.issue.detail,
      });
    }
  });

  let brokenCount = 0;
  let reviewCount = 0;
  let staleCount = 0;
  let brokenWikilinks = 0;
  let missingExcerpt = 0;
  let missingImageAlt = 0;
  let stalePosts = 0;

  for (const issue of issues) {
    if (issue.type === "broken_link" || issue.type === "broken_image" || issue.type === "broken_wikilink") {
      brokenCount += 1;
      if (issue.type === "broken_wikilink") brokenWikilinks += 1;
    } else if (issue.type === "review_link") {
      reviewCount += 1;
    } else {
      staleCount += 1;
      if (issue.type === "stale_post") stalePosts += 1;
      if (issue.type === "missing_excerpt") missingExcerpt += 1;
      if (issue.type === "missing_image_alt") missingImageAlt += 1;
    }
  }

  const finishedMs = Date.now();
  const summaryJson = JSON.stringify({
    truncatedUrls,
    ignoredDomainCount: ignoredDomains.length,
    staleDays,
    durationMs: Math.max(0, finishedMs - startedMs),
    uniqueUrlsDiscovered: urlMap.size,
    totalSafeUrls: safeTargets.length,
    brokenWikilinks,
    missingExcerpt,
    missingImageAlt,
    stalePosts,
  });

  const run = await db.createAuditRun({
    trigger: options.trigger,
    status: "completed",
    totalPosts: publishedPosts.length,
    checkedUrls: probeTargets.length,
    brokenCount,
    reviewCount,
    staleCount,
    summaryJson,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    issues,
    keepLatest: options.keepLatest ?? 10,
  });

  const hydrated = await db.getAuditRunWithIssues(run.id);
  return hydrated ?? { run, issues: [] };
}
