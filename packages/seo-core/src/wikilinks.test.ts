import { describe, expect, it } from "vitest";
import {
  buildPublicLinkGraph,
  expandWikilinksToMarkdown,
  extractWikilinks,
} from "./wikilinks";

describe("extractWikilinks / expandWikilinksToMarkdown", () => {
  it("提取 [[slug]] 与 [[slug|label]] 并忽略围栏代码块和行内代码", () => {
    const md = [
      "参考 [[edge-notes]] 和 [[design-system|设计系统手记]]。",
      "行内代码 `[[ignored-inline]]` 不应被解析。",
      "```md",
      "[[ignored-fence]]",
      "```",
      "重复引用 [[edge-notes]] 自动去重，非法 [[../escape]] 忽略。",
    ].join("\n");

    expect(extractWikilinks(md).map((item) => item.slug)).toEqual(["edge-notes", "design-system"]);
    const expanded = expandWikilinksToMarkdown(md, (slug) =>
      slug === "edge-notes" ? "边缘笔记" : slug === "design-system" ? "设计规范" : null,
    );
    expect(expanded).toContain('[边缘笔记](/posts/edge-notes "内部引用：edge-notes")');
    expect(expanded).toContain('[设计系统手记](/posts/design-system "内部引用：design-system")');
    expect(expanded).toContain("`[[ignored-inline]]`");
    expect(expanded).toContain("[[ignored-fence]]");
  });

  it("resolver 返回 null 时保持原文不生成指向受锁或不存在文章的死链", () => {
    expect(expandWikilinksToMarkdown("查看 [[secret-post]]。", () => null)).toBe("查看 [[secret-post]]。");
  });
});

describe("buildPublicLinkGraph", () => {
  it("仅保留公开集合内的有向边并排除自引用与重复边", () => {
    const graph = buildPublicLinkGraph([
      { slug: "a", title: "A", content: "[[b]] [[b]] [[a]] [[locked]]", createdAt: "2026-01-01" },
      { slug: "b", title: "B", content: "[[a]]", createdAt: "2026-01-02" },
    ]);

    expect(graph.edges).toEqual([
      { source: "a", target: "b" },
      { source: "b", target: "a" },
    ]);
    const nodeA = graph.nodes.find((n) => n.slug === "a");
    const nodeB = graph.nodes.find((n) => n.slug === "b");
    expect(nodeA).toMatchObject({ inDegree: 1, outDegree: 1 });
    expect(nodeB).toMatchObject({ inDegree: 1, outDegree: 1 });
  });
});
