import { marked } from "marked";
import hljs from "highlight.js/lib/core";
import DOMPurify from "dompurify";
import { expandWikilinksToMarkdown } from "@monolith/seo-core";
import { hasMathFormula, replaceMathFormulas } from "./markdown-math";

export { hasMathFormula };


// 按需注册语言（避免打包过大）
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import css from "highlight.js/lib/languages/css";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import xml from "highlight.js/lib/languages/xml";
import json from "highlight.js/lib/languages/json";
import bash from "highlight.js/lib/languages/bash";
import python from "highlight.js/lib/languages/python";
import go from "highlight.js/lib/languages/go";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import markdown from "highlight.js/lib/languages/markdown";
import diff from "highlight.js/lib/languages/diff";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("css", css);
hljs.registerLanguage("c", c);
hljs.registerLanguage("h", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("c++", cpp);
hljs.registerLanguage("cc", cpp);
hljs.registerLanguage("cxx", cpp);
hljs.registerLanguage("hpp", cpp);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("json", json);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("go", go);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("yml", yaml);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("md", markdown);
hljs.registerLanguage("diff", diff);

// 配置 marked
const renderer = new marked.Renderer();

// 标题：注入 id 属性（用于 TOC 锚点）
function slugify(text: string): string {
  // 循环去除 HTML 标签（防止多字符序列截断后残留，如 <scr<script>ipt>）
  let cleaned = text;
  let prev = "";
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(/<[^>]*>/g, "");
  }
  return cleaned
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fff\s-]/g, "") // 保留中文、字母、数字、空格、连字符
    .replace(/\s+/g, "-")          // 空格转连字符
    .replace(/-+/g, "-")           // 合并连续连字符
    .replace(/^-|-$/g, "");        // 去除首尾连字符
}

renderer.heading = function ({ text, depth, tokens }: { text: string; depth: number; tokens?: any[] }) {
  const id = slugify(text); // slugify 用原始纯文本生成锚点 id
  // 用 parseInline 解析 inline 格式（粗体、代码等）为 HTML
  const html = tokens && this.parser
    ? this.parser.parseInline(tokens)
    : text;
  return `<h${depth} id="${id}">${html}</h${depth}>`;
};

