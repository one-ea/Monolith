import { describe, expect, it } from "vitest";
import { MAX_DIFF_MIDDLE_BLOCKS, diffMarkdown, splitMarkdownBlocks } from "./revision";

/* 修订对比：段落切分（围栏代码块不拆散）、前后缀剥离后的 LCS 差异、中间部分上限 */

describe("splitMarkdownBlocks", () => {
  it("按空行分段，块边界的空行被去掉", () => {
    expect(splitMarkdownBlocks("第一段\n\n\n第二段\n  \n")).toEqual(["第一段", "第二段"]);
  });

  it("保留正文缩进——缩进代码块与同文本的普通段落是不同的内容", () => {
    // 4 空格缩进是 Markdown 代码块；trim 会把它和普通段落抹成同一块
    expect(splitMarkdownBlocks("    return 1;")).toEqual(["    return 1;"]);
    expect(diffMarkdown("    return 1;", "return 1;")).toMatchObject({ added: 1, removed: 1, unchanged: 0 });
  });

  it("围栏代码块整体保留，块内空行不拆散", () => {
    const md = ["说明", "", "```ts", "const a = 1;", "", "const b = 2;", "```", "", "结尾"].join("\n");
    expect(splitMarkdownBlocks(md)).toEqual(["说明", "```ts\nconst a = 1;\n\nconst b = 2;\n```", "结尾"]);
  });

  it("波浪线围栏与未闭合围栏都能正确识别", () => {
    expect(splitMarkdownBlocks("~~~\na\n~~~\n\nb")).toEqual(["~~~\na\n~~~", "b"]);
    expect(splitMarkdownBlocks("```\na\n\nb")).toEqual(["```\na\n\nb"]);
  });

  it("统一 CRLF 与 CR 换行", () => {
    expect(splitMarkdownBlocks("a\r\nb\r\r\nc")).toEqual(["a\nb", "c"]);
  });

  it("闭合标记后只能有空白：带后缀的不是闭合（CommonMark）", () => {
    const md = ["```text", "a", "```not-a-close", "", "b", "```"].join("\n");
    // 第三行不是闭合标记，所以直到最后一行都在同一个围栏里
    expect(splitMarkdownBlocks(md)).toEqual([md]);
  });

  it("闭合标记后允许空格与制表符", () => {
    // 围栏在 ````  \t` 处闭合，b 独立成块；闭合行自身的内容（含尾随空白）按新语义保留
    expect(splitMarkdownBlocks("```\na\n```  \t\n\nb")).toEqual(["```\na\n```  \t", "b"]);
  });

  it("开围栏行带语言标注时不会被当成闭合", () => {
    expect(splitMarkdownBlocks("```js\nconst x = ` `` `;\n```\n\n后文")).toEqual(["```js\nconst x = ` `` `;\n```", "后文"]);
  });
});

