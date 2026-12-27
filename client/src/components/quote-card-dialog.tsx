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
import {
  buildMarkdownQuote,
  buildQuoteAnchorUrl,
  MIN_QUOTE_LENGTH,
  normalizeQuoteText,
  QUOTE_CARD_THEMES,
  wrapTextLines,
  type QuoteCardThemeId,
} from "@/lib/quote-card";

export interface SelectedQuoteState {
  text: string;
  truncated: boolean;
  headingId: string | null;
  top: number;
  left: number;
}

function getNearestHeadingId(node: Node | null, container: HTMLElement): string | null {
  const startEl = node instanceof HTMLElement ? node : node?.parentElement;
  if (!startEl || !container.contains(startEl)) return null;

  const headings = Array.from(container.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id], h4[id]"));
  let nearest: string | null = null;
  for (const heading of headings) {
    const position = heading.compareDocumentPosition(startEl);
    // DOCUMENT_POSITION_FOLLOWING (4) 表示 startEl 位于 heading 之后
    if (position & Node.DOCUMENT_POSITION_FOLLOWING || heading.contains(startEl)) {
      nearest = heading.id || nearest;
    } else {
      break;
    }
  }
  return nearest;
}

interface SelectionQuoteToolbarProps {
  containerRef: RefObject<HTMLElement | null>;
  title: string;
  pageUrl: string;
  onOpenCard: (quote: SelectedQuoteState) => void;
}

/**
 * 划词「刻字」浮动工具栏：仅在已解锁正文区域且选区非代码/表单/链接时出现。
 * 移动端视口固定于底部，避免遮挡系统原生复制菜单。
 */
export function SelectionQuoteToolbar({
  containerRef,
  title,
  pageUrl,
  onOpenCard,
}: SelectionQuoteToolbarProps) {
  const [selection, setSelection] = useState<SelectedQuoteState | null>(null);
  const [feedback, setFeedback] = useState<"quote" | "link" | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const clearFeedbackSoon = useCallback((kind: "quote" | "link") => {
    setFeedback(kind);
    if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedback(null), 1600);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let debounceTimer: number | null = null;

    const inspectSelection = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelection(null);
        return;
      }

      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setSelection(null);
        return;
      }

      const startEl =
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement;
      if (startEl?.closest("pre, code, button, input, textarea, select, .code-block-wrapper, .no-quote")) {
        setSelection(null);
        return;
      }

      const normalized = normalizeQuoteText(sel.toString());
      if (Array.from(normalized.text).length < MIN_QUOTE_LENGTH) {
        setSelection(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setSelection(null);
        return;
      }

      const clampedLeft = Math.min(Math.max(rect.left + rect.width / 2, 160), window.innerWidth - 160);
      const preferredTop = rect.top - 52;
      const safeTop = preferredTop >= 72 ? preferredTop : Math.min(rect.bottom + 12, window.innerHeight - 64);

      setSelection({
        text: normalized.text,
        truncated: normalized.truncated,
        headingId: getNearestHeadingId(range.startContainer, container),
        top: safeTop,
        left: clampedLeft,
      });
    };

    const scheduleInspect = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(inspectSelection, 120);
    };

    const handleScrollOrResize = () => {
      setSelection((prev) => (prev ? null : prev));
    };

    document.addEventListener("selectionchange", scheduleInspect);
    document.addEventListener("mouseup", scheduleInspect);
    document.addEventListener("keyup", scheduleInspect);
    window.addEventListener("resize", handleScrollOrResize, { passive: true });
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      document.removeEventListener("selectionchange", scheduleInspect);
      document.removeEventListener("mouseup", scheduleInspect);
      document.removeEventListener("keyup", scheduleInspect);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [containerRef]);

  if (!selection) return null;

  const anchorUrl = buildQuoteAnchorUrl(pageUrl, selection.text, selection.headingId);

  const handleCopyMarkdown = () => {
    const md = buildMarkdownQuote(selection.text, title, anchorUrl);
    navigator.clipboard.writeText(md).then(() => clearFeedbackSoon("quote")).catch(() => {});
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(anchorUrl).then(() => clearFeedbackSoon("link")).catch(() => {});
  };

  return (
    <div
      role="toolbar"
      aria-label="选中文本引用工具栏"
      style={{ top: `${selection.top}px`, left: `${selection.left}px` }}
      className="fixed z-40 flex items-center gap-[4px] rounded-md border border-border/50 bg-popover/95 p-[4px] text-popover-foreground shadow-e3 supports-backdrop-filter:backdrop-blur-md max-sm:!bottom-[16px] max-sm:!left-1/2 max-sm:!top-auto max-sm:-translate-x-1/2 sm:-translate-x-1/2 print:hidden"
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        onClick={() => {
          onOpenCard(selection);
          window.getSelection()?.removeAllRanges();
          setSelection(null);
        }}
        className="inline-flex min-h-[40px] items-center gap-[6px] whitespace-nowrap rounded-sm px-[10px] text-[12px] font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[34px]"
      >
        <Icon name="quote" className="h-[13px] w-[13px]" />
        <span>引用卡</span>
      </button>
      <span aria-hidden="true" className="h-[16px] w-[1px] bg-border/50" />
      <button
        type="button"
        onClick={handleCopyMarkdown}
        className="inline-flex min-h-[40px] items-center gap-[6px] whitespace-nowrap rounded-sm px-[10px] text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[34px]"
      >
        <Icon name={feedback === "quote" ? "check" : "copy"} className="h-[13px] w-[13px]" />
        <span>{feedback === "quote" ? "已复制" : "引文"}</span>
      </button>
      <button
        type="button"
        onClick={handleCopyLink}
        className="inline-flex min-h-[40px] items-center gap-[6px] whitespace-nowrap rounded-sm px-[10px] text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[34px]"
      >
        <Icon name={feedback === "link" ? "check" : "link2"} className="h-[13px] w-[13px]" />
        <span>{feedback === "link" ? "已复制" : "直链"}</span>
      </button>
    </div>
  );
}