// 代码块：高亮 + 语言标签 + 复制按钮 + 行号 + 标题 + 行高亮
renderer.code = ({ text, lang }: { text: string; lang?: string }) => {
  // 解析语言标识和元信息，如 ts{1,3-5} 或 ts title="app.ts" 或 ts{1,3-5} title="app.ts"
  let language = "";
  let displayLanguage = "code";
  let title = "";
  let highlightLines = new Set<number>();

  if (lang) {
    // 提取 title="xxx" 或 title='xxx' 或 title=filename.ext（无空格）
    const titleMatch = lang.match(/title=["']([^"']+)["']/) || lang.match(/title=([\w./-]+)/);
    if (titleMatch) title = titleMatch[1];

    // 提取 {1,3-5,8} 行高亮
    const hlMatch = lang.match(/\{([\d,\s-]+)\}/);
    if (hlMatch) {
      hlMatch[1].split(",").forEach((seg) => {
        seg = seg.trim();
        const rangeMatch = seg.match(/^(\d+)-(\d+)$/);
        if (rangeMatch) {
          const start = parseInt(rangeMatch[1]);
          const end = parseInt(rangeMatch[2]);
          for (let i = start; i <= end; i++) highlightLines.add(i);
        } else if (/^\d+$/.test(seg)) {
          highlightLines.add(parseInt(seg));
        }
      });
    }

    // 提取纯语言名（去掉 {n} 和 title=xxx）
    const pureLang = lang
      .replace(/\{[\d,\s-]+\}/, "")
      .replace(/title=["'][^"']+["']/, "")
      .replace(/title=[\w./-]+/, "")
      .trim();
    if (pureLang) {
      displayLanguage = pureLang;
      language = hljs.getLanguage(pureLang) ? pureLang : "";
    }
  }

  const copyIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
  const copyBtn = `<button class="copy-code-btn" aria-label="复制代码">${copyIcon}</button>`;

  // Mermaid 围栏块：保留转义源码作为加载前 / 失败 / 非 JS 环境的优雅降级，客户端按需异步替换为 SVG
  if (displayLanguage.toLowerCase() === "mermaid") {
    const headerLabel = title || "mermaid";
    const header = title
      ? `<div class="code-title-bar"><span class="code-title-dots"><span></span><span></span><span></span></span><span class="code-title-text">${escapeHtml(headerLabel)}</span>${copyBtn}</div>`
      : `<div class="code-header"><span class="code-lang">mermaid</span>${copyBtn}</div>`;
    return `<div class="code-block-wrapper has-header mermaid-block" data-mermaid-block>
      ${header}
      <div class="mermaid-diagram" data-mermaid-diagram hidden></div>
      <pre class="hljs mermaid-source"><code class="language-mermaid">${escapeHtml(text)}</code></pre>
    </div>`;
  }

  // 检测是否为 diff 语言（特殊高亮 +/- 行）
  const isDiff = language === "diff";

  const highlighted = language
    ? hljs.highlight(text, { language }).value
    : escapeHtml(text);

  // 拆分为行，生成行号和高亮标记
  const lines = highlighted.split("\n");
  const rawLines = text.split("\n");
  
  // 去掉末尾空行
  if (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();

  const showLineNumbers = lines.length > 1; // 单行不显示行号

  const codeLines = lines.map((line, i) => {
    const lineNum = i + 1;
    const isHighlighted = highlightLines.has(lineNum);

    // diff 高亮：检测原始文本行前缀
    const rawLine = rawLines[i] || "";
    let diffClass = "";
    if (isDiff) {
      if (rawLine.startsWith("+")) diffClass = " diff-add";
      else if (rawLine.startsWith("-")) diffClass = " diff-del";
    }

    const hlClass = isHighlighted ? " line-highlight" : "";
    const numHtml = showLineNumbers ? `<span class="line-number">${lineNum}</span>` : "";

    return `<span class="code-line${hlClass}${diffClass}">${numHtml}<span class="line-content">${line}</span></span>`;
  }).join("\n");


  const langLabel = `<span class="code-lang">${escapeHtml(language || displayLanguage)}</span>`;

  const hasTitle = title ? " has-title" : "";
  const hasLineNums = showLineNumbers ? " has-line-numbers" : "";

  if (title) {
    // 有标题时：标题栏（macOS 圆点 + 标题 + 复制按钮）
    const titleBar = `<div class="code-title-bar"><span class="code-title-dots"><span></span><span></span><span></span></span><span class="code-title-text">${escapeHtml(title)}</span>${copyBtn}</div>`;
    return `<div class="code-block-wrapper${hasTitle}${hasLineNums}">
      ${titleBar}
      <pre class="hljs"><code class="hljs language-${language || "text"}">${codeLines}</code></pre>
    </div>`;
  } else {
    // 无标题时：顶部信息栏（语言标签 + 复制按钮）
    const header = `<div class="code-header">${langLabel}${copyBtn}</div>`;
    return `<div class="code-block-wrapper has-header${hasLineNums}">
      ${header}
      <pre class="hljs"><code class="hljs language-${language || "text"}">${codeLines}</code></pre>
    </div>`;
  }
};

function normalizeImageHref(href: string): string {
  const trimmed = href.trim();
  if (/^\/\//.test(trimmed) || /^[a-z][a-z\d+.-]*:/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/uploads/")) return `/cdn${trimmed}`;
  if (trimmed.startsWith("uploads/")) return `/cdn/${trimmed}`;
  return trimmed;
}

// 图片/视频：懒加载 + 圆角 + 视频解析
renderer.image = ({ href, title, text }: { href: string; title?: string | null; text: string }) => {
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";

  const normalizedHref = normalizeImageHref(href);

  let mediaExtension = "";
  try {
    const videoUrl = new URL(normalizedHref, "https://monolith.local");
    const lastSegment = videoUrl.pathname.split("/").filter(Boolean).pop() || "";
    const dotIndex = lastSegment.lastIndexOf(".");
    mediaExtension = dotIndex >= 0 ? lastSegment.slice(dotIndex + 1).toLowerCase() : "";
  } catch {
    mediaExtension = "";
  }
  
  // 1. 直链视频支持
  if (["mp4", "webm", "ogg", "mov"].includes(mediaExtension)) {
    return `<figure class="md-figure md-video">
      <video src="${normalizedHref}" controls playsinline preload="metadata" class="w-full rounded-lg border border-border/20 shadow-lg bg-black/5"></video>
      ${text ? `<figcaption>${escapeHtml(text)}</figcaption>` : ""}
    </figure>`;
  }

  // 2. PDF 内嵌预览：桌面/平板用浏览器原生查看器，移动端回退为下载链接
  if (mediaExtension === "pdf") {
    const docTitle = text || "PDF 文档";
    const titleAttr = escapeHtml(docTitle);
    const pdfIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 15h8"/><path d="M8 11h2"/></svg>`;
    return `<figure class="md-figure md-pdf">
      <div class="relative w-full h-[800px] max-h-[80vh] rounded-lg overflow-hidden border border-border/20 shadow-lg hidden md:block">
        <iframe src="${normalizedHref}" title="${titleAttr}" loading="lazy" class="absolute inset-0 w-full h-full"></iframe>
      </div>
      <a href="${normalizedHref}" download target="_blank" rel="noopener noreferrer" class="md:hidden inline-flex items-center justify-center gap-2 rounded-md border border-border/20 bg-surface-container px-4 py-3 text-sm text-foreground-secondary shadow-e1 hover:text-foreground">${pdfIcon}打开 PDF 文档</a>
      ${text ? `<figcaption>${titleAttr}</figcaption>` : ""}
    </figure>`;
  }

  // 2. 哔哩哔哩 (Bilibili) 视频支持解析
  const bpxMatch = normalizedHref.match(/bilibili\.com\/video\/([a-zA-Z0-9]+)/i);
  if (bpxMatch) {
    const bvid = bpxMatch[1];
    return `<figure class="md-figure md-video">
      <div class="relative w-full aspect-video rounded-lg overflow-hidden border border-border/20 shadow-lg">
        <iframe src="//player.bilibili.com/player.html?bvid=${bvid}&page=1&high_quality=1&danmaku=0" loading="lazy" scrolling="no" border="0" frameborder="no" framespacing="0" allowfullscreen="true" class="absolute inset-0 w-full h-full"></iframe>
      </div>
      ${text ? `<figcaption>${escapeHtml(text)}</figcaption>` : ""}
    </figure>`;
  }

  // 3. YouTube 视频支持解析
  const ytMatch = normalizedHref.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
  if (ytMatch) {
    const ytid = ytMatch[1];
    return `<figure class="md-figure md-video">
      <div class="relative w-full aspect-video rounded-lg overflow-hidden border border-border/20 shadow-lg">
        <iframe src="https://www.youtube.com/embed/${ytid}" loading="lazy" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen class="absolute inset-0 w-full h-full"></iframe>
      </div>
      ${text ? `<figcaption>${escapeHtml(text)}</figcaption>` : ""}
    </figure>`;
  }

  // 默认图片渲染 — 懒加载 + 渐进淡入
  return `<figure class="md-figure"><img src="${normalizedHref}" alt="${escapeHtml(text)}" loading="lazy" decoding="async" data-lazy-img${titleAttr} class="lazy-img"/>${text ? `<figcaption>${escapeHtml(text)}</figcaption>` : ""}</figure>`;
};

// 表格：响应式包裹（兼容 marked v15+ 的 token 结构）
renderer.table = function (token: any) {
  // marked v15+ 传入的是 token 对象，header 和 rows 是嵌套 Token 数组
  // 需要手动构建 HTML 表格
  let headerHtml = "";
  let bodyHtml = "";

  // 处理表头
  if (token.header && Array.isArray(token.header)) {
    headerHtml = "<tr>" + token.header.map((cell: any) => {
      const align = cell.align ? ` style="text-align:${cell.align}"` : "";
      const cellText = cell.tokens
        ? this.parser.parseInline(cell.tokens)
        : (typeof cell.text === "string" ? cell.text : "");
      return `<th${align}>${cellText}</th>`;
    }).join("") + "</tr>";
  } else if (typeof token.header === "string") {
    headerHtml = token.header;
  }

  // 处理表体
  if (token.rows && Array.isArray(token.rows)) {
    bodyHtml = token.rows.map((row: any) => {
      if (!Array.isArray(row)) return typeof row === "string" ? row : "";
      return "<tr>" + row.map((cell: any) => {
        const align = cell.align ? ` style="text-align:${cell.align}"` : "";
        const cellText = cell.tokens
          ? this.parser.parseInline(cell.tokens)
          : (typeof cell.text === "string" ? cell.text : "");
        return `<td${align}>${cellText}</td>`;
      }).join("") + "</tr>";
    }).join("");
  } else if (typeof token.body === "string") {
    bodyHtml = token.body;
  }

  return `<div class="table-wrapper"><table><thead>${headerHtml}</thead><tbody>${bodyHtml}</tbody></table></div>`;
};

// 链接：外部链接自动 target="_blank"（兼容 marked v15 token 结构）
renderer.link = function (token: any) {
  const href = token.href || '';
  // 防止 javascript: URI XSS
  if (/^\s*javascript:/i.test(href)) return escapeHtml(token.text || href);
  const title = token.title || '';
  const text = token.tokens && this.parser
    ? this.parser.parseInline(token.tokens)
    : (token.text || '');
  const isExternal = href.startsWith("http");
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
  const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
  return `<a href="${href}"${titleAttr}${externalAttrs}>${text}</a>`;
};

marked.setOptions({
  renderer,
  gfm: true,
  breaks: false,
});

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type KatexRenderer = typeof import("katex")["default"];

let katexModule: KatexRenderer | null = null;
let katexPromise: Promise<KatexRenderer> | null = null;

export function isKatexLoaded(): boolean {
  return katexModule !== null;
}

export async function ensureKatexLoaded(): Promise<KatexRenderer> {
  if (katexModule) return katexModule;
  if (!katexPromise) {
    katexPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ])
      .then(([mod]) => {
        katexModule = mod.default;
        return katexModule;
      })
      .catch((err) => {
        katexPromise = null;
        throw err;
      });
  }
  return katexPromise;
}