describe("diffMarkdown", () => {
  it("完全相同 -> 全部未变更，不截断", () => {
    const diff = diffMarkdown("a\n\nb", "a\n\nb");
    expect(diff).toMatchObject({ added: 0, removed: 0, unchanged: 2, truncated: false });
    expect(diff.changes.map((c) => c.kind)).toEqual(["unchanged", "unchanged"]);
  });

  it("中段新增一段", () => {
    const diff = diffMarkdown("a\n\nb\n\nc", "a\n\nNEW\n\nb\n\nc");
    expect(diff).toMatchObject({ added: 1, removed: 0, unchanged: 3 });
    expect(diff.changes[1]).toEqual({ kind: "added", oldIndex: null, newIndex: 1, text: "NEW" });
  });

  it("中段删除一段", () => {
    const diff = diffMarkdown("a\n\nb\n\nc", "a\n\nc");
    expect(diff).toMatchObject({ added: 0, removed: 1, unchanged: 2 });
    expect(diff.changes[1]).toEqual({ kind: "removed", oldIndex: 1, newIndex: null, text: "b" });
  });

  it("改写一段呈现为先删后增，且保持原文顺序", () => {
    const diff = diffMarkdown("开头\n\n旧内容\n\n结尾", "开头\n\n新内容\n\n结尾");
    expect(diff.changes.map((c) => [c.kind, c.text])).toEqual([
      ["unchanged", "开头"],
      ["removed", "旧内容"],
      ["added", "新内容"],
      ["unchanged", "结尾"],
    ]);
  });

  it("段落位置调整识别为未变更（LCS 找最长公共子序列）", () => {
    const diff = diffMarkdown("a\n\nb\n\nc", "b\n\na\n\nc");
    expect(diff).toMatchObject({ added: 1, removed: 1, unchanged: 2 });
  });

  it("一侧为空", () => {
    expect(diffMarkdown("", "x\n\ny")).toMatchObject({ added: 2, removed: 0, unchanged: 0 });
    expect(diffMarkdown("x", "")).toMatchObject({ added: 0, removed: 1, unchanged: 0 });
  });

  it("代码块内改动按整块替换呈现", () => {
    const diff = diffMarkdown("```\nconst a = 1;\n```", "```\nconst a = 2;\n```");
    expect(diff).toMatchObject({ added: 1, removed: 1, unchanged: 0 });
  });

  it("剥离公共前后缀后，索引仍然指向原文的绝对位置", () => {
    const oldMd = ["h1", "h2", "h3", "x", "y", "t1", "t2"].join("\n\n");
    const newMd = ["h1", "h2", "h3", "X", "Y", "t1", "t2"].join("\n\n");
    const diff = diffMarkdown(oldMd, newMd);
    expect(diff.changes.map((c) => [c.kind, c.oldIndex, c.newIndex])).toEqual([
      ["unchanged", 0, 0], ["unchanged", 1, 1], ["unchanged", 2, 2],
      ["removed", 3, null], ["removed", 4, null],
      ["added", null, 3], ["added", null, 4],
      ["unchanged", 5, 5], ["unchanged", 6, 6],
    ]);
  });

  it("整篇只有前缀或只有后缀相同的情况", () => {
    // 只有前缀相同
    expect(diffMarkdown("same\n\nold", "same\n\nnew").changes.map((c) => c.kind)).toEqual(["unchanged", "removed", "added"]);
    // 只有后缀相同
    expect(diffMarkdown("old\n\nsame", "new\n\nsame").changes.map((c) => c.kind)).toEqual(["removed", "added", "unchanged"]);
    // 一侧是另一侧的纯追加
    expect(diffMarkdown("a\n\nb", "a\n\nb\n\nc\n\nd")).toMatchObject({ added: 2, removed: 0, unchanged: 2 });
  });

  it("公共前缀与后缀不会重叠计数", () => {
    // a b 与 a（前缀吃掉 a 之后，后缀不能再吃）
    const diff = diffMarkdown("a\n\nb", "a");
    expect(diff).toMatchObject({ added: 0, removed: 1, unchanged: 1 });
    expect(diff.changes.map((c) => [c.kind, c.oldIndex, c.newIndex])).toEqual([["unchanged", 0, 0], ["removed", 1, null]]);
  });

  it("变更条数与统计字段一致，每个旧段落、新段落各出现一次", () => {
    const diff = diffMarkdown("1\n\n2\n\n3\n\n4\n\n5", "1\n\nX\n\n3\n\nY\n\n5");
    expect(diff.changes).toHaveLength(diff.added + diff.removed + diff.unchanged);
    const olds = diff.changes.map((c) => c.oldIndex).filter((v): v is number => v !== null).sort();
    const news = diff.changes.map((c) => c.newIndex).filter((v): v is number => v !== null).sort();
    expect(olds).toEqual([0, 1, 2, 3, 4]);
    expect(news).toEqual([0, 1, 2, 3, 4]);
  });

  it("与朴素完整矩阵实现的最长公共子序列长度一致", () => {
    // 基准：对整篇直接建表，只取 LCS 长度（即剥离前后缀之前的实现算出的 unchanged 数）
    const referenceLcs = (oldMd: string, newMd: string) => {
      const a = splitMarkdownBlocks(oldMd);
      const b = splitMarkdownBlocks(newMd);
      const n = a.length;
      const m = b.length;
      const table = new Uint32Array((n + 1) * (m + 1));
      const at = (i: number, j: number) => i * (m + 1) + j;
      for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
          table[at(i, j)] = a[i] === b[j] ? table[at(i + 1, j + 1)] + 1 : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
        }
      }
      return n === 0 || m === 0 ? 0 : table[at(0, 0)];
    };

    // 确定性伪随机：失败可复现
    let state = 20261208;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const alphabet = ["a", "b", "c", "d", "e", "f"];
    const failures: unknown[] = [];
    for (let round = 0; round < 2000; round += 1) {
      const n = Math.floor(random() * 16);
      const m = Math.floor(random() * 16);
      const oldBlocks = Array.from({ length: n }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const newBlocks = Array.from({ length: m }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const oldMd = oldBlocks.join("\n\n");
      const newMd = newBlocks.join("\n\n");
      const diff = diffMarkdown(oldMd, newMd);
      const expectedLcs = referenceLcs(oldMd, newMd);
      // 对齐质量：未改动段落数必须等于最长公共子序列长度
      if (diff.unchanged !== expectedLcs) {
        failures.push({ oldBlocks, newBlocks, unchanged: diff.unchanged, expectedLcs });
        continue;
      }
      // 结构完整性：每个旧段落、新段落恰好出现一次；未改动段落的配对必须按序递增
      const olds = diff.changes.map((c) => c.oldIndex).filter((v): v is number => v !== null).sort((x, y) => x - y);
      const news = diff.changes.map((c) => c.newIndex).filter((v): v is number => v !== null).sort((x, y) => x - y);
      if (olds.join() !== Array.from({ length: n }, (_, i) => i).join() || news.join() !== Array.from({ length: m }, (_, i) => i).join()) {
        failures.push({ oldBlocks, newBlocks, reason: "coverage", olds, news });
        continue;
      }
      const pairs = diff.changes.filter((c) => c.kind === "unchanged");
      for (let k = 1; k < pairs.length; k += 1) {
        if (pairs[k].oldIndex! <= pairs[k - 1].oldIndex! || pairs[k].newIndex! <= pairs[k - 1].newIndex!) {
          failures.push({ oldBlocks, newBlocks, reason: "order", pairs });
          break;
        }
      }
      // 每个未改动配对的两段文本必须真的相同
      if (pairs.some((c) => oldBlocks[c.oldIndex!] !== newBlocks[c.newIndex!])) {
        failures.push({ oldBlocks, newBlocks, reason: "text", pairs });
      }
    }
    expect(failures.slice(0, 3), `failures: ${failures.length}`).toEqual([]);
  });

  it("中间部分任一侧超过上限时整块按替换呈现，并如实标记 truncated", () => {
    const oldBlocks = Array.from({ length: MAX_DIFF_MIDDLE_BLOCKS + 10 }, (_, i) => `o-${i}`);
    const newBlocks = Array.from({ length: 5 }, (_, i) => `n-${i}`);
    const diff = diffMarkdown(oldBlocks.join("\n\n"), newBlocks.join("\n\n"));
    expect(diff.truncated).toBe(true);
    expect(diff.removed).toBe(oldBlocks.length);
    expect(diff.added).toBe(newBlocks.length);
    expect(diff.unchanged).toBe(0);
  });

  it("公共前后缀不计入上限：长文章中间只改一小段时照常逐段对齐", () => {
    const head = Array.from({ length: MAX_DIFF_MIDDLE_BLOCKS * 2 }, (_, i) => `head-${i}`);
    const tail = Array.from({ length: MAX_DIFF_MIDDLE_BLOCKS * 2 }, (_, i) => `tail-${i}`);
    const diff = diffMarkdown([...head, "旧", ...tail].join("\n\n"), [...head, "新", ...tail].join("\n\n"));
    expect(diff.truncated).toBe(false);
    expect(diff).toMatchObject({ added: 1, removed: 1, unchanged: head.length * 2 });
    expect(diff.changes.at(-1)).toMatchObject({ kind: "unchanged", oldIndex: tail.length * 2, newIndex: tail.length * 2 });
  });

  it("恰好等于上限时不截断", () => {
    const oldBlocks = Array.from({ length: MAX_DIFF_MIDDLE_BLOCKS }, (_, i) => `o-${i}`);
    const newBlocks = Array.from({ length: MAX_DIFF_MIDDLE_BLOCKS }, (_, i) => `n-${i}`);
    expect(diffMarkdown(oldBlocks.join("\n\n"), newBlocks.join("\n\n")).truncated).toBe(false);
  });
});

