/* ═══════════════════════════════════════════════════════════════════
   Zero-dependency RSS 2.0 / Atom 1.0 Feed Parser（Workers 安全）
   仅使用受控线性字符串扫描与安全实体解码：
     - 不解析外部 DTD / 实体（天然 immune to XXE / Billion Laughs）
     - 剥离全部 HTML 标签，输出纯文本短摘要
     - 链接仅接受 http:// 或 https://
   ═══════════════════════════════════════════════════════════════════ */

export interface ParsedFeedItem {
  guid: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
}

const DEFAULT_MAX_ITEMS = 10;
const MAX_TITLE_LENGTH = 160;
const MAX_SUMMARY_LENGTH = 240;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripTagsToPlainText(raw: string, maxLen: number): string {
  // 去掉 script/style 内容与全部标签，避免任何危险片段残留
  const decoded = decodeXmlEntities(raw);
  let cleaned = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  let prev = "";
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(/<[^>]*>/g, " ");
  }
  const normalized = cleaned.replace(/\s+/g, " ").trim();
  const chars = Array.from(normalized);
  if (chars.length <= maxLen) return normalized;
  return `${chars.slice(0, maxLen).join("").trimEnd()}…`;
}

function extractBlocks(xml: string, tagName: string): string[] {
  const blocks: string[] = [];
  const lower = xml.toLowerCase();
  const openToken = `<${tagName.toLowerCase()}`;
  const closeToken = `</${tagName.toLowerCase()}>`;
  let cursor = 0;

  while (cursor < xml.length) {
    const start = lower.indexOf(openToken, cursor);
    if (start === -1) break;
    const afterName = lower[start + openToken.length];
    if (afterName !== ">" && afterName !== " " && afterName !== "\t" && afterName !== "\r" && afterName !== "\n") {
      cursor = start + openToken.length;
      continue;
    }
    const openEnd = xml.indexOf(">", start);
    if (openEnd === -1) break;
    if (xml[openEnd - 1] === "/") {
      cursor = openEnd + 1;
      continue;
    }
    const closeStart = lower.indexOf(closeToken, openEnd + 1);
    if (closeStart === -1) break;
    blocks.push(xml.slice(openEnd + 1, closeStart));
    cursor = closeStart + closeToken.length;
  }

  return blocks;
}

function extractFirstTagText(block: string, tagNames: readonly string[]): string {
  for (const tag of tagNames) {
    const parts = extractBlocks(block, tag);
    if (parts.length > 0) return parts[0];
  }
  return "";
}

function extractAtomLink(block: string): string {
  const lower = block.toLowerCase();
  let cursor = 0;
  let fallback = "";
  while (cursor < block.length) {
    const start = lower.indexOf("<link", cursor);
    if (start === -1) break;
    const end = block.indexOf(">", start);
    if (end === -1) break;
    const tag = block.slice(start, end + 1);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (hrefMatch) {
      const relMatch = tag.match(/\brel\s*=\s*["']([^"']+)["']/i);
      const href = decodeXmlEntities(hrefMatch[1]).trim();
      if (!relMatch || relMatch[1].toLowerCase() === "alternate") {
        return href;
      }
      if (!fallback) fallback = href;
    }
    cursor = end + 1;
  }
  return fallback;
}

function sanitizeHttpUrl(raw: string): string {
  const decoded = decodeXmlEntities(raw).trim();
  if (!decoded) return "";
  try {
    const parsed = new URL(decoded);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function normalizeDateIso(raw: string): string {
  const text = decodeXmlEntities(raw).trim();
  if (!text) return new Date().toISOString();
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export function parseFriendFeedXml(
  xml: string,
  maxItems = DEFAULT_MAX_ITEMS,
): ParsedFeedItem[] {
  const source = (xml || "").trim();
  if (!source) return [];

  const isAtom = /<feed[\s>]/i.test(source);
  const rawEntries = isAtom ? extractBlocks(source, "entry") : extractBlocks(source, "item");
  const items: ParsedFeedItem[] = [];
  const seenGuids = new Set<string>();

  for (const entry of rawEntries) {
    if (items.length >= maxItems) break;

    const rawUrl = isAtom
      ? extractAtomLink(entry)
      : extractFirstTagText(entry, ["link"]);
    const url = sanitizeHttpUrl(rawUrl);
    if (!url) continue;

    const rawTitle = extractFirstTagText(entry, ["title"]);
    const title = stripTagsToPlainText(rawTitle, MAX_TITLE_LENGTH) || url;

    const rawGuid = isAtom
      ? extractFirstTagText(entry, ["id"])
      : extractFirstTagText(entry, ["guid", "link"]);
    const guid = (stripTagsToPlainText(rawGuid, 240) || url).slice(0, 240);
    if (seenGuids.has(guid)) continue;
    seenGuids.add(guid);

    const rawSummary = isAtom
      ? extractFirstTagText(entry, ["summary", "content"])
      : extractFirstTagText(entry, ["description", "content:encoded"]);
    const summary = stripTagsToPlainText(rawSummary, MAX_SUMMARY_LENGTH);

    const rawDate = isAtom
      ? extractFirstTagText(entry, ["published", "updated"])
      : extractFirstTagText(entry, ["pubDate", "dc:date", "updated"]);
    const publishedAt = normalizeDateIso(rawDate);

    items.push({ guid, title, url, summary, publishedAt });
  }

  return items;
}
