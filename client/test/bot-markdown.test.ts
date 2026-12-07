import { describe, expect, it } from "vitest";
import { renderBotMarkdown } from "../functions/_markdown";

/* Bot 渲染器安全与行为基线：raw HTML 直通关闭、scheme 白名单、锚点与客户端一致 */

describe("renderBotMarkdown 安全边界", () => {
  it("丢弃块级与行内 raw HTML（脚本注入面归零）", () => {
    const html = renderBotMarkdown('<script>alert("x")</script>\n\nHello <img src=x onerror=alert(1)> world');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<img");
  });

  it("行内标签丢弃后其内部文本保留", () => {
    const html = renderBotMarkdown("按 <kbd>Ctrl</kbd> + <kbd>K</kbd> 唤起搜索");
    expect(html).not.toContain("<kbd");
    expect(html).toContain("Ctrl");
    expect(html).toContain("唤起搜索");
  });

  it("javascript: 链接降级为纯文本", () => {
    const html = renderBotMarkdown("[点我](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<a");
    expect(html).toContain("点我");
  });

  it("data: 图片降级为 alt 文本", () => {
    const html = renderBotMarkdown("![封面](data:text/html;base64,PHNjcmlwdD4=)");
    expect(html).not.toContain("data:");
    expect(html).toContain("封面");
  });

  it("安全链接与图片正常输出", () => {
    const html = renderBotMarkdown("[归档](/archive) ![logo](https://example.com/a.png)");
    expect(html).toContain('<a href="/archive"');
    expect(html).toContain('<img src="https://example.com/a.png" alt="logo"');
  });

  it("含控制字符的 URL 整体拒绝（浏览器会剥离 tab/C0，绕过 scheme 判断）", () => {
    // 目标用 <…> 包裹，确保 marked 真的把它解析成链接；普通写法根本不会被解析，断言会空转
    const safe = renderBotMarkdown("[安全](<https://example.com/a b>)");
    expect(safe).toContain('<a href="https://example.com/a b"');

    const tabbed = renderBotMarkdown("[点我](<java\tscript:alert(1)>)");
    expect(tabbed).toContain("点我");
    expect(tabbed).not.toContain("href=");

    const leading = renderBotMarkdown("[点我](<\u0001javascript:alert(1)>)");
    expect(leading).toContain("点我");
    expect(leading).not.toContain("href=");
  });

  it("未闭合的 raw-block 标签之后的文本仍然转义", () => {
    const html = renderBotMarkdown('正文 <kbd>Ctrl 后续 <img src="x" onerror="alert(1)"');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("正文 Ctrl 后续");
  });

  it("已存在的 HTML 实体不会被二次转义", () => {
    expect(renderBotMarkdown("a & b &amp; c")).toContain("a &amp; b &amp; c");
  });

  it("代码块 info string 无法突破 class 属性注入标签", () => {
    const html = renderBotMarkdown('```x"><img src=x onerror=alert(1)>\nconst a = 1;\n```');
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<img");
    expect(html).toContain("<pre><code");
  });

  it("代码块内容转义且带 language 类", () => {
    const html = renderBotMarkdown('```ts{1,3-5} title="app.ts"\nconst a = "<script>";\n```');
    expect(html).toContain('class="language-ts"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("title=");
  });
});

describe("renderBotMarkdown 渲染行为", () => {
  it("标题锚点 id 与客户端 slugify 一致（中文保留）", () => {
    const html = renderBotMarkdown("## 从零到七十星：Monolith 博客系统\n");
    // 与 client/src/lib/markdown.ts 的 slugify 行为对齐
    expect(html).toContain('id="从零到七十星monolith-博客系统"');
    expect(html).toContain("<h2");
  });

  it("GFM 表格与列表走 marked 默认渲染", () => {
    const html = renderBotMarkdown("| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- one\n- two\n");
    expect(html).toContain("<table>");
    expect(html).toContain("<li>one</li>");
  });

  it("空输入返回空串", () => {
    expect(renderBotMarkdown("")).toBe("");
  });
});