describe("countContentChars / netContentDelta", () => {
  it("中日韩字符按 1 计，拉丁词按词计", async () => {
    const { countContentChars } = await import("./revision");
    expect(countContentChars("边缘计算 edge runtime")).toBe(4 + 2);
    expect(countContentChars("")).toBe(0);
    expect(countContentChars("Hello, World! 你好")).toBe(2 + 2);
  });

  it("净增删 = 新增字数 − 删除字数", async () => {
    const { netContentDelta } = await import("./revision");
    expect(netContentDelta("旧", "旧\n\n新增两个字")).toBeGreaterThan(0);
    expect(netContentDelta("旧\n\n将被删掉", "旧")).toBeLessThan(0);
    // 等长改写：新增与删除的字数相抵，净值为 0
    expect(netContentDelta("内容甲", "内容乙")).toBe(0);
  });

  it("净字数直接做差，与逐段求和的旧实现恒等（无需构建 LCS 矩阵）", async () => {
    const { countContentChars, diffMarkdown, netContentDelta } = await import("./revision");
    // 确定性随机输入：净字数 = 全文字数差，两种算法必须给出完全相同的值
    let state = 20261209;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const alphabet = ["alpha", "beta 代码", "gamma", "delta 参数", "epsilon 值"];
    let mismatches = 0;
    for (let round = 0; round < 300; round += 1) {
      const oldBlocks = Array.from({ length: Math.floor(random() * 8) }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const newBlocks = Array.from({ length: Math.floor(random() * 8) }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const oldMd = oldBlocks.join("\n\n");
      const newMd = newBlocks.join("\n\n");
      const viaDirectSubtraction = netContentDelta(oldMd, newMd);
      // 旧实现：对齐后逐段求和
      const diff = diffMarkdown(oldMd, newMd);
      const size = (blocks: { text: string }[]) => blocks.reduce((sum, c) => sum + countContentChars(c.text), 0);
      const viaDiff = size(diff.changes.filter((c) => c.kind === "added")) - size(diff.changes.filter((c) => c.kind === "removed"));
      if (viaDirectSubtraction !== viaDiff) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });
});
