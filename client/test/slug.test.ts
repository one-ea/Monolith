import { describe, expect, it } from "vitest";
import { createFallbackSlug, generateSlug } from "../src/lib/slug";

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
