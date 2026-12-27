import { describe, expect, it } from "vitest";
import {
  buildMarkdownQuote,
  buildQuoteAnchorUrl,
  MAX_QUOTE_LENGTH,
  normalizeQuoteText,
  QUOTE_CARD_THEMES,
  wrapTextLines,
} from "../src/lib/quote-card";

describe("normalizeQuoteText", () => {
  it("压缩多余空白并保留段落换行", () => {
    const res = normalizeQuoteText("  第一段   有多个空格 \r\n\r\n   第二段\t测试  ");
    expect(res).toEqual({
      text: "第一段 有多个空格\n第二段 测试",
      truncated: false,
    });
  });

  it("超出长度上限时按 Unicode 码点安全截断", () => {
    const raw = "石碑".repeat(160);
    const res = normalizeQuoteText(raw);
    expect(res.truncated).toBe(true);
    expect(Array.from(res.text).length).toBe(MAX_QUOTE_LENGTH + 1);
    expect(res.text.endsWith("…")).toBe(true);
  });
});

describe("buildQuoteAnchorUrl", () => {
  it("短句生成 W3C Text Fragment 并转义连字符与逗号", () => {
    const url = buildQuoteAnchorUrl(
      "https://example.com/posts/demo#old",
      "edge-first, low-latency blog",
      "section-1",
    );
    expect(url).toBe(
      "https://example.com/posts/demo#:~:text=edge%2Dfirst%2C%20low%2Dlatency%20blog",
    );
  });

  it("长句使用首尾范围 Text Fragment", () => {
    const longQuote = "这是一个非常长非常长非常长非常长非常长非常长非常长非常长非常长非常长的引用段落结尾短语在这里结束。";
    const url = buildQuoteAnchorUrl("https://example.com/posts/long", longQuote);
    expect(url).toContain("#:~:text=");
    expect(url).toContain(",");
    expect(url).not.toContain("#old");
  });

  it("过短文本回退到所在标题锚点", () => {
    expect(buildQuoteAnchorUrl("https://example.com/posts/demo", "短句", "design-notes")).toBe(
      "https://example.com/posts/demo#design-notes",
    );
  });
});

describe("buildMarkdownQuote", () => {
  it("格式化多行 Markdown 引文并转义标题方括号", () => {
    const md = buildMarkdownQuote(
      "第一行\n第二行",
      "Monolith [V3]",
      "https://example.com/posts/v3#:~:text=hello",
    );
    expect(md).toBe(
      "> 第一行\n> 第二行\n\n— [Monolith V3](https://example.com/posts/v3#:~:text=hello)",
    );
  });
});

describe("wrapTextLines", () => {
  const charWidth = (s: string) =>
    Array.from(s).reduce((sum, ch) => sum + (/[\u4e00-\u9fff]/.test(ch) ? 2 : 1), 0);

  it("英文单词尽量整词换行", () => {
    const { lines, truncated } = wrapTextLines("Hello Cloudflare Workers", 14, charWidth, 6);
    expect(truncated).toBe(false);
    expect(lines).toEqual(["Hello", "Cloudflare", "Workers"]);
  });

  it("超长无空格单词按字符兜底断行", () => {
    const { lines, truncated } = wrapTextLines("abcdefghijklmnop", 6, charWidth, 6);
    expect(truncated).toBe(false);
    expect(lines).toEqual(["abcdef", "ghijkl", "mnop"]);
  });

  it("超过 maxLines 时截断并在末行追加省略号", () => {
    const { lines, truncated } = wrapTextLines("甲乙丙丁戊己庚辛壬癸", 4, charWidth, 2);
    expect(truncated).toBe(true);
    expect(lines.length).toBe(2);
    expect(lines[1].endsWith("…")).toBe(true);
  });

  it("内置三种石碑引用卡色板且均含文字与表面色", () => {
    expect(Object.keys(QUOTE_CARD_THEMES).sort()).toEqual(["obsidian", "paper", "porcelain"]);
    for (const preset of Object.values(QUOTE_CARD_THEMES)) {
      expect(preset.canvasBg).toMatch(/^#/);
      expect(preset.surfaceBg).toMatch(/^#/);
      expect(preset.text).toMatch(/^#/);
    }
  });
});
