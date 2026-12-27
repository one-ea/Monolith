import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { QUOTE_CARD_THEMES, wrapTextLines, type QuoteCardThemeId } from "@/lib/quote-card";
import { estimateReadingMinutes } from "@/lib/reading-mode";

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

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

function renderSteleOgCanvas(
  canvas: HTMLCanvasElement,
  params: {
    siteTitle: string;
    title: string;
    excerpt: string;
    category: string;
    tags: string[];
    readingMinutes: number;
    dateLabel: string;
    themeId: QuoteCardThemeId;
  },
) {
  const palette = QUOTE_CARD_THEMES[params.themeId];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  canvas.width = OG_WIDTH;
  canvas.height = OG_HEIGHT;

  const fontStack =
    '"Space Grotesk", "Work Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const monoStack = 'ui-monospace, "SF Mono", "Cascadia Code", Consolas, monospace';

  // 外层画布与网格纹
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

  // 主石碑面板
  const inset = 44;
  const innerW = OG_WIDTH - inset * 2;
  const innerH = OG_HEIGHT - inset * 2;
  drawRoundedRect(ctx, inset, inset, innerW, innerH, 22);
  ctx.fillStyle = palette.surfaceBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // 右侧三柱石碑几何标志（轻微压低透明度，避免与右侧标签文字争抢对比度）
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

  // 顶部品牌标与分类
  let y = inset + 76;
  ctx.fillStyle = palette.accent;
  ctx.fillRect(textX, y - 13, 38, 5);
  ctx.font = `600 20px ${monoStack}`;
  ctx.fillStyle = palette.muted;
  const eyebrow = params.category
    ? `${params.siteTitle.toUpperCase()}  /  ${params.category}`
    : params.siteTitle.toUpperCase();
  ctx.fillText(eyebrow, textX + 52, y - 4);

  // 主标题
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

  // 摘要（最多 2 行）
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

  // 底部标签与元信息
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

function OgPreviewCanvas({
  canvasRef,
  siteTitle,
  title,
  excerpt,
  category,
  tags,
  readingMinutes,
  dateLabel,
  themeId,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  siteTitle: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  readingMinutes: number;
  dateLabel: string;
  themeId: QuoteCardThemeId;
}) {
  useEffect(() => {
    if (!canvasRef.current) return;
    renderSteleOgCanvas(canvasRef.current, {
      siteTitle,
      title,
      excerpt,
      category,
      tags,
      readingMinutes,
      dateLabel,
      themeId,
    });
  }, [canvasRef, category, dateLabel, excerpt, readingMinutes, siteTitle, tags, themeId, title]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="石碑 OG 分享封面预览"
      className="block h-auto w-full"
    />
  );
}

interface OgGeneratorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteTitle: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  isLocked: boolean;
  onUploadGenerated: (file: File) => Promise<void>;
}

export function OgGeneratorDialog({
  open,
  onOpenChange,
  siteTitle,
  slug,
  title,
  excerpt,
  content,
  category,
  tags,
  isLocked,
  onUploadGenerated,
}: OgGeneratorDialogProps) {
  const [themeId, setThemeId] = useState<QuoteCardThemeId>("obsidian");
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const readingMinutes = estimateReadingMinutes(content);
  const dateLabel = new Date().toISOString().slice(0, 10);

  const exportBlob = useCallback(async (): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }, []);

  const handleDownload = useCallback(async () => {
    const blob = await exportBlob();
    if (!blob) {
      setStatus("生成 PNG 失败，请重试");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `og-${slug || "post"}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("已下载 1200×630 PNG");
  }, [exportBlob, slug]);

  const handleApplyCover = useCallback(async () => {
    if (isLocked) return;
    setUploading(true);
    setStatus("");
    try {
      const blob = await exportBlob();
      if (!blob) throw new Error("生成 PNG 失败");
      const file = new File([blob], `og-${slug || "post"}.png`, { type: "image/png" });
      await onUploadGenerated(file);
      onOpenChange(false);
    } catch {
      setStatus("上传失败，请检查存储配置或先下载本地 PNG");
    } finally {
      setUploading(false);
    }
  }, [exportBlob, isLocked, onOpenChange, onUploadGenerated, slug]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[700px]">
        <DialogHeader>
          <DialogTitle>石碑 OG 分享封面</DialogTitle>
          <DialogDescription>
            浏览器本地渲染 1200×630 PNG（零依赖、无外部字体上传），兼容微信、X 与 Telegram 卡片预览。
          </DialogDescription>
        </DialogHeader>

        {isLocked && (
          <div className="rounded-md border border-amber-600/35 bg-amber-500/10 px-[12px] py-[10px] text-[12px] leading-[1.6] text-amber-800 dark:border-amber-500/35 dark:text-amber-200">
            当前文章受访问锁保护，为防止标题与摘要外泄，已禁用一键上传为公开封面；你仍可下载到本地自行保管。
          </div>
        )}

        <div className="flex flex-wrap items-center gap-[8px]" role="group" aria-label="OG 封面底色">
          {(Object.keys(QUOTE_CARD_THEMES) as QuoteCardThemeId[]).map((id) => {
            const preset = QUOTE_CARD_THEMES[id];
            const active = themeId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setThemeId(id)}
                aria-pressed={active}
                className={`inline-flex min-h-[36px] items-center gap-[6px] rounded-md border px-[12px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  active
                    ? "border-primary bg-accent font-medium text-foreground"
                    : "border-border/40 bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-[10px] w-[10px] rounded-full border border-foreground/35"
                  style={{ backgroundColor: preset.canvasBg }}
                />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-md border border-border/30 bg-muted/20">
          {open ? (
            <OgPreviewCanvas
              canvasRef={canvasRef}
              siteTitle={siteTitle}
              title={title}
              excerpt={excerpt}
              category={category}
              tags={tags}
              readingMinutes={readingMinutes}
              dateLabel={dateLabel}
              themeId={themeId}
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-[10px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button
              type="button"
              variant="primary"
              disabled={isLocked || uploading}
              loading={uploading}
              onClick={() => void handleApplyCover()}
              className="min-h-[40px] gap-[6px]"
            >
              {!uploading && <Icon name="upload" className="h-[14px] w-[14px]" />}
              上传并设为封面
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDownload()}
              className="min-h-[40px] gap-[6px]"
            >
              <Icon name="download" className="h-[14px] w-[14px]" />
              下载 PNG
            </Button>
          </div>
          {status && (
            <span className="text-[12px] text-muted-foreground" role="status">
              {status}
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
