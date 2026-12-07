/* ═══════════════════════════════════════════════════════════════════
   站内搜索辅助：LIKE 模式转义 + 正文命中摘要生成（纯函数，供适配器与单测共用）。
   ═══════════════════════════════════════════════════════════════════ */

/** 转义 LIKE 通配符（%、_）与转义符本身；必须与 SQL 中的 `ESCAPE '\'` 成对使用，
    否则用户输入的 `%` / `_` 会被当成通配符，`100%` 之类查询会命中全表。 */
export function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** 把正文窗口压成单行可读文本：去掉 Markdown 结构符，但保留代码与正文文字。
    有意不处理单 `*` / `_` 斜体——`snake_case` 这类标识符是技术博客的常见搜索目标，
    盲目去 `_*` 会把 `wait_until` 改写成 `waituntil`。 */
function toSnippetText(raw: string): string {
  return raw
    .replace(/```[^\n]*/g, " ")                // 围栏代码块的开合行（含语言标记）
    .replace(/~~~/g, " ")
    .replace(/^ {0,3}#{1,6}\s+/gm, "")         // 标题标记
    .replace(/^ {0,3}>\s?/gm, "")              // 引用标记
    .replace(/^ {0,3}[-*+]\s+/gm, "")          // 无序列表标记
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")       // 粗体
    .replace(/\*\*/g, "")                       // 窗口切在粗体中间时残留的单个 `**`
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1")     // 行内代码
    .replace(/`+/g, "")                         // 窗口切在行内代码中间时残留的反引号
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")  // 图片 → alt
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")   // 链接 → 文本
    .replace(/\s+/g, " ")
    .trim();
}

/** 正文命中摘要：取首次命中前后各 radius 个字符压成单行；正文未命中返回空串（调用方回退 excerpt）。 */
export function buildSearchSnippet(query: string, content: string, radius = 70): string {
  const needle = query.trim().toLowerCase();
  if (!needle || !content) return "";
  const haystack = content.toLowerCase();
  const index = haystack.indexOf(needle);
  if (index < 0) return "";

  const start = Math.max(0, index - radius);
  const end = Math.min(content.length, index + needle.length + radius);
  const text = toSnippetText(content.slice(start, end));
  if (!text) return "";
  return `${start > 0 ? "…" : ""}${text}${end < content.length ? "…" : ""}`;
}
