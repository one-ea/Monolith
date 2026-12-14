import { describe, expect, it } from "vitest";
import { createFallbackSlug, generateSlug, isValidSlug } from "../src/lib/slug";
import { analyzePost } from "../src/lib/seo-analyzer";

describe("generateSlug", () => {
  it("英文标题转 kebab-case", () => {
    expect(generateSlug("Edge Runtime in Practice")).toBe("edge-runtime-in-practice");
    expect(generateSlug("  Hello   World!  ")).toBe("hello-world");
  });

  it("保留中文和英文语义词，不生成码点编码乱码", () => {
    expect(generateSlug("从零到七十星：Monolith 博客系统")).toBe("从零到七十星-monolith-博客系统");
    expect(generateSlug("边缘计算的黎明：Next.js 与无服务器架构")).toBe("边缘计算的黎明-nextjs-与无服务器架构");
  });

  it("纯中文标题保留可读中文", () => {
    expect(generateSlug("黎明的边缘计算")).toBe("黎明的边缘计算");
  });

  it("纯符号或空标题没有自然 slug", () => {
    expect(generateSlug("！！！")).toBe("");
    expect(generateSlug("")).toBe("");
  });

  it("无语义 slug 的标题回退日期前缀与短随机后缀", () => {
    const day = new Date("2026-12-08T10:30:00");
    expect(createFallbackSlug(day, 0.1)).toBe("post-20261208-3llll");
    expect(createFallbackSlug(day, 0.2)).not.toBe(createFallbackSlug(day, 0.3));
  });

  it("超长标题截断到 60 字符且不以连字符结尾", () => {
    const slug = generateSlug(`${"标".repeat(59)} 题目`);
    expect(slug).toHaveLength(59);
    expect(slug.endsWith("-")).toBe(false);
    const rareHan = "𠮷";
    expect(generateSlug(rareHan.repeat(61))).toBe(rareHan.repeat(60));
  });

  it("数字保留：年份等 ASCII 数字进入 slug", () => {
    expect(generateSlug("2026 年度总结")).toBe("2026-年度总结");
  });
});

describe("isValidSlug & SEO slug-format", () => {
  it("接受 ASCII、Unicode 可读 slug 及日期回退 slug", () => {
    expect(isValidSlug("edge-runtime-in-practice")).toBe(true);
    expect(isValidSlug("黎明的边缘计算")).toBe(true);
    expect(isValidSlug("从零到七十星-monolith-博客系统")).toBe(true);
    expect(isValidSlug(createFallbackSlug(new Date("2026-12-08T10:30:00"), 0.1))).toBe(true);
  });

  it("拒绝大写、连续连字符、首尾连字符、空白与特殊符号", () => {
    expect(isValidSlug("")).toBe(false);
    expect(isValidSlug("Hello-World")).toBe(false);
    expect(isValidSlug("hello--world")).toBe(false);
    expect(isValidSlug("-hello")).toBe(false);
    expect(isValidSlug("hello-")).toBe(false);
    expect(isValidSlug("hello_world")).toBe(false);
    expect(isValidSlug("hello world")).toBe(false);
    expect(isValidSlug("---")).toBe(false);
  });

  it("SEO 分析器通过中文 slug 检查并拦截不规范连字符", () => {
    const base = {
      title: "黎明的边缘计算实践指南",
      excerpt: "这是一段用于测试 SEO Slug 校验规则的摘要文字，长度保持适中。",
      content: "## 小节一\n\n正文内容。\n\n## 小节二\n\n更多正文内容。",
      tags: ["Cloudflare", "边缘计算"],
      coverImage: null,
      published: true,
      createdAt: "2026-12-08T00:00:00Z",
      updatedAt: "2026-12-08T00:00:00Z",
    };
    const passCheck = analyzePost({ ...base, slug: "黎明的边缘计算" }).checks.find((c) => c.id === "slug-format");
    expect(passCheck?.status).toBe("pass");
    const failCheck = analyzePost({ ...base, slug: "黎明--边缘计算" }).checks.find((c) => c.id === "slug-format");
    expect(failCheck?.status).toBe("fail");
  });
});
