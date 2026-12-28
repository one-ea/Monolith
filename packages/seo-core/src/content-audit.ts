import { extractWikilinks } from "./wikilinks";

/* ═══════════════════════════════════════════════════════════════════
   Content Audit Helpers（零依赖纯函数）
   服务对象：P3.1「石碑风化报告」—— 线性提取外链/图片（跳过代码块与行内代码）、
   静态质量检查（旧文/缺摘要/缺 alt/断双链）以及忽略域名匹配。
   ═══════════════════════════════════════════════════════════════════ */

export type AuditIssueType =
  | "broken_link"
  | "broken_image"
  | "review_link"
  | "stale_post"
  | "missing_excerpt"
  | "missing_image_alt"
  | "broken_wikilink";

export interface ExtractedAuditImage {
  url: string;
  alt: string;
}

export interface ExtractedAuditUrls {
  links: string[];
  images: ExtractedAuditImage[];
}

export interface StaticAuditPostInput {
  slug: string;
  title: string;
  content: string;
  excerpt?: string | null;
  published: boolean;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export interface StaticAuditIssue {
  type: AuditIssueType;
  postSlug: string;
  postTitle: string;
  target: string;
  statusCode?: number | null;
  detail: string;
}

const MAX_IGNORED_DOMAINS = 100;
const MAX_EMPTY_ALT_PER_POST = 3;
const DAY_MS = 86_400_000;

function stripMarkdownCode(markdown: string): string {
  const lines = (markdown || "").replace(/\r\n?/g, "\n").split("\n");
  let activeFence: { marker: string; length: number } | null = null;
  const output: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      const length = fenceMatch[1].length;
      if (!activeFence) {
        activeFence = { marker, length };
      } else if (
        activeFence.marker === marker
        && length >= activeFence.length
        && /^(`+|~+)\s*$/.test(trimmed)
      ) {
        activeFence = null;
      }
      continue;
    }

    if (activeFence) continue;

    let result = "";
    let i = 0;
    let plainStart = 0;
    while (i < line.length) {
      if (line[i] === "`") {
        let tickEnd = i;
        while (tickEnd < line.length && line[tickEnd] === "`") tickEnd += 1;
        const tickCount = tickEnd - i;
        const closing = line.indexOf("`".repeat(tickCount), tickEnd);
        if (closing !== -1) {
          if (i > plainStart) result += line.slice(plainStart, i);
          result += " ";
          i = closing + tickCount;
          plainStart = i;
          continue;
        }
        i = tickEnd;
        continue;
      }
      i += 1;
    }
    if (plainStart < line.length) result += line.slice(plainStart);
    output.push(result);
  }

  return output.join("\n");
}

function normalizeLinkTarget(rawInsideParens: string): string {
  const trimmed = rawInsideParens.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("<")) {
    const closeAngle = trimmed.indexOf(">");
    if (closeAngle > 1) return trimmed.slice(1, closeAngle).trim();
  }

  let end = 0;
  while (end < trimmed.length && !/\s/.test(trimmed[end])) end += 1;
  return trimmed.slice(0, end).trim();
}

function readBalancedParens(text: string, openIndex: number): { content: string; endIndex: number } | null {
  if (text[openIndex] !== "(") return null;
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return { content: text.slice(openIndex + 1, i), endIndex: i };
      }
    }
  }
  return null;
}

function shouldSkipLinkScheme(url: string): boolean {
  const lower = url.toLowerCase();
  if (
    lower.startsWith("#")
    || lower.startsWith("data:")
    || lower.startsWith("mailto:")
    || lower.startsWith("tel:")
    || lower.startsWith("javascript:")
    || lower.startsWith("vbscript:")
  ) {
    return true;
  }
  // 单斜杠站内相对路径交由双链/路由体系管理，不作为外链探测
  if (lower.startsWith("/") && !lower.startsWith("//")) return true;
  return false;
}

/**
 * 线性提取 Markdown 中的外链与图片（跳过围栏代码块、行内代码、data: URI）。
 */
