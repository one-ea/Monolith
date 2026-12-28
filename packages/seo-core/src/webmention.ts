/* ═══════════════════════════════════════════════════════════════════
   IndieWeb Webmention Helpers（零 DOM、零 Node 依赖、线性扫描）
   服务对象：P2.5 Webmention —— 端点发现（Link 头 / HTML）、反向链接校验、
   来源纯文本元数据提取与本站目标文章 slug 解析。
   ═══════════════════════════════════════════════════════════════════ */

export interface WebmentionMetadata {
  sourceTitle: string;
  authorName: string;
  excerpt: string;
}

function stripHtmlComments(html: string): string {
  let out = "";
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf("<!--", cursor);
    if (start === -1) {
      out += html.slice(cursor);
      break;
    }
    out += html.slice(cursor, start);
    const end = html.indexOf("-->", start + 4);
    if (end === -1) break;
    cursor = end + 3;
  }
  return out;
}

const HTML_NAMED_ENTITIES = new Map<string, string>([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
]);

function decodeHtmlEntities(raw: string): string {
  // 单遍解码，杜绝 &amp;lt; / &amp;#39; 等二次反转义
  return raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return HTML_NAMED_ENTITIES.get(entity.toLowerCase()) ?? match;
  });
}

function stripTagsToText(raw: string): string {
  let out = "";
  let inTag = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "<") {
      inTag = true;
      continue;
    }
    if (ch === ">") {
      if (inTag) {
        inTag = false;
        out += " ";
      }
      continue;
    }
    if (!inTag) out += ch;
  }
  return decodeHtmlEntities(out).replace(/\s+/g, " ").trim();
}

function parseTagAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = attrText.length;

  while (i < len) {
    while (i < len && /\s/.test(attrText[i])) i += 1;
    if (i >= len || attrText[i] === "/") break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(attrText[i])) i += 1;
    const name = attrText.slice(nameStart, i).toLowerCase();
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && /\s/.test(attrText[i])) i += 1;
    if (attrText[i] !== "=") {
      attrs[name] = "";
      continue;
    }
    i += 1;
    while (i < len && /\s/.test(attrText[i])) i += 1;

    let value = "";
    const quote = attrText[i];
    if (quote === '"' || quote === "'") {
      i += 1;
      const valStart = i;
      const closeIdx = attrText.indexOf(quote, valStart);
      if (closeIdx === -1) {
        value = attrText.slice(valStart);
        i = len;
      } else {
        value = attrText.slice(valStart, closeIdx);
        i = closeIdx + 1;
      }
    } else {
      const valStart = i;
      while (i < len && !/[\s>]/.test(attrText[i])) i += 1;
      value = attrText.slice(valStart, i);
    }

    if (!(name in attrs)) {
      attrs[name] = decodeHtmlEntities(value).trim();
    }
  }

  return attrs;
}

function scanHtmlTags(
  html: string,
  onTag: (tagName: string, attrs: Record<string, string>, closeIndex: number) => boolean | void,
): void {
  const clean = stripHtmlComments(html);
  let i = 0;
  while (i < clean.length) {
    const open = clean.indexOf("<", i);
    if (open === -1) break;
    if (clean[open + 1] === "/" || clean[open + 1] === "!") {
      i = open + 2;
      continue;
    }

    let nameEnd = open + 1;
    while (nameEnd < clean.length && /[a-zA-Z0-9-]/.test(clean[nameEnd])) nameEnd += 1;
    const tagName = clean.slice(open + 1, nameEnd).toLowerCase();
    if (!tagName) {
      i = open + 1;
      continue;
    }

    let close = nameEnd;
    let quote: string | null = null;
    while (close < clean.length) {
      const ch = clean[close];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      close += 1;
    }
    if (close >= clean.length) break;

    const attrText = clean.slice(nameEnd, close);
    const shouldStop = onTag(tagName, parseTagAttributes(attrText), close);
    if (shouldStop) return;
    i = close + 1;
  }
}

function hasRelToken(relValue: string | undefined, token: string): boolean {
  if (!relValue) return false;
  return relValue
    .toLowerCase()
    .split(/\s+/)
    .includes(token.toLowerCase());
}

