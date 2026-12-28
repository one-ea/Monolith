import { describe, expect, it } from "vitest";
import {
  buildMediaManifest,
  buildStaticPageMarkdown,
  buildStaticPostMarkdown,
  formatYamlString,
  sanitizeExportFilename,
} from "./frontmatter";

describe("formatYamlString / sanitizeExportFilename", () => {
  it("转义引号、反斜杠与换行", () => {
    expect(formatYamlString('标题: "A\\B"\n第二行')).toBe('"标题: \\"A\\\\B\\"\\n第二行"');
  });

  it("清理路径穿越与 Windows 非法字符", () => {
    expect(sanitizeExportFilename("../a/b:c*?.md", "fallback")).toBe("a-b-c-.md");
    expect(sanitizeExportFilename("   ", "post-1")).toBe("post-1");
    expect(sanitizeExportFilename("边缘笔记-2026", "post-1")).toBe("边缘笔记-2026");
  });
});

describe("buildStaticPostMarkdown", () => {
  const sample = {
    slug: "edge-notes",
    title: "边缘计算: \"V3\" 指南",
    content: "# 正文\n\n![头图](/cdn/uploads/a.png)\n",
    excerpt: "简短摘要",
    category: "工程",
    tags: ["Cloudflare", "Workers"],
    coverImage: "https://example.com/cover.png",
    published: true,
    createdAt: "2026-12-20 08:00:00",
    updatedAt: "2026-12-21 09:00:00",
    seriesSlug: "edge-series",
  };

  it("生成 Hugo Frontmatter", () => {
    const md = buildStaticPostMarkdown(sample, "hugo");
    expect(md).toContain('title: "边缘计算: \\"V3\\" 指南"');
    expect(md).toContain('date: "2026-12-20T08:00:00Z"');
    expect(md).toContain('featured_image: "https://example.com/cover.png"');
    expect(md).toContain('categories: \n  - "工程"');
    expect(md).toContain('series: \n  - "edge-series"');
  });

  it("生成 Astro Frontmatter", () => {
    const md = buildStaticPostMarkdown({ ...sample, published: false }, "astro");
    expect(md).toContain('pubDate: "2026-12-20T08:00:00Z"');
    expect(md).toContain('heroImage: "https://example.com/cover.png"');
    expect(md).toContain("draft: true");
  });

  it("生成 Hexo 与独立页 Frontmatter", () => {
    const hexo = buildStaticPostMarkdown(sample, "hexo");
    expect(hexo).toContain('date: "2026-12-20 08:00:00"');
    expect(hexo).toContain('cover: "https://example.com/cover.png"');

    const page = buildStaticPageMarkdown(
      { slug: "about", title: "关于", content: "你好", createdAt: "2026-01-01 00:00:00" },
      "hugo",
    );
    expect(page).toContain('title: "关于"');
    expect(page).toContain("draft: false");
  });
});

describe("buildMediaManifest", () => {
  it("提取封面与正文图片并识别内部 CDN r2Key 且忽略 data URI", () => {
    const items = buildMediaManifest(
      [
        {
          slug: "demo",
          title: "Demo",
          coverImage: "/cdn/uploads/cover.png",
          content:
            '![a](/cdn/uploads/a%201.png "tip") ![b](https://cdn.example.com/x.webp) ![c](data:image/png;base64,AA==) ![a](/cdn/uploads/a%201.png)',
        },
      ],
      [{ slug: "about", title: "About", content: "![avatar](/cdn/uploads/me.png)" }],
    );

    expect(items).toEqual([
      {
        sourceType: "post",
        sourceSlug: "demo",
        field: "cover",
        url: "/cdn/uploads/cover.png",
        isInternalCdn: true,
        r2Key: "uploads/cover.png",
      },
      {
        sourceType: "post",
        sourceSlug: "demo",
        field: "content",
        url: "/cdn/uploads/a%201.png",
        isInternalCdn: true,
        r2Key: "uploads/a 1.png",
      },
      {
        sourceType: "post",
        sourceSlug: "demo",
        field: "content",
        url: "https://cdn.example.com/x.webp",
        isInternalCdn: false,
        r2Key: null,
      },
      {
        sourceType: "page",
        sourceSlug: "about",
        field: "content",
        url: "/cdn/uploads/me.png",
        isInternalCdn: true,
        r2Key: "uploads/me.png",
      },
    ]);
  });
});
