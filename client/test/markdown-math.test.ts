import { test } from "vitest";
import assert from "node:assert/strict";
import { hasMathFormula, replaceMathFormulas } from "../src/lib/markdown-math.ts";

test("hasMathFormula ignores fenced code blocks, inline code, and currency amounts", () => {
  assert.equal(hasMathFormula("Plain text without math"), false);
  assert.equal(hasMathFormula("```\n$E=mc^2$\n$$\nx+y\n$$\n```"), false);
  assert.equal(hasMathFormula("Inline code `$E=mc^2$` stays untouched"), false);
  assert.equal(hasMathFormula("花费 $5 到 $20 美元完成升级"), false);
  assert.equal(hasMathFormula("Price ranges from $5 to $20 or $5~$20"), false);
  assert.equal(hasMathFormula("单价 $100 左右"), false);
});

test("hasMathFormula and replaceMathFormulas handle valid inline and block math", () => {
  assert.equal(hasMathFormula("公式：$E=mc^2$ 与 $2x + 1$"), true);
  assert.equal(hasMathFormula("块级：\n$$\n\\int_0^1 x^2 dx\n$$"), true);

  const input = "价格 $5 到 $20 美元，公式 $E=mc^2$，行内代码 `$a+b$`，块级：\n$$a^2 + b^2 = c^2$$";
  const out = replaceMathFormulas(input, (tex, display) =>
    display ? `[DISPLAY:${tex}]` : `[INLINE:${tex}]`,
  );

  assert.match(out, /价格 \$5 到 \$20 美元/);
  assert.match(out, /\[INLINE:E=mc\^2\]/);
  assert.match(out, /`\$a\+b\$`/);
  assert.match(out, /\[DISPLAY:a\^2 \+ b\^2 = c\^2\]/);
});

test("rejected currency candidate does not swallow the opening delimiter of a following formula", () => {
  assert.equal(hasMathFormula("$5 and $x$"), true);
  assert.equal(hasMathFormula("$5~$20 和 $x+1$"), true);

  const render = (tex: string, display: boolean) =>
    display ? `[DISPLAY:${tex}]` : `[INLINE:${tex}]`;

  assert.equal(replaceMathFormulas("$5 and $x$", render), "$5 and [INLINE:x]");
  assert.equal(replaceMathFormulas("$5~$20 和 $x+1$", render), "$5~$20 和 [INLINE:x+1]");
  assert.equal(
    replaceMathFormulas("单价 $5，另有 $10 到 $20，公式 $a^2+b^2$", render),
    "单价 $5，另有 $10 到 $20，公式 [INLINE:a^2+b^2]",
  );
});