function resolveHttpUrl(rawHref: string, baseUrl: string): string | null {
  try {
    const parsed = new URL(rawHref, baseUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeComparableUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    parsed.hash = "";
    if (parsed.pathname.length > 1) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, "");
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** 从 Link 响应头解析首个 rel="webmention" 端点 */
function parseLinkHeaderEndpoint(linkHeader: string, baseUrl: string): string | null {
  let cursor = 0;
  while (cursor < linkHeader.length) {
    const lt = linkHeader.indexOf("<", cursor);
    if (lt === -1) break;
    const gt = linkHeader.indexOf(">", lt + 1);
    if (gt === -1) break;
    const rawUrl = linkHeader.slice(lt + 1, gt).trim();

    let nextLt = linkHeader.indexOf("<", gt + 1);
    if (nextLt === -1) nextLt = linkHeader.length;
    const paramsSection = linkHeader.slice(gt + 1, nextLt);

    const paramParts = paramsSection.split(";");
    for (const part of paramParts) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const key = part.slice(0, eq).trim().toLowerCase();
      if (key !== "rel") continue;
      let val = part.slice(eq + 1).trim();
      const comma = val.indexOf(",");
      if (comma !== -1 && !val.startsWith('"')) val = val.slice(0, comma).trim();
      if (val.startsWith('"') && val.length >= 2) {
        const endQuote = val.indexOf('"', 1);
        val = endQuote === -1 ? val.slice(1) : val.slice(1, endQuote);
      }
      if (hasRelToken(val, "webmention")) {
        const resolved = resolveHttpUrl(rawUrl, baseUrl);
        if (resolved) return resolved;
      }
    }

    cursor = nextLt;
  }
  return null;
}

/**
 * 按 W3C Webmention §3.1.2 发现目标页面的 Webmention 接收端点。
 * 优先级：HTTP Link 头 > 文档顺序首个 `<link>` / `<a>`（跳过 HTML 注释）。
 */
export function parseWebmentionEndpoint(input: {
  linkHeader?: string | null;
  html?: string | null;
  baseUrl: string;
}): string | null {
  if (input.linkHeader) {
    const fromHeader = parseLinkHeaderEndpoint(input.linkHeader, input.baseUrl);
    if (fromHeader) return fromHeader;
  }

  if (!input.html) return null;
  let found: string | null = null;
  scanHtmlTags(input.html, (tagName, attrs) => {
    if (tagName !== "link" && tagName !== "a") return;
    if (!hasRelToken(attrs.rel, "webmention")) return;
    if (!("href" in attrs)) return;
    // W3C 允许 href="" 表示当前页面本身作为端点
    const rawHref = attrs.href;
    const resolved = resolveHttpUrl(rawHref, input.baseUrl);
    if (resolved) {
      found = resolved;
      return true;
    }
  });
  return found;
}

/**
 * 校验来源 HTML 中是否真实包含指向 targetUrl 的 `<a href>` / `<link href>` 引用。
 */
export function verifySourceLinksTarget(html: string, targetUrl: string): boolean {
  const normalizedTarget = normalizeComparableUrl(targetUrl);
  if (!normalizedTarget || !html) return false;

  let matched = false;
  scanHtmlTags(html, (tagName, attrs) => {
    if (tagName !== "a" && tagName !== "link") return;
    const href = attrs.href;
    if (!href) return;
    const normalizedHref = normalizeComparableUrl(href);
    if (normalizedHref && normalizedHref === normalizedTarget) {
      matched = true;
      return true;
    }
  });
  return matched;
}

/**
 * 提取来源页面的纯文本标题、作者与摘要（严格剥离标签并限制长度）。
 */
export function extractWebmentionMetadata(html: string, sourceUrl: string): WebmentionMetadata {
  const clean = stripHtmlComments(html || "");
  let titleText = "";
  let ogTitle = "";
  let authorName = "";
  let ogSiteName = "";
  let description = "";
  let ogDescription = "";

  const lower = clean.toLowerCase();
  const titleOpen = lower.indexOf("<title");
  if (titleOpen !== -1) {
    const titleContentStart = clean.indexOf(">", titleOpen);
    const titleClose = lower.indexOf("</title>", titleContentStart);
    if (titleContentStart !== -1 && titleClose !== -1) {
      titleText = stripTagsToText(clean.slice(titleContentStart + 1, titleClose));
    }
  }

  scanHtmlTags(clean, (tagName, attrs) => {
    if (tagName !== "meta") return;
    const content = attrs.content ? stripTagsToText(attrs.content) : "";
    if (!content) return;
    const name = (attrs.name || "").toLowerCase();
    const property = (attrs.property || "").toLowerCase();

    if (property === "og:title" && !ogTitle) ogTitle = content;
    else if (name === "author" && !authorName) authorName = content;
    else if (property === "og:site_name" && !ogSiteName) ogSiteName = content;
    else if (name === "description" && !description) description = content;
    else if (property === "og:description" && !ogDescription) ogDescription = content;
  });

  let fallbackHost = "";
  try {
    fallbackHost = new URL(sourceUrl).hostname;
  } catch {
    fallbackHost = "";
  }

  return {
    sourceTitle: (titleText || ogTitle || fallbackHost).slice(0, 140),
    authorName: (authorName || ogSiteName || fallbackHost).slice(0, 80),
    excerpt: (description || ogDescription).slice(0, 240),
  };
}

/**
 * 校验目标 URL 是否指向本站 `/posts/<slug>` 并返回解码后的 slug。
 */
export function extractTargetPostSlug(targetUrl: string, siteOrigin: string): string | null {
  let target: URL;
  let origin: URL;
  try {
    target = new URL(targetUrl);
    origin = new URL(siteOrigin);
  } catch {
    return null;
  }

  if (target.protocol !== "https:" && target.protocol !== "http:") return null;
  if (target.origin !== origin.origin) return null;

  const trimmedPath = target.pathname.replace(/\/+$/, "");
  if (!trimmedPath.startsWith("/posts/")) return null;
  const rawSegment = trimmedPath.slice("/posts/".length);
  if (!rawSegment || rawSegment.includes("/")) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSegment).trim();
  } catch {
    return null;
  }
  if (!decoded || decoded.length > 160 || decoded.includes("..") || decoded.includes("\\")) {
    return null;
  }
  return decoded;
}