interface QuoteCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quote: SelectedQuoteState | null;
  siteTitle: string;
  postTitle: string;
  postSlug: string;
  dateLabel: string;
  pageUrl: string;
}

const CARD_WIDTH = 1080;
const CARD_PADDING = 76;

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

function renderQuoteCard(
  canvas: HTMLCanvasElement,
  params: {
    text: string;
    siteTitle: string;
    postTitle: string;
    dateLabel: string;
    hostPath: string;
    themeId: QuoteCardThemeId;
  },
) {
  const palette = QUOTE_CARD_THEMES[params.themeId];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const fontStack =
    '"Work Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const monoStack = 'ui-monospace, "SF Mono", "Cascadia Code", Consolas, monospace';

  const contentWidth = CARD_WIDTH - CARD_PADDING * 2 - 96;
  const quoteFontSize = 38;
  const quoteLineHeight = 68;
  ctx.font = `500 ${quoteFontSize}px ${fontStack}`;
  const wrappedQuote = wrapTextLines(
    params.text,
    contentWidth,
    (sample) => ctx.measureText(sample).width,
    11,
  );

  const titleFontSize = 28;
  ctx.font = `600 ${titleFontSize}px ${fontStack}`;
  const wrappedTitle = wrapTextLines(
    params.postTitle,
    contentWidth,
    (sample) => ctx.measureText(sample).width,
    2,
  );

  const quoteBlockHeight = Math.max(wrappedQuote.lines.length, 1) * quoteLineHeight;
  const titleBlockHeight = Math.max(wrappedTitle.lines.length, 1) * 42;
  const cardHeight = Math.max(660, 148 + 72 + quoteBlockHeight + 80 + titleBlockHeight + 132);

  canvas.width = CARD_WIDTH;
  canvas.height = cardHeight;

  // 外层画布底色
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, CARD_WIDTH, cardHeight);

  // 内层石碑卡面
  const inset = 40;
  const innerW = CARD_WIDTH - inset * 2;
  const innerH = cardHeight - inset * 2;
  drawRoundedRect(ctx, inset, inset, innerW, innerH, 24);
  ctx.fillStyle = palette.surfaceBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // 右下角克制的三柱石碑几何水印（呼应 Monolith V3 标志）
  ctx.save();
  drawRoundedRect(ctx, inset, inset, innerW, innerH, 24);
  ctx.clip();
  const baseX = CARD_WIDTH - inset - 188;
  const baseY = cardHeight - inset;
  ctx.fillStyle = palette.pillarLow;
  ctx.fillRect(baseX, baseY - 120, 38, 120);
  ctx.fillStyle = palette.pillarMid;
  ctx.fillRect(baseX + 50, baseY - 210, 38, 210);
  ctx.fillStyle = palette.pillarTop;
  ctx.fillRect(baseX + 100, baseY - 165, 38, 165);
  ctx.restore();

  const textX = inset + 56;
  let cursorY = inset + 64;

  // 顶部刊名与标识线
  ctx.fillStyle = palette.accent;
  ctx.fillRect(textX, cursorY - 12, 34, 4);
  ctx.font = `600 18px ${monoStack}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(params.siteTitle.toUpperCase(), textX + 48, cursorY - 4);
  cursorY += 72;

  // 装饰引号
  ctx.font = `700 84px Georgia, serif`;
  ctx.fillStyle = palette.quoteMark;
  ctx.fillText("“", textX - 6, cursorY + 14);
  cursorY += 42;

  // 正文引文
  ctx.font = `500 ${quoteFontSize}px ${fontStack}`;
  ctx.fillStyle = palette.text;
  for (const line of wrappedQuote.lines) {
    if (line) {
      ctx.fillText(line, textX, cursorY);
    }
    cursorY += quoteLineHeight;
  }

  // 底部分隔线与文章元信息
  const footerTop = cardHeight - inset - 108 - titleBlockHeight;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(textX, footerTop);
  ctx.lineTo(CARD_WIDTH - inset - 56, footerTop);
  ctx.stroke();

  let metaY = footerTop + 44;
  ctx.font = `600 ${titleFontSize}px ${fontStack}`;
  ctx.fillStyle = palette.meta;
  for (const line of wrappedTitle.lines) {
    ctx.fillText(line, textX, metaY);
    metaY += 42;
  }

  metaY += 16;
  ctx.font = `400 18px ${monoStack}`;
  ctx.fillStyle = palette.muted;
  const hostLine = params.hostPath.length > 52 ? `${params.hostPath.slice(0, 51)}…` : params.hostPath;
  ctx.fillText(`${params.dateLabel}  ·  ${hostLine}`, textX, metaY);
}

function QuoteCardCanvas({
  canvasRef,
  text,
  siteTitle,
  postTitle,
  dateLabel,
  hostPath,
  themeId,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  text: string;
  siteTitle: string;
  postTitle: string;
  dateLabel: string;
  hostPath: string;
  themeId: QuoteCardThemeId;
}) {
  useEffect(() => {
    if (!canvasRef.current) return;
    renderQuoteCard(canvasRef.current, {
      text,
      siteTitle: siteTitle || "Monolith",
      postTitle,
      dateLabel,
      hostPath,
      themeId,
    });
  }, [canvasRef, dateLabel, hostPath, postTitle, siteTitle, text, themeId]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="引用卡预览"
      className="block h-auto w-full"
    />
  );
}

/**
 * 纯本地 Canvas 2D 引文海报弹窗（零外部网络请求，无 CORS taint）。
 */
export function QuoteCardDialog({
  open,
  onOpenChange,
  quote,
  siteTitle,
  postTitle,
  postSlug,
  dateLabel,
  pageUrl,
}: QuoteCardDialogProps) {
  const [themeId, setThemeId] = useState<QuoteCardThemeId>("obsidian");
  const [statusMessage, setStatusMessage] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const setTransientStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setStatusMessage(""), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const anchorUrl = quote ? buildQuoteAnchorUrl(pageUrl, quote.text, quote.headingId) : pageUrl;
  let hostPath = `/posts/${postSlug}`;
  try {
    const parsed = new URL(pageUrl);
    hostPath = `${parsed.host}${parsed.pathname}`;
  } catch {
    hostPath = `/posts/${postSlug}`;
  }

  const handleDownload = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) {
        setTransientStatus("生成图片失败，请重试");
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `quote-${postSlug}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setTransientStatus("已下载高清引用卡 PNG");
    }, "image/png");
  }, [postSlug, setTransientStatus]);

  const handleCopyImage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
      handleDownload();
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        setTransientStatus("生成图片失败，请重试");
        return;
      }
      const item = new ClipboardItem({ "image/png": blob });
      navigator.clipboard
        .write([item])
        .then(() => setTransientStatus("已复制图片到剪贴板"))
        .catch(() => handleDownload());
    }, "image/png");
  }, [handleDownload, setTransientStatus]);

  const handleCopyMarkdown = useCallback(() => {
    if (!quote) return;
    const md = buildMarkdownQuote(quote.text, postTitle, anchorUrl);
    navigator.clipboard
      .writeText(md)
      .then(() => setTransientStatus("已复制 Markdown 引文"))
      .catch(() => setTransientStatus("复制失败，请手动选择"));
  }, [anchorUrl, postTitle, quote, setTransientStatus]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px] print:hidden">
        <DialogHeader>
          <DialogTitle>刻字引用卡</DialogTitle>
          <DialogDescription>
            本地即时生成，无外部字体或图片上传。{quote?.truncated ? "（选区超过 280 字已自动截断）" : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-[8px]" role="group" aria-label="引用卡底色">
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
                    ? "border-primary bg-accent text-foreground font-medium"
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
          {open && quote ? (
            <QuoteCardCanvas
              canvasRef={canvasRef}
              text={quote.text}
              siteTitle={siteTitle}
              postTitle={postTitle}
              dateLabel={dateLabel}
              hostPath={hostPath}
              themeId={themeId}
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-[8px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button type="button" onClick={handleDownload} className="min-h-[40px] gap-[6px]">
              <Icon name="download" className="h-[14px] w-[14px]" />
              下载 PNG
            </Button>
            <Button type="button" variant="outline" onClick={handleCopyImage} className="min-h-[40px] gap-[6px]">
              <Icon name="image" className="h-[14px] w-[14px]" />
              复制图片
            </Button>
            <Button type="button" variant="outline" onClick={handleCopyMarkdown} className="min-h-[40px] gap-[6px]">
              <Icon name="copy" className="h-[14px] w-[14px]" />
              复制引文
            </Button>
          </div>
          {statusMessage && (
            <span className="text-[12px] text-muted-foreground" role="status">
              {statusMessage}
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
