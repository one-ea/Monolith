"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useLocation } from "wouter";
import { Search, X, FileText, Loader2 } from "lucide-react";
import { useSiteSettings } from "@/lib/site-settings";
import {
  applySiteTheme,
  effectiveThemeMode,
  normalizeSiteThemeMode,
  normalizeTheme,
  resolveSiteThemeMode,
  writeReaderThemePreference,
} from "@/lib/theme/theme";
import {
  commandInputOf,
  filterPaletteItems,
  isCommandInput,
  randomPostHref,
  type PaletteItem,
} from "@/lib/command-palette";

type SearchResult = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  /** 正文命中摘要（全文搜索返回；未命中正文时缺省，回退 excerpt） */
  snippet?: string;
  coverColor: string;
  createdAt: string;
  tags: string[];
};

const API_BASE = "";

/** 面板数据缓存：标签热度（搜索建议）+ 全部文章 slug（random 命令）。
    模块级缓存，整个会话只拉一次；/api/posts 已有边缘缓存，代价可忽略。 */
type PaletteData = { tags: string[]; slugs: string[] };
let paletteCache: PaletteData | null = null;
async function loadPaletteData(): Promise<PaletteData> {
  if (paletteCache) return paletteCache;
  try {
    const res = await fetch(`${API_BASE}/api/posts`);
    if (!res.ok) return { tags: [], slugs: [] };
    const posts = (await res.json()) as { tags?: string[]; slug?: string }[];
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const tag of post.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    paletteCache = {
      tags: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag),
      slugs: posts.map((post) => post.slug).filter((slug): slug is string => Boolean(slug)),
    };
    return paletteCache;
  } catch {
    return { tags: [], slugs: [] };
  }
}

function findSelectedResult(results: SearchResult[], selectedIndex: number) {
  if (selectedIndex < 0) return undefined;
  let currentIndex = 0;
  for (const result of results) {
    if (currentIndex === selectedIndex) {
      return result;
    }
    currentIndex += 1;
  }
  return undefined;
}

function splitByQuery(text: string, query: string) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return [{ text, matched: false }];
  }

  const segments: Array<{ text: string; matched: boolean }> = [];
  const normalizedText = text.toLocaleLowerCase();
  let cursor = 0;

  while (cursor < text.length) {
    const matchIndex = normalizedText.indexOf(normalizedQuery, cursor);
    if (matchIndex === -1) {
      segments.push({ text: text.slice(cursor), matched: false });
      break;
    }

    if (matchIndex > cursor) {
      segments.push({ text: text.slice(cursor, matchIndex), matched: false });
    }

    const matchEnd = matchIndex + normalizedQuery.length;
    segments.push({ text: text.slice(matchIndex, matchEnd), matched: true });
    cursor = matchEnd;
  }

  return segments.length > 0 ? segments : [{ text, matched: false }];
}

