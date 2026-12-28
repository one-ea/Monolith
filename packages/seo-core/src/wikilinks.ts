/* ═══════════════════════════════════════════════════════════════════
   Wikilinks & Knowledge Graph Helpers（零依赖纯函数）
   解析 `[[slug]]` 与 `[[slug|自定义文字]]` 双向链接，自动跳过围栏代码块与行内代码。
   ═══════════════════════════════════════════════════════════════════ */

export interface WikilinkRef {
  slug: string;
  label?: string;
  raw: string;
}

export interface LinkGraphNode {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  createdAt: string;
  inDegree: number;
  outDegree: number;
}

export interface LinkGraphEdge {
  source: string;
  target: string;
}

export interface LinkGraphPayload {
  nodes: LinkGraphNode[];
  edges: LinkGraphEdge[];
}

export interface LinkGraphSourcePost {
  slug: string;
  title: string;
  excerpt?: string | null;
  category?: string | null;
  tags?: string[] | null;
  content: string;
  createdAt: string;
}

function isValidWikilinkSlug(slug: string): boolean {
  if (!slug || slug.length > 160) return false;
  if (/[\s<>[\]|\\]/.test(slug)) return false;
  if (slug.includes("..")) return false;
  return true;
}

/** 扫描非代码片段内的 `[[slug]]` / `[[slug|label]]` */
function scanTextIgnoringCode(
  markdown: string,
  onPlainSegment: (segment: string) => string,
): string {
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
      } else if (activeFence.marker === marker && length >= activeFence.length && /^(`+|~+)\s*$/.test(trimmed)) {
        activeFence = null;
      }
      output.push(line);
      continue;
    }

    if (activeFence) {
      output.push(line);
      continue;
    }

    // 线性切分行内代码（`...` / ``...``）
    let result = "";
    let i = 0;
    let plainStart = 0;
    while (i < line.length) {
      if (line[i] === "`") {
        let tickEnd = i;
        while (tickEnd < line.length && line[tickEnd] === "`") tickEnd++;
        const tickCount = tickEnd - i;
        const closing = line.indexOf("`".repeat(tickCount), tickEnd);
        if (closing !== -1) {
          if (i > plainStart) result += onPlainSegment(line.slice(plainStart, i));
          result += line.slice(i, closing + tickCount);
          i = closing + tickCount;
          plainStart = i;
          continue;
        }
        i = tickEnd;
        continue;
      }
      i += 1;
    }
    if (plainStart < line.length) result += onPlainSegment(line.slice(plainStart));
    output.push(result);
  }

  return output.join("\n");
}

function parseWikilinkInner(inner: string): { slug: string; label?: string } | null {
  const pipeIndex = inner.indexOf("|");
  const slug = (pipeIndex === -1 ? inner : inner.slice(0, pipeIndex)).trim();
  if (!isValidWikilinkSlug(slug)) return null;
  const label = pipeIndex === -1 ? undefined : inner.slice(pipeIndex + 1).trim() || undefined;
  return { slug, label };
}

function transformPlainWikilinks(
  segment: string,
  replacer: (ref: WikilinkRef) => string,
): string {
  let out = "";
  let cursor = 0;
  while (cursor < segment.length) {
    const start = segment.indexOf("[[", cursor);
    if (start === -1) {
      out += segment.slice(cursor);
      break;
    }
    const end = segment.indexOf("]]", start + 2);
    if (end === -1) {
      out += segment.slice(cursor);
      break;
    }
    out += segment.slice(cursor, start);
    const inner = segment.slice(start + 2, end);
    const raw = segment.slice(start, end + 2);
    const parsed = parseWikilinkInner(inner);
    out += parsed ? replacer({ ...parsed, raw }) : raw;
    cursor = end + 2;
  }
  return out;
}

export function extractWikilinks(markdown: string): WikilinkRef[] {
  const refs: WikilinkRef[] = [];
  const seen = new Set<string>();
  scanTextIgnoringCode(markdown, (segment) => {
    transformPlainWikilinks(segment, (ref) => {
      if (!seen.has(ref.slug)) {
        seen.add(ref.slug);
        refs.push(ref);
      }
      return ref.raw;
    });
    return segment;
  });
  return refs;
}

/**
 * 将正文中的 `[[slug]]` / `[[slug|label]]` 转为标准 Markdown 链接（仅供客户端渲染前预处理）。
 * 跳过围栏代码块与行内代码；titleMap 缺失的 slug 不转换或保留原样。
 */
export function expandWikilinksToMarkdown(
  markdown: string,
  resolver?: (slug: string) => string | null | undefined,
): string {
  return scanTextIgnoringCode(markdown, (segment) =>
    transformPlainWikilinks(segment, (ref) => {
      const resolvedTitle = resolver ? resolver(ref.slug) : ref.slug;
      if (resolvedTitle === null) return ref.raw;
      const display = (ref.label || resolvedTitle || ref.slug).replace(/[[\]]/g, "");
      const href = `/posts/${encodeURIComponent(ref.slug)}`;
      return `[${display}](${href} "内部引用：${ref.slug}")`;
    }),
  );
}

/**
 * 基于已过滤访问锁的公开文章集合构建知识图谱节点与有向边。
 * 任何指向不存在或受锁文章（不在 posts 集合内）的 wikilink 都会被安全丢弃。
 */
export function buildPublicLinkGraph(posts: readonly LinkGraphSourcePost[]): LinkGraphPayload {
  const nodeMap = new Map<string, LinkGraphNode>();
  for (const post of posts) {
    if (!post.slug || nodeMap.has(post.slug)) continue;
    nodeMap.set(post.slug, {
      slug: post.slug,
      title: post.title,
      excerpt: (post.excerpt || "").trim(),
      category: (post.category || "").trim(),
      tags: Array.isArray(post.tags) ? post.tags : [],
      createdAt: post.createdAt,
      inDegree: 0,
      outDegree: 0,
    });
  }

  const edgeKeys = new Set<string>();
  const edges: LinkGraphEdge[] = [];

  for (const post of posts) {
    if (!nodeMap.has(post.slug)) continue;
    const refs = extractWikilinks(post.content || "");
    for (const ref of refs) {
      if (ref.slug === post.slug) continue;
      if (!nodeMap.has(ref.slug)) continue;
      const edgeKey = `${post.slug}\0${ref.slug}`;
      if (edgeKeys.has(edgeKey)) continue;
      edgeKeys.add(edgeKey);
      edges.push({ source: post.slug, target: ref.slug });
      nodeMap.get(post.slug)!.outDegree += 1;
      nodeMap.get(ref.slug)!.inDegree += 1;
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}