export function extractAuditUrls(markdown: string): ExtractedAuditUrls {
  const plain = stripMarkdownCode(markdown);
  const links: string[] = [];
  const images: ExtractedAuditImage[] = [];
  const seenLinks = new Set<string>();
  const seenImages = new Set<string>();

  let i = 0;
  while (i < plain.length) {
    const ch = plain[i];
    if (ch === "\\" && i + 1 < plain.length) {
      i += 2;
      continue;
    }

    if (ch === "!" && plain[i + 1] === "[") {
      const labelEnd = plain.indexOf("]", i + 2);
      if (labelEnd !== -1 && plain[labelEnd + 1] === "(") {
        const paren = readBalancedParens(plain, labelEnd + 1);
        if (paren) {
          const alt = plain.slice(i + 2, labelEnd).trim();
          const url = normalizeLinkTarget(paren.content);
          if (url && !url.toLowerCase().startsWith("data:") && !seenImages.has(url)) {
            seenImages.add(url);
            images.push({ url, alt });
          }
          i = paren.endIndex + 1;
          continue;
        }
      }
    }

    if (ch === "[") {
      const labelEnd = plain.indexOf("]", i + 1);
      if (labelEnd !== -1 && plain[labelEnd + 1] === "(") {
        const paren = readBalancedParens(plain, labelEnd + 1);
        if (paren) {
          const url = normalizeLinkTarget(paren.content);
          if (url && !shouldSkipLinkScheme(url) && !seenLinks.has(url)) {
            seenLinks.add(url);
            links.push(url);
          }
          i = paren.endIndex + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return { links, images };
}

function parseTimestampMs(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 解析并规范化忽略域名列表（上限 100 项，小写，去 `*.` 与尾部 `.`）。
 */
export function parseIgnoredAuditDomains(raw?: string | null): string[] {
  if (!raw) return [];
  const parts = raw.split(/[\r\n,;，；]+/);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    let cleaned = part.trim().toLowerCase();
    if (!cleaned) continue;
    if (cleaned.startsWith("*.")) cleaned = cleaned.slice(2);
    while (cleaned.endsWith(".")) cleaned = cleaned.slice(0, -1);
    if (!cleaned || cleaned.length > 253) continue;
    if (!/^[a-z0-9.-]+$/.test(cleaned)) continue;
    if (
      !cleaned.includes(".")
      || cleaned.startsWith(".")
      || cleaned.startsWith("-")
      || cleaned.endsWith("-")
      || cleaned.includes("..")
      || cleaned.split(".").some((label) => !label || label.startsWith("-") || label.endsWith("-"))
    ) {
      continue;
    }
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= MAX_IGNORED_DOMAINS) break;
  }

  return result;
}

export function isAuditDomainIgnored(url: string, ignoredDomains: readonly string[]): boolean {
  if (ignoredDomains.length === 0) return false;
  let hostname = "";
  try {
    const candidate = url.startsWith("//") ? `https:${url}` : url;
    hostname = new URL(candidate).hostname.toLowerCase();
  } catch {
    return false;
  }
  while (hostname.endsWith(".")) hostname = hostname.slice(0, -1);
  if (!hostname) return false;

  return ignoredDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

/**
 * 对已发布文章集合执行零网络静态体检：旧文、缺摘要、缺 alt（每篇最多 3 条）、断双链。
 */
export function collectStaticPostAuditIssues(
  posts: readonly StaticAuditPostInput[],
  options: {
    staleDays?: number;
    now?: number;
    knownSlugs?: ReadonlySet<string>;
  } = {},
): StaticAuditIssue[] {
  const staleDays = Number.isFinite(options.staleDays) && (options.staleDays ?? 0) > 0
    ? Math.floor(options.staleDays!)
    : 365;
  const now = options.now ?? Date.now();
  const publishedPosts = posts.filter((post) => post.published);
  const knownSlugs = options.knownSlugs ?? new Set(publishedPosts.map((post) => post.slug));
  const issues: StaticAuditIssue[] = [];

  for (const post of publishedPosts) {
    const updatedMs = parseTimestampMs(post.updatedAt) ?? parseTimestampMs(post.createdAt);
    if (updatedMs !== null) {
      const ageDays = Math.floor((now - updatedMs) / DAY_MS);
      if (ageDays >= staleDays) {
        issues.push({
          type: "stale_post",
          postSlug: post.slug,
          postTitle: post.title,
          target: post.slug,
          detail: `已 ${ageDays} 天未更新（阈值 ${staleDays} 天）`,
        });
      }
    }

    if (!(post.excerpt || "").trim()) {
      issues.push({
        type: "missing_excerpt",
        postSlug: post.slug,
        postTitle: post.title,
        target: post.slug,
        detail: "文章缺少摘要（excerpt），可能影响列表卡片与 SEO 描述",
      });
    }

    const { images } = extractAuditUrls(post.content || "");
    let emptyAltCount = 0;
    for (const img of images) {
      if (img.alt.trim()) continue;
      issues.push({
        type: "missing_image_alt",
        postSlug: post.slug,
        postTitle: post.title,
        target: img.url,
        detail: "图片缺少 alt 替代文本，建议补充语义描述",
      });
      emptyAltCount += 1;
      if (emptyAltCount >= MAX_EMPTY_ALT_PER_POST) break;
    }

    const wikilinks = extractWikilinks(post.content || "");
    for (const ref of wikilinks) {
      if (!knownSlugs.has(ref.slug)) {
        issues.push({
          type: "broken_wikilink",
          postSlug: post.slug,
          postTitle: post.title,
          target: ref.slug,
          detail: `内部双链 [[${ref.slug}]] 指向不存在或未发布的文章`,
        });
      }
    }
  }

  return issues;
}