export function SearchOverlay() {
  const { settings } = useSiteSettings();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [palette, setPalette] = useState<PaletteData>({ tags: [], slugs: [] });
  const [deepLinkSearch, setDeepLinkSearch] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searchRequestRef = useRef<AbortController>(null);
  const [location] = useLocation();

  const commandMode = !deepLinkSearch && isCommandInput(query);
  const commandItems = commandMode ? filterPaletteItems(commandInputOf(query), palette.tags) : [];

  const cancelSearch = useCallback(() => {
    clearTimeout(debounceRef.current);
    searchRequestRef.current?.abort();
  }, []);

  useEffect(() => cancelSearch, [cancelSearch]);

  // 首次打开时加载面板数据（站内标签热度 + 文章 slug）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadPaletteData().then((data) => {
      if (!cancelled) setPalette(data);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // 全局快捷键 Ctrl+K / ⌘K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // 打开时自动聚焦
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 100);
      return () => clearTimeout(timer);
    }
    cancelSearch();
    setQuery("");
    setResults([]);
    setLoading(false);
    setSelectedIndex(0);
    setDeepLinkSearch(false);
  }, [open, cancelSearch]);

  // 防抖搜索
  const doSearch = useCallback(async (q: string) => {
    if (!q.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    searchRequestRef.current = controller;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(q)}&limit=10`, {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (controller.signal.aborted) return;
      setResults(data);
      setSelectedIndex(0);
    } catch {
      /* 静默处理 */
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  // /?q= 深链：从站外（搜索引擎 sitelinks、AI 引擎）带词直达搜索浮层
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q && q.trim()) {
      cancelSearch();
      setOpen(true);
      setQuery(q);
      setDeepLinkSearch(true);
      doSearch(q);
    }
  }, [location, doSearch, cancelSearch]);

  const handleInputChange = (value: string) => {
    cancelSearch();
    setQuery(value);
    setDeepLinkSearch(false);
    setSelectedIndex(0);
    if (isCommandInput(value)) {
      // 命令模式：纯前端过滤，不发搜索请求
      setLoading(false);
      if (listRef.current) listRef.current.scrollTop = 0;
      return;
    }
    debounceRef.current = setTimeout(() => doSearch(value), 300);
  };

  // 执行命令项；随机文章在没有可用 slug 时保持面板打开
  const executePaletteItem = useCallback(
    (item: PaletteItem) => {
      if (item.kind === "theme" && item.themeMode) {
        // 与顶栏明暗切换同一套偏好引擎（#213）：
        // 切回站点默认时清除读者偏好；cookie 始终只缓存站点值
        const siteMode = normalizeSiteThemeMode(settings.site_theme_mode);
        const design = normalizeTheme(settings.site_theme_design);
        writeReaderThemePreference(item.themeMode === effectiveThemeMode(siteMode) ? null : item.themeMode);
        applySiteTheme(resolveSiteThemeMode(siteMode), design, { cookieMode: siteMode });
        setOpen(false);
        return;
      }
      if (item.kind === "navigate") {
        let href = item.href;
        if (item.input === "random") href = randomPostHref(palette.slugs) ?? undefined;
        if (!href) return;
        setOpen(false);
        window.location.href = href;
      }
    },
    [settings.site_theme_mode, settings.site_theme_design, palette.slugs],
  );

  // 键盘导航：命令模式下在命令项之间移动，搜索模式下在结果之间移动
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const activeLength = commandMode ? commandItems.length : results.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (activeLength === 0) return;
      const nextIndex = Math.max(0, Math.min(
        selectedIndex + (e.key === "ArrowDown" ? 1 : -1),
        activeLength - 1,
      ));
      setSelectedIndex(nextIndex);
      if (commandMode) listRef.current?.children.item(nextIndex)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      if (commandMode) {
        const item = commandItems[selectedIndex];
        if (item) executePaletteItem(item);
        return;
      }
      const selected = findSelectedResult(results, selectedIndex);
      if (selected) {
        setOpen(false);
        window.location.href = `/posts/${selected.slug}`;
      }
    }
  };

  // 高亮关键词
  const highlightText = (text: string, q: string) => {
    if (!q.trim()) return text;
    const parts = splitByQuery(text, q);
    return parts.map((part, i) =>
      part.matched ? (
        <mark key={i} className="bg-amber-500/30 text-foreground rounded-sm px-[2px]">
          {part.text}
        </mark>
      ) : (
        part.text
      )
    );
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-[12px] pt-[8vh] animate-fade-in sm:px-0 sm:pt-[10vh]"
      onClick={() => setOpen(false)}
    >
      {/* 背景遮罩 */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

      {/* 搜索面板 */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="搜索与命令"
        className="relative w-full max-w-[580px] overflow-hidden rounded-md border border-border/45 bg-card/95 shadow-2xl backdrop-blur-xl animate-slide-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 搜索输入框 */}
        <div className="flex items-center gap-[12px] border-b border-border/30 px-[14px] py-[12px] sm:px-[20px] sm:py-[14px]">
          <Search className="h-[18px] w-[18px] text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="搜索标题、正文、标签…"
            value={query}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="min-h-[44px] flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground sm:text-[15px]"
          />
          {loading && <Loader2 className="h-[16px] w-[16px] text-muted-foreground animate-spin" />}
          <button
            onClick={() => setOpen(false)}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-md bg-muted/45 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[36px] sm:w-[36px]"
            aria-label="关闭搜索"
          >
            <X className="h-[14px] w-[14px]" />
          </button>
        </div>

        {/* 命令模式：/ 前缀；搜索模式：站内全文检索 */}
        <div ref={listRef} className="max-h-[min(62vh,440px)] overflow-y-auto">
          {commandMode ? (
            commandItems.length > 0 ? (
              commandItems.map((item, index) => (
                <button
                  key={item.input}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => executePaletteItem(item)}
                  className={`flex min-h-[48px] w-full cursor-pointer items-center gap-[12px] px-[14px] text-left transition-colors duration-150 sm:px-[20px] ${
                    index === selectedIndex ? "bg-accent/60" : "hover:bg-accent/30"
                  }`}
                >
                  <span className="min-w-0 flex-1 break-words font-mono text-[13px] text-foreground">/{item.input}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">{item.description}</span>
                </button>
              ))
            ) : (
              <div className="flex flex-col items-center justify-center py-[40px] text-muted-foreground">
                <p className="text-[13px] text-foreground/82">无匹配命令</p>
                <p className="mt-[6px] font-mono text-[12px] opacity-65">theme · goto · random · tag</p>
              </div>
            )
          ) : (
            <>
          {query.trim() && !loading && results.length === 0 && (
            <div className="flex flex-col items-center justify-center py-[48px] text-muted-foreground">
              <Search className="h-[32px] w-[32px] mb-[12px] opacity-40" />
              <p className="text-[14px] text-foreground/82">未找到相关文章</p>
              <p className="mt-[4px] text-[12px] opacity-65">换一个主题词，或从常见方向继续探索。</p>
              <div className="mt-[14px] flex flex-wrap justify-center gap-[8px] px-[16px]">
                {palette.tags.slice(0, 4).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      handleInputChange(item);
                      inputRef.current?.focus();
                    }}
                    className="inline-flex min-h-[36px] items-center rounded-md border border-border/22 bg-background/28 px-[10px] text-[12px] text-muted-foreground transition-colors hover:bg-accent/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.map((result, index) => (
            <Link
              key={result.slug}
              href={`/posts/${result.slug}`}
              onClick={() => setOpen(false)}
              className={`flex min-h-[72px] cursor-pointer items-start gap-[12px] px-[14px] py-[14px] transition-colors duration-150 sm:px-[20px] ${
                index === selectedIndex
                  ? "bg-accent/60"
                  : "hover:bg-accent/30"
              }`}
            >
              <div className={`mt-[2px] flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-md bg-gradient-to-br ${result.coverColor || "from-gray-500/20 to-gray-600/20"}`}>
                <FileText className="h-[16px] w-[16px] text-muted-foreground/80" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-[14px] font-medium text-foreground truncate">
                  {highlightText(result.title, query)}
                </h4>
                {result.snippet ? (
                  <p className="mt-[4px] line-clamp-2 text-[12px] text-muted-foreground">
                    <span className="mr-[6px] inline-flex align-middle rounded-sm bg-muted/60 px-[5px] py-[1px] font-mono text-[10px] text-foreground-secondary">正文</span>
                    {highlightText(result.snippet, query)}
                  </p>
                ) : result.excerpt ? (
                  <p className="mt-[4px] line-clamp-2 text-[12px] text-muted-foreground">
                    {highlightText(result.excerpt, query)}
                  </p>
                ) : null}
                {result.tags.length > 0 && (
                  <div className="flex gap-[6px] mt-[6px]">
                    {result.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] px-[6px] py-[1px] rounded-full bg-muted/60 text-muted-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </Link>
          ))}
            </>
          )}
        </div>

        {/* 底部提示 */}
        <div className="hidden items-center justify-between border-t border-border/20 px-[20px] py-[10px] text-[11px] text-muted-foreground sm:flex">
          <div className="flex items-center gap-[12px]">
            <span className="flex items-center gap-[4px]">
              <kbd className="px-[4px] py-[1px] rounded bg-muted/40 font-mono text-[10px]">↑↓</kbd>
              导航
            </span>
            <span className="flex items-center gap-[4px]">
              <kbd className="px-[4px] py-[1px] rounded bg-muted/40 font-mono text-[10px]">↵</kbd>
              打开
            </span>
            <span className="flex items-center gap-[4px]">
              <kbd className="px-[4px] py-[1px] rounded bg-muted/40 font-mono text-[10px]">/</kbd>
              命令
            </span>
            <span className="flex items-center gap-[4px]">
              <kbd className="px-[4px] py-[1px] rounded bg-muted/40 font-mono text-[10px]">Esc</kbd>
              关闭
            </span>
          </div>
          {query.trim() && (
            <span>
              {commandMode
                ? `${commandItems.length} 条命令`
                : loading
                  ? "搜索中"
                  : `${results.length} 条结果`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** 导航栏中的搜索触发按钮 */
export function SearchTrigger() {
  const triggerSearch = () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
  };

  return (
    <button
      onClick={triggerSearch}
      className="inline-flex items-center justify-center h-[32px] w-[32px] rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/30 transition-all duration-200 cursor-pointer"
      title="搜索与命令 (Ctrl+K)"
    >
      <Search className="h-[16px] w-[16px]" />
    </button>
  );
}
