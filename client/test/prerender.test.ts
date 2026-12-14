import { describe, expect, it } from "vitest";
import {
  buildArticleBody,
  buildPostIndexBody,
  buildSeriesIndexBody,
  injectRootHtml,
  pickSeriesLeadItem,
  stripDefaultSeoTags,
  type PrerenderPostItem,
} from "../functions/_prerender";

/* 预渲染正文构建器：纯函数基线 */

const INDEX_HTML = `<!DOCTYPE html>
<html lang="zh-CN" class="dark h-full antialiased">
  <head>
    <meta charset="UTF-8" />
    <meta name="description" content="默认描述" />
    <meta property="og:title" content="Monolith" />
    <link rel="canonical" href="https://example.com/" />
    <title>Monolith — 默认标题</title>
  </head>
  <body class="min-h-full flex flex-col font-sans bg-background text-foreground">
    <div id="root" class="min-h-screen flex flex-col"></div>
  </body>
</html>`;

describe("stripDefaultSeoTags", () => {
  it("移除 title / description / og:* / canonical，保留其余标签", () => {
    const out = stripDefaultSeoTags(INDEX_HTML);
    expect(out).not.toContain("默认标题");
    expect(out).not.toContain("默认描述");
    expect(out).not.toContain("og:title");
    expect(out).not.toContain('rel="canonical"');
    expect(out).toContain('<div id="root"');
    expect(out).toContain('charset="UTF-8"');
  });
});

describe("injectRootHtml", () => {
  it("注入正文且保留容器原属性", () => {
    const out = injectRootHtml(INDEX_HTML, "<p>正文</p>");
    expect(out).not.toBeNull();
    expect(out).toContain('<div id="root" class="min-h-screen flex flex-col"><p>正文</p></div>');
    expect(out).toContain("</body>");
  });

  it("找不到 #root 容器时返回 null（调用方回退 SPA）", () => {
    expect(injectRootHtml("<html><body>no marker</body></html>", "<p>x</p>")).toBeNull();
  });

  it("正文里的 `$` 替换模式字符原样保留（公式 $$x$$、$& 不被吞掉）", () => {
    const out = injectRootHtml(INDEX_HTML, "<p>公式 $$E=mc^2$$ 与 $& $1 原样</p>");
    expect(out).toContain("<p>公式 $$E=mc^2$$ 与 $& $1 原样</p></div>");
  });
});

describe("buildPostIndexBody", () => {
  const posts: PrerenderPostItem[] = [
    { slug: "hello-world", title: "标题 <b>注入</b>", excerpt: "摘要一", createdAt: "2026-04-13 10:00:00" },
    { slug: "中文-slug", title: "第二篇", createdAt: "2026-03-01 08:00:00" },
  ];

  it("生成站内链接并转义标题", () => {
    const body = buildPostIndexBody("最新文章", posts);
    expect(body).toContain('<a href="/posts/hello-world">标题 &lt;b&gt;注入&lt;/b&gt;</a>');
    expect(body).toContain('<a href="/posts/%E4%B8%AD%E6%96%87-slug">第二篇</a>');
    expect(body).toContain("<time>2026-04-13</time>");
    expect(body).toContain("<h1>最新文章</h1>");
  });

  it("超过 limit 时生成归档入口", () => {
    const many: PrerenderPostItem[] = Array.from({ length: 5 }, (_, i) => ({
      slug: `p-${i}`,
      title: `文章 ${i}`,
    }));
    const body = buildPostIndexBody("归档", many, 3);
    expect(body).toContain("共 5 篇");
    expect(body).not.toContain("文章 4</a>");
  });
});

describe("buildArticleBody", () => {
  it("包含标题、meta 与净化后的正文", () => {
    const body = buildArticleBody({
      title: "从零到七十星",
      content: "## 小节\n\n正文 **加粗** <script>alert(1)</script>",
      meta: "2026-04-13 · Monolith",
    });
    expect(body).toContain("<article>");
    expect(body).toContain("<h1>从零到七十星</h1>");
    expect(body).toContain("<p>2026-04-13 · Monolith</p>");
    expect(body).toContain("<h2");
    expect(body).toContain("<strong>加粗</strong>");
    expect(body).not.toContain("<script");
  });

  it("无 meta 时不输出空段落", () => {
    const body = buildArticleBody({ title: "T", content: "hi" });
    expect(body).not.toMatch(/<p><\/p>/);
  });
});

describe("pickSeriesLeadItem & buildSeriesIndexBody", () => {
  it("优先挑选 readme 约定 slug，否则回退首篇", () => {
    expect(pickSeriesLeadItem([
      { slug: "chap-1", title: "第一章", seriesOrder: 1 },
      { slug: "series-readme", title: "导读", seriesOrder: 2 },
    ])?.slug).toBe("series-readme");
    expect(pickSeriesLeadItem([
      { slug: "chap-1", title: "第一章", seriesOrder: 1 },
      { slug: "chap-2", title: "第二章", seriesOrder: 2 },
    ])?.slug).toBe("chap-1");
    expect(pickSeriesLeadItem([])).toBeNull();
  });

  it("生成转义后的系列目录链接并排除 README 项且按列表顺序从 01 编号", () => {
    const body = buildSeriesIndexBody({
      seriesSlug: "rust-指南",
      title: "rust-指南 文档系列",
      items: [
        { slug: "rust-readme", title: "导读说明", seriesOrder: 0 },
        { slug: "01-intro", title: "入门 <script>", seriesOrder: 0 },
        { slug: "02-ownership", title: "所有权", seriesOrder: 0 },
      ],
      leadArticle: {
        title: "导读说明",
        content: "欢迎来到 **Rust** 系列",
        meta: "2026-04-13 · Monolith",
      },
    });
    expect(body).toContain("<h1>rust-指南 文档系列</h1>");
    expect(body).not.toContain('href="/docs/rust-%E6%8C%87%E5%8D%97/rust-readme"');
    expect(body).toContain('<a href="/docs/rust-%E6%8C%87%E5%8D%97/01-intro">01 · 入门 &lt;script&gt;</a>');
    expect(body).toContain('<a href="/docs/rust-%E6%8C%87%E5%8D%97/02-ownership">02 · 所有权</a>');
    expect(body).toContain("<strong>Rust</strong>");
  });

  it("仅有专属 README 且无章节时不渲染空目录", () => {
    const body = buildSeriesIndexBody({
      seriesSlug: "guide",
      title: "guide 文档系列",
      items: [{ slug: "readme", title: "Series Readme", seriesOrder: 0 }],
      leadArticle: { title: "Series Readme", content: "overview" },
    });
    expect(body).not.toContain("<nav ");
    expect(body).toContain("<article>");
  });

  it("未提供导读时仍输出完整安全目录且不含空 article", () => {
    const body = buildSeriesIndexBody({
      seriesSlug: "guide",
      title: "guide 文档系列",
      items: [{ slug: "part-1", title: "Part 1" }],
    });
    expect(body).toContain('<a href="/docs/guide/part-1">01 · Part 1</a>');
    expect(body).not.toContain("<article>");
  });
});
