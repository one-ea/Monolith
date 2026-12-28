import { QUOTE_CARD_THEMES, wrapTextLines, type QuoteCardThemeId } from "@/lib/quote-card";
import { estimateReadingMinutes } from "@/lib/reading-mode";

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface SteleOgParams {
  siteTitle: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  readingMinutes: number;
  dateLabel: string;
  themeId: QuoteCardThemeId;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function renderSteleOgCanvas(canvas: HTMLCanvasElement, params: SteleOgParams): void {
  const palette = QUOTE_CARD_THEMES[params.themeId];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  canvas.width = OG_WIDTH;
  canvas.height = OG_HEIGHT;

  const fontStack =
    '"Space Grotesk", "Work Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const monoStack = 'ui-monospace, "SF Mono", "Cascadia Code", Consolas, monospace';

  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);

  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  for (let x = 0; x <= OG_WIDTH; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, OG_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= OG_HEIGHT; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(OG_WIDTH, y);
    ctx.stroke();
  }

  const inset = 44;
  const innerW = OG_WIDTH - inset * 2;
  const innerH = OG_HEIGHT - inset * 2;
  drawRoundedRect(ctx, inset, inset, innerW, innerH, 22);
  ctx.fillStyle = palette.surfaceBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, inset, inset, innerW, innerH, 22);
  ctx.clip();
  ctx.globalAlpha = 0.62;
  const baseX = OG_WIDTH - inset - 236;
  const baseY = OG_HEIGHT - inset - 74;
  ctx.fillStyle = palette.pillarLow;
  ctx.fillRect(baseX, baseY - 190, 52, 190);
  ctx.fillStyle = palette.pillarMid;
  ctx.fillRect(baseX + 68, baseY - 320, 52, 320);
  ctx.fillStyle = palette.pillarTop;
  ctx.fillRect(baseX + 136, baseY - 255, 52, 255);
  ctx.restore();

  const textX = inset + 64;
  const maxTextW = innerW - 340;

  let y = inset + 76;
  ctx.fillStyle = palette.accent;
  ctx.fillRect(textX, y - 13, 38, 5);
  ctx.font = `600 20px ${monoStack}`;
  ctx.fillStyle = palette.muted;
  const eyebrow = params.category
    ? `${params.siteTitle.toUpperCase()}  /  ${params.category}`
    : params.siteTitle.toUpperCase();
  ctx.fillText(eyebrow, textX + 52, y - 4);

  y += 88;
  ctx.font = `700 54px ${fontStack}`;
  ctx.fillStyle = palette.text;
  const titleLines = wrapTextLines(
    params.title.trim() || "Untitled Article",
    maxTextW,
    (sample) => ctx.measureText(sample).width,
    3,
  );
  for (const line of titleLines.lines) {
    ctx.fillText(line, textX, y);
    y += 72;
  }

  if (params.excerpt.trim()) {
    y += 8;
    ctx.font = `400 26px ${fontStack}`;
    ctx.fillStyle = palette.meta;
    const excerptLines = wrapTextLines(
      params.excerpt.trim(),
      maxTextW,
      (sample) => ctx.measureText(sample).width,
      2,
    );
    for (const line of excerptLines.lines) {
      ctx.fillText(line, textX, y);
      y += 40;
    }
  }

  const footerY = OG_HEIGHT - inset - 52;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(textX, footerY - 38);
  ctx.lineTo(OG_WIDTH - inset - 64, footerY - 38);
  ctx.stroke();

  ctx.font = `500 20px ${monoStack}`;
  ctx.fillStyle = palette.muted;
  const tagsText = params.tags
    .slice(0, 3)
    .map((tag) => `#${tag}`)
    .join("  ");
  const metaLeft = `${params.dateLabel}  ·  ${params.readingMinutes} min read`;
  ctx.fillText(metaLeft, textX, footerY);
  if (tagsText) {
    const tagWidth = ctx.measureText(tagsText).width;
    ctx.fillStyle = palette.accent;
    ctx.fillText(tagsText, Math.max(textX + 380, OG_WIDTH - inset - 64 - tagWidth), footerY);
  }
}

export async function generateSteleOgFile(input: {
  siteTitle: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  dateLabel?: string;
  themeId?: QuoteCardThemeId;
}): Promise<File> {
  const canvas = document.createElement("canvas");
  renderSteleOgCanvas(canvas, {
    siteTitle: input.siteTitle || "Monolith",
    title: input.title,
    excerpt: input.excerpt,
    category: input.category,
    tags: input.tags,
    readingMinutes: estimateReadingMinutes(input.content),
    dateLabel: input.dateLabel || new Date().toISOString().slice(0, 10),
    themeId: input.themeId || "obsidian",
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("生成 OG PNG 失败");
  const safeSlug = (input.slug || "post").replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 64) || "post";
  return new File([blob], `og-${safeSlug}.png`, { type: "image/png" });
}