function renderMathWithLoadedKatex(md: string, katex: KatexRenderer): string {
  return replaceMathFormulas(md, (tex, displayMode) => {
    try {
      return katex.renderToString(tex, { displayMode, throwOnError: false });
    } catch {
      return displayMode
        ? `<pre class="math-error">${escapeHtml(tex)}</pre>`
        : `<code class="math-error">${escapeHtml(tex)}</code>`;
    }
  });
}

export function hasMermaidBlock(md: string): boolean {
  if (!md) return false;
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (/^(`{3,}|~{3,})\s*mermaid(?:\s|$|\{)/i.test(trimmed)) return true;
  }
  return false;
}

export interface RenderMarkdownOptions {
  /** 可选公开文章标题映射；若传入，则仅展开映射内存在的 [[slug]]（避免泄漏受锁/不存在文章） */
  wikilinkTitleMap?: ReadonlyMap<string, string>;
}

/**
 * 渲染 Markdown 为 HTML（已通过 DOMPurify 净化，防 XSS）
 * 若 KaTeX 尚未按需加载，则同步跳过公式渲染以保证首屏零阻塞；
 * 含数学公式的页面可调用 renderMarkdownAsync 完成懒加载后二次渲染。
 */
export function renderMarkdown(md: string, options?: RenderMarkdownOptions): string {
  const withWikilinks = options?.wikilinkTitleMap
    ? expandWikilinksToMarkdown(md, (slug) => options.wikilinkTitleMap!.get(slug) ?? null)
    : md;
  const mathProcessed = katexModule && hasMathFormula(withWikilinks)
    ? renderMathWithLoadedKatex(withWikilinks, katexModule)
    : withWikilinks;
  const raw = marked.parse(mathProcessed, { async: false }) as string;
  // 净化 HTML，允许 iframe（B站/YouTube 嵌入）和代码块复制按钮所需的 data 属性
  return DOMPurify.sanitize(raw, {
    ADD_TAGS: ["iframe", "video", "source", "figure", "figcaption",
      "math", "mrow", "mi", "mo", "mn", "msup", "msub", "mfrac",
      "mover", "munder", "msqrt", "mroot", "mtable", "mtr", "mtd",
      "mtext", "mspace", "annotation", "semantics", "mpadded",
      "menclose", "msubsup", "munderover", "mmultiscripts",
      "span"],
    ADD_ATTR: [
      "allow", "allowfullscreen", "frameborder", "scrolling",
      "playsinline", "preload", "controls",
      "loading", "decoding", "data-lazy-img",
      "data-mermaid-block", "data-mermaid-diagram", "hidden",
      "target", "rel", "download",
      "xmlns", "encoding", "mathvariant", "stretchy", "fence",
      "separator", "accent", "accentunder", "lspace", "rspace",
      "columnalign", "rowalign", "columnspacing", "rowspacing",
      "displaystyle", "scriptlevel", "minsize", "maxsize",
      "movablelimits", "symmetric", "linethickness", "columnspan",
      "rowspan", "depth", "height", "voffset", "width",
      "aria-hidden",
    ],
  });
}

export async function renderMarkdownAsync(md: string, options?: RenderMarkdownOptions): Promise<string> {
  if (hasMathFormula(md) && !katexModule) {
    await ensureKatexLoaded();
  }
  return renderMarkdown(md, options);
}


/* ── TOC 辅助函数 ─────────────────────────── */

export type TocHeading = {
  id: string;
  text: string;
  level: number;
};

/**
 * 从 Markdown 源文本中提取标题列表（h2-h4）
 * 用于生成 Table of Contents
 */
export function extractHeadings(md: string): TocHeading[] {
  const headings: TocHeading[] = [];
  // 匹配 Markdown 标题语法：## ~ ####
  const regex = /^(#{2,4})\s+(.+)$/gm;
  let match;
  while ((match = regex.exec(md)) !== null) {
    const level = match[1].length;
    const rawText = match[2].trim();
    // 去除 Markdown 行内格式（粗体、斜体、代码等）
    const plainText = rawText
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*(.*?)\*/g, "$1")
      .replace(/`(.*?)`/g, "$1")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1");
    headings.push({
      id: slugify(plainText),
      text: plainText,
      level,
    });
  }
  return headings;
}
