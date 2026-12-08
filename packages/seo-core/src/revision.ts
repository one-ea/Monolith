/* ═══════════════════════════════════════════════════════════════════
   文章修订对比 —— 纯函数，无运行时依赖，可单测。
   供前台「修订历史」把两个版本的 Markdown 按段落对比，供 SEO 面板把
   正文压成可读摘要。内容源是作者自己的 Markdown（可能经多平台导入），
   因此输出只有结构化数据，不产生任何 HTML。
   ═══════════════════════════════════════════════════════════════════ */

export type RevisionChangeKind = "added" | "removed" | "unchanged";

export type RevisionChange = {
  kind: RevisionChangeKind;
  /** 旧版本中的段落序号（从 0 起）；新增段落为 null */
  oldIndex: number | null;
  /** 新版本中的段落序号（从 0 起）；删除段落为 null */
  newIndex: number | null;
  text: string;
};

export type RevisionDiff = {
  changes: RevisionChange[];
  added: number;
  removed: number;
  unchanged: number;
};

/**
 * 把 Markdown 切成对比单元。
 * 围栏代码块（``` / ~~~）整体作为一个单元，避免块内的空行把一段代码拆散；
 * 其余按空行分段，并去掉首尾空白。Frontmatter 不做特殊处理：它同样按段落参与对比。
 */
export function splitMarkdownBlocks(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;

  const flush = () => {
    const text = current.join("\n").trim();
    if (text) blocks.push(text);
    current = [];
  };

  for (const line of lines) {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      current.push(line);
      // 结束标记必须与开标记同字符且不短于它
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (marker) {
      flush();
      fence = marker[1];
      current.push(line);
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks;
}

/**
 * 基于 LCS 的段落对比，把差异整理成可渲染的变更列表。
 * 纯 Markdown 改动但语义未变（例如只改了一个标点）仍按"替换"呈现：旧段落删除、新段落新增。
 * 这是有意为之——修订历史应如实展示作者改了什么，而不是猜测意图。
 */
export function diffMarkdown(oldMarkdown: string, newMarkdown: string): RevisionDiff {
  const oldBlocks = splitMarkdownBlocks(oldMarkdown);
  const newBlocks = splitMarkdownBlocks(newMarkdown);

  // LCS 长度表；文章段落通常是几十到几百，O(n·m) 足够快
  const n = oldBlocks.length;
  const m = newBlocks.length;
  const table: Uint32Array = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[at(i, j)] = oldBlocks[i] === newBlocks[j]
        ? table[at(i + 1, j + 1)] + 1
        : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
    }
  }

  const changes: RevisionChange[] = [];
  // 一段连续的改动先暂存，遇到下一段未变更内容（或结尾）时统一输出：先全部删除、再全部新增
  const pendingRemoved: number[] = [];
  const pendingAdded: number[] = [];
  const flushPending = () => {
    for (const index of pendingRemoved) changes.push({ kind: "removed", oldIndex: index, newIndex: null, text: oldBlocks[index] });
    for (const index of pendingAdded) changes.push({ kind: "added", oldIndex: null, newIndex: index, text: newBlocks[index] });
    pendingRemoved.length = 0;
    pendingAdded.length = 0;
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldBlocks[i] === newBlocks[j]) {
      flushPending();
      changes.push({ kind: "unchanged", oldIndex: i, newIndex: j, text: oldBlocks[i] });
      i += 1;
      j += 1;
    } else if (table[at(i + 1, j)] >= table[at(i, j + 1)]) {
      pendingRemoved.push(i);
      i += 1;
    } else {
      pendingAdded.push(j);
      j += 1;
    }
  }
  while (i < n) pendingRemoved.push(i++);
  while (j < m) pendingAdded.push(j++);
  flushPending();

  const count = (kind: RevisionChangeKind) => changes.filter((c) => c.kind === kind).length;
  return { changes, added: count("added"), removed: count("removed"), unchanged: count("unchanged") };
}

/** 字数统计：中日韩字符按 1 计，其余按空白分词；与 seo-core 的阅读时长口径保持一致 */
export function countContentChars(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const words = (text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
  return cjk + words;
}

/** 正文净变化（新增字数 − 删除字数），用于在版本列表里标出这一版是扩写还是精简 */
export function netContentDelta(oldMarkdown: string, newMarkdown: string): number {
  const diff = diffMarkdown(oldMarkdown, newMarkdown);
  const size = (blocks: RevisionChange[]) => blocks.reduce((sum, c) => sum + countContentChars(c.text), 0);
  const added = size(diff.changes.filter((c) => c.kind === "added"));
  const removed = size(diff.changes.filter((c) => c.kind === "removed"));
  return added - removed;
}
