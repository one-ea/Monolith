import { describe, expect, it } from "vitest";
import { countContentChars, diffMarkdown, splitMarkdownBlocks } from "./revision";

/* 修订对比：段落切分（围栏代码块不拆散）、LCS 差异、字数统计 */

describe("splitMarkdownBlocks", () => {
  it("按空行分段并去掉首尾空白", () => {
    expect(splitMarkdownBlocks("第一段\n\n\n第二段\n  \n")).toEqual(["第一段", "第二段"]);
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
});

describe("diffMarkdown", () => {
  it("完全相同 -> 全部未变更", () => {
    const diff = diffMarkdown("a\n\nb", "a\n\nb");
    expect(diff).toMatchObject({ added: 0, removed: 0, unchanged: 2 });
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

  it("变更条数与统计字段一致", () => {
    const diff = diffMarkdown("1\n\n2\n\n3\n\n4\n\n5", "1\n\nX\n\n3\n\nY\n\n5");
    expect(diff.changes).toHaveLength(diff.added + diff.removed + diff.unchanged);
    // 每个旧段落、新段落各出现一次
    const olds = diff.changes.map((c) => c.oldIndex).filter((v): v is number => v !== null).sort();
    const news = diff.changes.map((c) => c.newIndex).filter((v): v is number => v !== null).sort();
    expect(olds).toEqual([0, 1, 2, 3, 4]);
    expect(news).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("countContentChars", () => {
  it("中日韩字符按 1 计，拉丁词按词计", () => {
    expect(countContentChars("边缘计算 edge runtime")).toBe(4 + 2);
    expect(countContentChars("")).toBe(0);
    expect(countContentChars("Hello, World! 你好")).toBe(2 + 2);
  });
});
