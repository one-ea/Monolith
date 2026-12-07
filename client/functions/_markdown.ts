import { Marked, Tokenizer, type RendererObject, type TokenizerObject, type Tokens } from "marked";

/* ═══════════════════════════════════════════════════════════════════
   Bot 预渲染专用 Markdown → HTML 渲染器（Pages Functions 运行时，无 DOM）。

   安全模型：内容源是管理员 Markdown，可能经多平台导入（WordPress/Ghost 等），
   不能假设全部可信。SPA 端已有 DOMPurify 净化；这里是并行的第二道防线：

   1. raw HTML 直通通道整体关闭：marked 的块级与行内 html token 都路由到
      renderer.html，一律丢弃。行内标签被丢弃后，标签之间的 text token 仍保留，
      正文不丢失；脚本、事件属性、iframe 的注入面由此归零。
   2. 链接/图片走 scheme 白名单：仅 http(s)、mailto 与相对路径/锚点；
      javascript: / vbscript: / data: 等一律降级为纯文本。
   3. 其余 token（文本、代码）由 marked 默认路径转义输出。

   与 client/src/lib/markdown.ts 的差异（有意为之）：
   - 不做 highlight.js 高亮（爬虫只需要语义文本，省 CPU）
   - 不做 KaTeX 渲染（公式以原文保留）
   - 标题锚点 id 与客户端 slugify 保持一致，TOC 锚点互通
   ═══════════════════════════════════════════════════════════════════ */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 标题锚点 id —— 与 client/src/lib/markdown.ts 的 slugify 行为一致 */
function slugifyHeading(text: string): string {
  // 循环去除 HTML 标签（防止多字符序列截断后残留，如 <scr<script>ipt>）
  let cleaned = text;
  let prev = "";
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(/<[^>]*>/g, "");
  }
  return cleaned
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fff\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** URL 含 C0 控制字符或 DEL 时拒绝：浏览器解析 URL 时会静默剥离这些字符，
    `java\tscript:` 之类会被还原成 javascript: scheme，必须在 scheme 判断前拦截。
    用字符码而非 \x00-\x1F 正则，避免触发 no-control-regex 规则。 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** 链接与图片 scheme 白名单：http(s)/mailto 显式放行，无 scheme 的相对路径与锚点放行，其余拒绝 */
function isSafeBotUrl(href: string): boolean {
  const value = href.trim();
  if (!value || hasControlChars(value)) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return /^(https?|mailto):/i.test(value);
  }
  return true;
}

/** 从 lang 标识提取纯语言名：去掉行高亮 `{1,3-5}` 与 `title=…` 元信息（与客户端解析一致），
    再收敛到 `[a-z0-9+#._-]`：info string 来自作者原文，直接拼进 class 属性会留下注入面 */
function extractPureLang(lang?: string): string {
  if (!lang) return "";
  const firstToken = lang
    .replace(/\{[\d,\s-]+\}/, "")
    .replace(/title=["'][^"']+["']/, "")
    .replace(/title=[\w./-]+/, "")
    .trim()
    .toLowerCase()
    .split(/\s+/)[0] || "";
  return firstToken.replace(/[^a-z0-9+#._-]/g, "");
}

/** 阻止 marked 进入 raw-block 状态。
    默认 tag tokenizer 遇到未闭合的 <pre>/<code>/<kbd>/<script> 开标签会置位
    `lexer.state.inRawBlock`，其后所有行内文本都不再预转义——标签本身虽被
    renderer.html 丢弃，但随后的原文（如残缺的 `<img src=x onerror=…`）会原样
    进入输出。调用原 tokenizer 后把状态复原，后续文本一律走 marked 自己的转义路径。 */
const tokenizer: TokenizerObject = {
  tag(src) {
    const previous = this.lexer.state.inRawBlock;
    const token = Tokenizer.prototype.tag.call(this, src);
    this.lexer.state.inRawBlock = previous;
    return token;
  },
};

const renderer: RendererObject = {
  // raw HTML 直通通道：块级与行内 html token 一律丢弃
  html: () => "",

  heading({ text, depth, tokens }) {
    const inner = this.parser ? this.parser.parseInline(tokens) : escapeHtml(text);
    return `<h${depth} id="${escapeHtml(slugifyHeading(text))}">${inner}</h${depth}>`;
  },

  link({ href, title, text, tokens }) {
    const inner = this.parser ? this.parser.parseInline(tokens) : escapeHtml(text);
    if (!isSafeBotUrl(href)) return inner;
    let out = `<a href="${escapeHtml(href.trim())}"`;
    if (title) out += ` title="${escapeHtml(title)}"`;
    out += `>${inner}</a>`;
    return out;
  },

  image({ href, title, text }) {
    if (!isSafeBotUrl(href)) return escapeHtml(text);
    let out = `<img src="${escapeHtml(href.trim())}" alt="${escapeHtml(text)}"`;
    if (title) out += ` title="${escapeHtml(title)}"`;
    out += ">";
    return out;
  },

  code({ text, lang, escaped }: Tokens.Code) {
    const body = escaped ? text : escapeHtml(text);
    const pureLang = extractPureLang(lang);
    return `<pre><code${pureLang ? ` class="language-${escapeHtml(pureLang)}"` : ""}>${body}</code></pre>`;
  },
};

const botMarked = new Marked({ gfm: true, breaks: false });
botMarked.use({ renderer, tokenizer });

/** 渲染管理员 Markdown 为可注入爬虫响应的净化 HTML 片段 */
export function renderBotMarkdown(md: string, postUrl?: string): string {
  if (!md) return "";
  return botMarked.parse(md, {
    async: false,
    walkTokens: postUrl ? (token) => {
      if (token.type !== "link" && token.type !== "image") return;
      const { href } = token;
      if (typeof href !== "string" || !isSafeBotUrl(href)) return;
      try {
        token.href = new URL(href.trim(), postUrl).href;
      } catch {
        token.href = "";
      }
    } : undefined,
  });
}
