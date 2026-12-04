/**
 * Markdown LaTeX 公式识别与替换纯函数模块（无 DOM / KaTeX 运行时依赖，便于单测）
 */

function protectCodeBlocks(md: string): { masked: string; preserved: string[] } {
  const preserved: string[] = [];
  const ph = (s: string) => {
    preserved.push(s);
    return `\x00MATH_GUARD_${preserved.length - 1}\x00`;
  };
  let masked = md.replace(/```[\s\S]*?```/g, ph);
  masked = masked.replace(/`[^`]+`/g, ph);
  return { masked, preserved };
}

function isValidInlineMathMatch(tex: string, source: string, matchEndIndex: number): boolean {
  // Pandoc tex_math_dollars 规则：开/闭分隔符内侧不能有空白，且闭分隔符后不能紧跟数字，避免误伤 "$5 到 $20"
  if (!tex || /^\s/.test(tex) || /\s$/.test(tex)) return false;
  const nextChar = source[matchEndIndex];
  if (nextChar && nextChar >= "0" && nextChar <= "9") return false;
  return true;
}

export function hasMathFormula(md: string): boolean {
  if (!md || !md.includes("$")) return false;
  const { masked } = protectCodeBlocks(md);
  if (/\$\$([\s\S]+?)\$\$/.test(masked)) return true;

  const inlineRegex = /(?<!\\)\$([^$\n]+?)\$/g;
  let match: RegExpExecArray | null;
  while ((match = inlineRegex.exec(masked)) !== null) {
    if (isValidInlineMathMatch(match[1], masked, match.index + match[0].length)) {
      return true;
    }
  }
  return false;
}

export function replaceMathFormulas(
  md: string,
  renderFormula: (tex: string, displayMode: boolean) => string,
): string {
  const { masked, preserved } = protectCodeBlocks(md);

  let out = masked.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex: string) =>
    renderFormula(tex.trim(), true),
  );

  out = out.replace(/(?<!\\)\$([^$\n]+?)\$/g, (full: string, tex: string, offset: number, source: string) => {
    if (!isValidInlineMathMatch(tex, source, offset + full.length)) {
      return full;
    }
    return renderFormula(tex.trim(), false);
  });

  return out.replace(/\x00MATH_GUARD_(\d+)\x00/g, (_, idx: string) => preserved[parseInt(idx, 10)]);
}
