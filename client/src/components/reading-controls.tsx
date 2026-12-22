import { useState, useEffect, useCallback, useRef } from "react";
import { Icon } from "@/components/ui/icon";
import {
  DEFAULT_READING_PREFERENCES,
  clampReadingFontSize,
  clampReadingLineHeight,
  clampReadingMaxWidth,
  normalizeReadingPreferences,
  type ReadingTheme,
  type FontFamily,
  type ReadingPreferences,
} from "@/lib/reading-mode";

export type { ReadingTheme, FontFamily, ReadingPreferences };

const STORAGE_KEY = "monolith_reading_preferences";

export function useReadingPreferences() {
  const [preferences, setPreferences] = useState<ReadingPreferences>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return normalizeReadingPreferences(JSON.parse(stored));
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_READING_PREFERENCES };
  });

  const updatePreference = useCallback(<K extends keyof ReadingPreferences>(key: K, value: ReadingPreferences[K]) => {
    setPreferences((prev) => {
      const next = normalizeReadingPreferences({ ...prev, [key]: value });
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    const next = { ...DEFAULT_READING_PREFERENCES };
    setPreferences(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  return { preferences, updatePreference, resetPreferences };
}

export function ReadingControls({
  isActive,
  onClose,
  preferences,
  updatePreference,
  onReset,
  progress = 0,
  readingMinutes,
}: {
  isActive: boolean;
  onClose: () => void;
  preferences: ReadingPreferences;
  updatePreference: <K extends keyof ReadingPreferences>(key: K, value: ReadingPreferences[K]) => void;
  onReset?: () => void;
  progress?: number;
  readingMinutes?: number;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [isOpen]);

  if (!isActive) return null;

  const pct = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      ref={wrapperRef}
      className="fixed bottom-[16px] right-[16px] z-50 flex max-w-[calc(100vw-32px)] flex-col items-end gap-[12px] opacity-0 animate-fade-in-up md:bottom-[36px] md:right-[36px]"
      style={{ animationFillMode: "forwards" }}
    >
      {isOpen && (
        <div
          className="w-[min(296px,calc(100vw-32px))] origin-bottom-right rounded-md border border-border/35 bg-card/92 p-[18px] shadow-2xl backdrop-blur-xl animate-scale-in"
          role="dialog"
          aria-label="石碑阅读模式排版设置"
        >
          <div className="mb-[14px] flex items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px]">
              <span className="text-[14px] font-medium tracking-normal text-foreground">石碑排版</span>
              {readingMinutes && (
                <span className="font-mono text-[11px] text-muted-foreground">~{readingMinutes} 分钟</span>
              )}
            </div>
            <div className="flex items-center gap-[4px]">
              {onReset && (
                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex min-h-[44px] items-center gap-[4px] rounded-md px-[10px] text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  title="恢复默认排版"
                  aria-label="恢复默认排版"
                >
                  <Icon name="rotate-ccw" className="h-[12px] w-[12px]" />
                  默认
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="flex h-[44px] w-[44px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                aria-label="关闭阅读偏好"
              >
                <Icon name="x" className="h-[14px] w-[14px]" />
              </button>
            </div>
          </div>

          <div className="space-y-[18px] text-[13px]">
            {/* 主题选择 */}
            <div className="space-y-[8px]">
              <span className="text-[12px] text-muted-foreground">石碑纸面</span>
              <div className="grid grid-cols-4 gap-[8px]">
                <button
                  type="button"
                  onClick={() => updatePreference("theme", "light")}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-[#f8f9fa] text-[#333333] transition-all hover:border-[#888888] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.theme === "light" ? "border-foreground ring-1 ring-foreground/55" : "border-border/40"}`}
                  title="白昼"
                  aria-label="使用白昼阅读主题"
                  aria-pressed={preferences.theme === "light"}
                ><Icon name="sun" className="h-[14px] w-[14px]" /></button>
                <button
                  type="button"
                  onClick={() => updatePreference("theme", "sepia")}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-[#f4ece3] text-[#4a3c31] transition-all hover:border-[#a48b6c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.theme === "sepia" ? "border-amber-700 ring-1 ring-amber-700/55" : "border-border/40"}`}
                  title="羊皮纸"
                  aria-label="使用羊皮纸阅读主题"
                  aria-pressed={preferences.theme === "sepia"}
                ><Icon name="book-open" className="h-[14px] w-[14px]" /></button>
                <button
                  type="button"
                  onClick={() => updatePreference("theme", "dark")}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-[#1a1a1c] text-[#e0e0e0] transition-all hover:border-[#666666] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.theme === "dark" ? "border-foreground ring-1 ring-foreground/55" : "border-border/40"}`}
                  title="深渊"
                  aria-label="使用深色阅读主题"
                  aria-pressed={preferences.theme === "dark"}
                ><Icon name="moon" className="h-[14px] w-[14px]" /></button>
                <button
                  type="button"
                  onClick={() => updatePreference("theme", "system")}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-accent/25 text-foreground transition-all hover:bg-accent/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.theme === "system" ? "border-foreground ring-1 ring-foreground/55" : "border-border/40"}`}
                  title="跟随系统"
                  aria-label="跟随系统阅读主题"
                  aria-pressed={preferences.theme === "system"}
                ><Icon name="monitor" className="h-[14px] w-[14px]" /></button>
              </div>
            </div>

            {/* 字体选择 */}
            <div className="space-y-[8px]">
              <span className="text-[12px] text-muted-foreground">字体样式</span>
              <div className="grid grid-cols-2 gap-[8px]">
                <button
                  type="button"
                  onClick={() => updatePreference("fontFamily", "sans")}
                  aria-pressed={preferences.fontFamily === "sans"}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-accent/10 transition-all hover:bg-accent/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.fontFamily === "sans" ? "border-foreground/60 text-foreground font-medium" : "border-border/30 text-muted-foreground"}`}
                >
                  <span className="font-sans">无衬线体</span>
                </button>
                <button
                  type="button"
                  onClick={() => updatePreference("fontFamily", "serif")}
                  aria-pressed={preferences.fontFamily === "serif"}
                  className={`flex h-[44px] items-center justify-center rounded-md border bg-accent/10 transition-all hover:bg-accent/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${preferences.fontFamily === "serif" ? "border-foreground/60 text-foreground font-medium" : "border-border/30 text-muted-foreground"}`}
                >
                  <span className="font-serif">衬线体</span>
                </button>
              </div>
            </div>

            {/* 字号行距调整 */}
            <div className="space-y-[8px]">
              <span className="text-[12px] text-muted-foreground">
                排版 ({preferences.fontSize}px / {preferences.lineHeight.toFixed(1)})
              </span>
              <div className="grid grid-cols-2 gap-[12px]">
                <div className="flex h-[44px] items-center justify-between rounded-md border border-border/30 bg-accent/10 px-[8px]">
                  <button
                    type="button"
                    onClick={() => updatePreference("fontSize", clampReadingFontSize(preferences.fontSize - 1))}
                    className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    aria-label="减小字号"
                  >
                    <Icon name="minus" className="h-[12px] w-[12px]" />
                  </button>
                  <Icon name="type" className="h-[14px] w-[14px] text-muted-foreground" />
                  <button
                    type="button"
                    onClick={() => updatePreference("fontSize", clampReadingFontSize(preferences.fontSize + 1))}
                    className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    aria-label="增大字号"
                  >
                    <Icon name="plus" className="h-[12px] w-[12px]" />
                  </button>
                </div>

                <div className="flex h-[44px] items-center justify-between rounded-md border border-border/30 bg-accent/10 px-[8px]">
                  <button
                    type="button"
                    onClick={() => updatePreference("lineHeight", clampReadingLineHeight(preferences.lineHeight - 0.1))}
                    className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    aria-label="减小行距"
                  >
                    <Icon name="minus" className="h-[12px] w-[12px]" />
                  </button>
                  <span className="font-mono text-[10px] uppercase tracking-normal text-muted-foreground">Hgt</span>
                  <button
                    type="button"
                    onClick={() => updatePreference("lineHeight", clampReadingLineHeight(preferences.lineHeight + 0.1))}
                    className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    aria-label="增大行距"
                  >
                    <Icon name="plus" className="h-[12px] w-[12px]" />
                  </button>
                </div>
              </div>
            </div>

            {/* 碑面宽度 */}
            <div className="space-y-[8px]">
              <span className="text-[12px] text-muted-foreground">碑栏宽度</span>
              <div className="flex h-[44px] items-center justify-between rounded-md border border-border/30 bg-accent/10 px-[10px]">
                <button
                  type="button"
                  title="收窄"
                  onClick={() => updatePreference("maxWidth", clampReadingMaxWidth(preferences.maxWidth - 50))}
                  className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  aria-label="收窄阅读区"
                >
                  <Icon name="minus" className="h-[12px] w-[12px]" />
                </button>
                <span className="font-mono text-[11px] text-muted-foreground">{preferences.maxWidth}px</span>
                <button
                  type="button"
                  title="变宽"
                  onClick={() => updatePreference("maxWidth", clampReadingMaxWidth(preferences.maxWidth + 50))}
                  className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  aria-label="加宽阅读区"
                >
                  <Icon name="plus" className="h-[12px] w-[12px]" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 悬浮控制胶囊：移动端横向紧凑贴底避免压住正文，桌面端纵向胶囊 */}
      <div className="flex flex-row items-center gap-[6px] rounded-full border border-border/35 bg-card/88 p-[4px] shadow-lg backdrop-blur-xl transition-all hover:border-border/55 hover:bg-card/95 hover:shadow-xl sm:flex-col sm:gap-[8px] sm:p-[6px]">
        <span
          className="flex h-[28px] items-center justify-center px-[8px] font-mono text-[10px] font-semibold tabular-nums text-muted-foreground sm:h-[24px] sm:px-[4px]"
          title={`当前阅读进度 ${pct}%`}
        >
          {pct}%
        </span>
        <div className="h-[18px] w-[1px] bg-border/40 sm:h-[1px] sm:w-[20px]" />
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex h-[44px] w-[44px] items-center justify-center rounded-full transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[40px] sm:w-[40px] ${isOpen ? "bg-foreground text-background" : "bg-transparent text-foreground hover:bg-accent/45"}`}
          title="石碑排版设置"
          aria-label="打开石碑排版设置"
          aria-expanded={isOpen}
        >
          <Icon name="settings" className={`h-[18px] w-[18px] ${isOpen ? "rotate-90 transition-transform duration-300" : ""}`} />
        </button>
        <div className="h-[18px] w-[1px] bg-border/40 sm:h-[1px] sm:w-[20px]" />
        <button
          type="button"
          onClick={onClose}
          className="group flex h-[44px] w-[44px] items-center justify-center rounded-full bg-transparent text-muted-foreground transition-all hover:bg-red-500/12 hover:text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[40px] sm:w-[40px] dark:hover:text-red-300"
          title="退出石碑阅读模式 (ESC / R)"
          aria-label="退出石碑阅读模式"
        >
          <Icon name="minimize" className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}
