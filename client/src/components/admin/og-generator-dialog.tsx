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
import { QUOTE_CARD_THEMES, type QuoteCardThemeId } from "@/lib/quote-card";
import { renderSteleOgCanvas } from "@/lib/og-render";
import { estimateReadingMinutes } from "@/lib/reading-mode";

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
