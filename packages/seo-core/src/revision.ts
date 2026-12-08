/* ═══════════════════════════════════════════════════════════════════
   文章修订对比 —— 纯函数，无运行时依赖，可单测。
   供前台「修订历史」把两个版本的 Markdown 按段落对比。
   内容源是作者自己的 Markdown（可能经多平台导入），因此输出只有
   结构化数据，不产生任何 HTML。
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
  /** true 表示改动范围过大，没有逐段细分，而是整块按「先删后增」呈现 */
  truncated: boolean;
};

/**
 * 剥离公共前后缀后，中间部分任一侧超过这个段落数就不再逐段细分。
 *
 * 逐段对齐用的是完整的 LCS 长度表，大小为 (n+1)·(m+1) 个 32 位整数。
 * 取 2500 时最坏约 25 MB，留足余量地低于 Workers 隔离实例 128 MB 的内存预算；
 * 正常修订在剥离前后缀之后中间只剩几段到几十段，远到不了这里。
 * 超过上限的请求仍然有结果（整块替换并标记 truncated），而不是内存超限失败。
 */
export const MAX_DIFF_MIDDLE_BLOCKS = 2500;

/**
 * 把 Markdown 切成对比单元。
 * 围栏代码块（``` / ~~~）整体作为一个单元，避免块内的空行把一段代码拆散；
 * 其余按空行分段。只去掉块边界的空行，**保留正文缩进**——缩进承载 Markdown
 * 语义（如 4 空格缩进是代码块），对块整体 trim 会把「缩进代码块 → 普通段落」
 * 这类语义改动抹成未变更。
 */
export function splitMarkdownBlocks(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;

  const flush = () => {
    while (current.length > 0 && current[0].trim() === "") current.shift();
    while (current.length > 0 && current[current.length - 1].trim() === "") current.pop();
    const text = current.join("\n");
    if (text) blocks.push(text);
    current = [];
  };

  for (const line of lines) {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      current.push(line);
      // 闭合围栏：同字符、不短于开围栏，且标记后只能是空白（CommonMark）
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && line.slice(marker[0].length).trim() === "") {
        fence = null;
      }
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
 * 段落对比，把差异整理成可渲染的变更列表。
 *
 * 先剥离公共前缀与公共后缀——修订通常只动文章的一小部分，这一步之后中间部分往往
 * 只剩几段；再对中间部分求最长公共子序列。改写的段落按"先删后增"呈现，不猜测作者意图。
 */
export function diffMarkdown(oldMarkdown: string, newMarkdown: string): RevisionDiff {
  const oldBlocks = splitMarkdownBlocks(oldMarkdown);
  const newBlocks = splitMarkdownBlocks(newMarkdown);

  // 1) 公共前缀
  let start = 0;
  const commonLimit = Math.min(oldBlocks.length, newBlocks.length);
  while (start < commonLimit && oldBlocks[start] === newBlocks[start]) start += 1;

  // 2) 公共后缀（不与前缀重叠）
  let oldEnd = oldBlocks.length;
  let newEnd = newBlocks.length;
  while (oldEnd > start && newEnd > start && oldBlocks[oldEnd - 1] === newBlocks[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const oldMiddle = oldBlocks.slice(start, oldEnd);
  const newMiddle = newBlocks.slice(start, newEnd);

  const changes: RevisionChange[] = [];
  for (let k = 0; k < start; k += 1) {
    changes.push({ kind: "unchanged", oldIndex: k, newIndex: k, text: oldBlocks[k] });
  }

  // 3) 中间部分：一段连续的改动先暂存，遇到下一段未变更内容时统一输出，先删后增
  let truncated = false;
  const removed: number[] = [];
  const added: number[] = [];
  const flushPending = () => {
    for (const index of removed) {
      changes.push({ kind: "removed", oldIndex: start + index, newIndex: null, text: oldMiddle[index] });
    }
    for (const index of added) {
      changes.push({ kind: "added", oldIndex: null, newIndex: start + index, text: newMiddle[index] });
    }
    removed.length = 0;
    added.length = 0;
  };

  if (oldMiddle.length > MAX_DIFF_MIDDLE_BLOCKS || newMiddle.length > MAX_DIFF_MIDDLE_BLOCKS) {
    truncated = true;
    for (let k = 0; k < oldMiddle.length; k += 1) removed.push(k);
    for (let k = 0; k < newMiddle.length; k += 1) added.push(k);
    flushPending();
  } else {
    const n = oldMiddle.length;
    const m = newMiddle.length;
    const table = new Uint32Array((n + 1) * (m + 1));
    const at = (i: number, j: number) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[at(i, j)] = oldMiddle[i] === newMiddle[j]
          ? table[at(i + 1, j + 1)] + 1
          : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (oldMiddle[i] === newMiddle[j]) {
        flushPending();
        changes.push({ kind: "unchanged", oldIndex: start + i, newIndex: start + j, text: oldMiddle[i] });
        i += 1;
        j += 1;
      } else if (table[at(i + 1, j)] >= table[at(i, j + 1)]) {
        removed.push(i);
        i += 1;
      } else {
        added.push(j);
        j += 1;
      }
    }
    while (i < n) removed.push(i++);
    while (j < m) added.push(j++);
    flushPending();
  }

  for (let k = 0; k < oldBlocks.length - oldEnd; k += 1) {
    changes.push({ kind: "unchanged", oldIndex: oldEnd + k, newIndex: newEnd + k, text: oldBlocks[oldEnd + k] });
  }

  const count = (kind: RevisionChangeKind) => changes.filter((c) => c.kind === kind).length;
  return { changes, added: count("added"), removed: count("removed"), unchanged: count("unchanged"), truncated };
}

/** 字数统计：中日韩字符按 1 计，其余按空白分词；与 seo-core 的阅读时长口径保持一致 */
export function countContentChars(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const words = (text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
  return cjk + words;
}

/**
 * 正文净变化（新增字数 − 删除字数），用于在版本列表里标出这一版是扩写还是精简。
 *
 * 未改动段落在两侧字符数完全相抵，所以净值恒等于全文直接做差——
 * 不需要段落对齐，也就不为列表端点构建任何 LCS 矩阵（51 份快照就是 50 对比较）。
 * 被丢弃的空行不含中日韩字符或拉丁词，不影响字数口径。
 */
export function netContentDelta(oldMarkdown: string, newMarkdown: string): number {
  return countContentChars(newMarkdown) - countContentChars(oldMarkdown);
}
