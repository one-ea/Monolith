import { useEffect, useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Icon } from "@/components/ui/icon";
import { stepLightboxIndex, type LightboxImageItem } from "@/lib/prose-images";

interface ImageLightboxProps {
  images: LightboxImageItem[];
  index: number | null;
  onIndexChange: (next: number | null) => void;
}

/**
 * 正文图片全屏灯箱（复用 Base UI Dialog 的焦点管理 / ESC / 滚动锁定）。
 * 适配 375×568 窄屏：顶部操作栏与底部字幕独立占位，避免裁剪与遮挡。
 */
export function ImageLightbox({ images, index, onIndexChange }: ImageLightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const open = index !== null && images.length > 0;
  const activeIndex = open ? Math.min(Math.max(index, 0), images.length - 1) : 0;
  const current = open ? images[activeIndex] : null;
  const hasMultiple = images.length > 1;

  useEffect(() => {
    setZoomed(false);
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open || !hasMultiple) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onIndexChange(stepLightboxIndex(activeIndex, -1, images.length));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onIndexChange(stepLightboxIndex(activeIndex, 1, images.length));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, hasMultiple, images.length, onIndexChange, open]);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onIndexChange(null);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/88 transition-opacity duration-(--motion-normal) ease-(--ease-standard) data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-md print:hidden" />
        <DialogPrimitive.Popup
          aria-label="图片预览灯箱"
          className="fixed inset-0 z-50 flex flex-col justify-between p-[12px] pb-[max(12px,env(safe-area-inset-bottom))] text-white outline-none sm:p-[20px] print:hidden"
        >
          <DialogPrimitive.Title className="sr-only">
            {current?.alt || "文章图片预览"}
          </DialogPrimitive.Title>

          {/* 顶部工具栏 */}
          <div className="flex shrink-0 items-center justify-between gap-[12px]">
            <span className="font-mono text-[12px] tabular-nums text-white/90">
              {open ? `${activeIndex + 1} / ${images.length}` : ""}
            </span>
            <div className="flex items-center gap-[8px]">
              <button
                type="button"
                onClick={() => setZoomed((prev) => !prev)}
                className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-md border border-white/20 bg-black/55 text-white transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label={zoomed ? "还原图片尺寸" : "放大查看图片"}
                title={zoomed ? "还原尺寸" : "放大查看"}
              >
                <Icon name={zoomed ? "minimize-2" : "maximize-2"} className="h-[16px] w-[16px]" />
              </button>
              {current && (
                <a
                  href={current.src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-md border border-white/20 bg-black/55 text-white transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="在新标签页打开原图"
                  title="查看原图"
                >
                  <Icon name="external-link" className="h-[16px] w-[16px]" />
                </a>
              )}
              <DialogPrimitive.Close
                className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-md border border-white/20 bg-black/55 text-white transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label="关闭图片预览"
              >
                <Icon name="x" className="h-[18px] w-[18px]" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* 中央图像区 */}
          <div
            className="relative my-[12px] flex min-h-0 flex-1 items-center justify-center overflow-auto"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                onIndexChange(null);
              }
            }}
          >
            {hasMultiple && (
              <button
                type="button"
                onClick={() => onIndexChange(stepLightboxIndex(activeIndex, -1, images.length))}
                className="absolute left-[4px] top-1/2 z-10 inline-flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:left-[12px]"
                aria-label="上一张图片"
              >
                <Icon name="chevron-left" className="h-[20px] w-[20px]" />
              </button>
            )}

            {current && (
              <img
                src={current.src}
                alt={current.alt || "文章插图"}
                onClick={() => setZoomed((prev) => !prev)}
                className={
                  zoomed
                    ? "max-h-none max-w-none cursor-zoom-out rounded-md bg-black/20 object-contain"
                    : "max-h-full max-w-full cursor-zoom-in rounded-md object-contain shadow-2xl"
                }
              />
            )}

            {hasMultiple && (
              <button
                type="button"
                onClick={() => onIndexChange(stepLightboxIndex(activeIndex, 1, images.length))}
                className="absolute right-[4px] top-1/2 z-10 inline-flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:right-[12px]"
                aria-label="下一张图片"
              >
                <Icon name="chevron-right" className="h-[20px] w-[20px]" />
              </button>
            )}
          </div>

          {/* 底部字幕 */}
          <div className="flex shrink-0 flex-col items-center gap-[4px] text-center">
            {current?.alt ? (
              <p className="max-w-[720px] break-words text-[13px] leading-[1.6] text-white/95">
                {current.alt}
              </p>
            ) : (
              <p className="text-[12px] text-white/75">
                {hasMultiple ? "使用 ← / → 切换图片，ESC 关闭" : "点击图片缩放，ESC 关闭"}
              </p>
            )}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
