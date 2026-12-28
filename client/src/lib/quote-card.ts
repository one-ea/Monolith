export const MIN_QUOTE_LENGTH = 8;
export const MAX_QUOTE_LENGTH = 280;

export type QuoteCardThemeId = "obsidian" | "porcelain" | "paper";

export interface QuoteCardPalette {
  id: QuoteCardThemeId;
  label: string;
  canvasBg: string;
  surfaceBg: string;
  border: string;
  pillarTop: string;
  pillarMid: string;
  pillarLow: string;
  quoteMark: string;
  text: string;
  meta: string;
  muted: string;
  accent: string;
}

export const QUOTE_CARD_THEMES: Record<QuoteCardThemeId, QuoteCardPalette> = {
  obsidian: {
    id: "obsidian",
    label: "石碑暗",
    canvasBg: "#0d1117",
    surfaceBg: "#161b22",
    border: "rgba(240, 246, 252, 0.14)",
    pillarTop: "rgba(240, 246, 252, 0.16)",
    pillarMid: "rgba(240, 246, 252, 0.10)",
    pillarLow: "rgba(240, 246, 252, 0.06)",
    quoteMark: "rgba(88, 166, 255, 0.55)",
    text: "#e6edf3",
    meta: "#c9d1d9",
    muted: "#8b949e",
    accent: "#58a6ff",
  },
  porcelain: {
    id: "porcelain",
    label: "极简亮",
    canvasBg: "#f6f8fa",
    surfaceBg: "#ffffff",
    border: "rgba(31, 35, 40, 0.12)",
    pillarTop: "rgba(31, 35, 40, 0.10)",
    pillarMid: "rgba(31, 35, 40, 0.06)",
    pillarLow: "rgba(31, 35, 40, 0.04)",
    quoteMark: "rgba(9, 105, 218, 0.48)",
    text: "#1f2328",
    meta: "#31363f",
    muted: "#59636e",
    accent: "#0969da",
  },
  paper: {
    id: "paper",
    label: "纸感暖",
    canvasBg: "#efe6da",
    surfaceBg: "#faf4ec",
    border: "rgba(91, 74, 58, 0.18)",
    pillarTop: "rgba(91, 74, 58, 0.12)",
    pillarMid: "rgba(91, 74, 58, 0.08)",
    pillarLow: "rgba(91, 74, 58, 0.05)",
    quoteMark: "rgba(130, 79, 36, 0.48)",
    text: "#2f2319",
    meta: "#4a3c31",
    muted: "#6b5746",
    accent: "#824f24",
  },
};

export function normalizeQuoteText(raw: string, maxLength = MAX_QUOTE_LENGTH): {
  text: string;
  truncated: boolean;
} {
  const collapsed = (raw || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");

  if (!collapsed) return { text: "", truncated: false };
  const chars = Array.from(collapsed);
  if (chars.length <= maxLength) {
    return { text: collapsed, truncated: false };
  }
  return {
    text: `${chars.slice(0, maxLength).join("").trimEnd()}…`,
    truncated: true,
  };
}

/** 编码 Text Fragment 片段，额外转义 `-` 与 `,`（规范要求） */
function encodeTextFragmentPart(value: string): string {
  return encodeURIComponent(value)
    .replace(/-/g, "%2D")
    .replace(/,/g, "%2C");
}

/**
 * 构建引文直链：优先生成 W3C Text Fragments（#:~:text=...），
 * 无合适文本时回退到所在章节 #headingId，最后回退原 URL。
 */
export function buildQuoteAnchorUrl(
  baseUrl: string,
  quoteText: string,
  headingId?: string | null,
): string {
  const cleanBase = (baseUrl || "").split("#")[0];
  if (!cleanBase) return "";

  const singleLine = normalizeQuoteText(quoteText, MAX_QUOTE_LENGTH).text.replace(/\n+/g, " ").trim();
  // Text Fragment 对纯短单句最稳健；超长多段取首尾短语作为范围锚点
  if (singleLine.length >= MIN_QUOTE_LENGTH) {
    const wordsOrChars = Array.from(singleLine);
    const fragment =
      wordsOrChars.length <= 42
        ? encodeTextFragmentPart(singleLine)
        : `${encodeTextFragmentPart(wordsOrChars.slice(0, 18).join("").trim())},${encodeTextFragmentPart(wordsOrChars.slice(-18).join("").trim())}`;
    return `${cleanBase}#:~:text=${fragment}`;
  }

  const safeHeading = (headingId || "").trim().replace(/^#+/, "");
  if (safeHeading) {
    return `${cleanBase}#${encodeURIComponent(safeHeading)}`;
  }
  return cleanBase;
}

export function buildMarkdownQuote(quoteText: string, title: string, url: string): string {
  const normalized = normalizeQuoteText(quoteText, MAX_QUOTE_LENGTH).text;
  const quoted = normalized
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  const safeTitle = (title || "Monolith").replace(/[[\]]/g, "");
  return `${quoted}\n\n— [${safeTitle}](${url})`;
}

/**
 * 按真实宽度测量函数中英混排换行，兼容无空格长英文和显式换行符。
 */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  measureWidth: (sample: string) => number,
  maxLines = 12,
): { lines: string[]; truncated: boolean } {
  const paragraphs = (text || "").replace(/\r\n?/g, "\n").split("\n");
  const lines: string[] = [];
  let truncated = false;

  const isAsciiWordChar = (ch: string) => /[A-Za-z0-9'_-]/.test(ch);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      continue;
    }

    // 切分为英文整词、空白或单个中文/标点字符，避免把英文单词从中间劈开
    const tokens: string[] = [];
    let buffer = "";
    for (const ch of Array.from(trimmed)) {
      if (isAsciiWordChar(ch)) {
        buffer += ch;
      } else {
        if (buffer) {
          tokens.push(buffer);
          buffer = "";
        }
        tokens.push(ch);
      }
    }
    if (buffer) tokens.push(buffer);

    let current = "";
    for (const token of tokens) {
      const candidate = current ? `${current}${token}` : token.trimStart();
      if (measureWidth(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current.trimEnd());
        if (lines.length >= maxLines) {
          truncated = true;
          break;
        }
      }
      const cleanToken = token.trimStart();
      if (measureWidth(cleanToken) <= maxWidth) {
        current = cleanToken;
      } else {
        // 单个超长词（如 URL 或长标识符）按字符兜底断行
        let chunk = "";
        for (const ch of Array.from(cleanToken)) {
          const next = chunk + ch;
          if (chunk && measureWidth(next) > maxWidth) {
            lines.push(chunk);
            if (lines.length >= maxLines) {
              truncated = true;
              break;
            }
            chunk = ch;
          } else {
            chunk = next;
          }
        }
        if (truncated) break;
        current = chunk;
      }
    }

    if (truncated) break;
    if (current.trim()) {
      lines.push(current.trimEnd());
      if (lines.length >= maxLines) {
        truncated = para !== paragraphs[paragraphs.length - 1];
        break;
      }
    }
  }

  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  if (truncated && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[….\s]+$/, "")}…`;
  }

  return { lines, truncated };
}
