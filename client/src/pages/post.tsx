import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "wouter";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { fetchLinkGraph, fetchPost, LockedPostError, ApiError, type Post, type LockInfo } from "@/lib/api";
import { UnlockGate } from "@/components/unlock-gate";
import { renderMarkdown, renderMarkdownAsync, extractHeadings, hasMathFormula, isKatexLoaded } from "@/lib/markdown";
import { handleCopyCodeClick } from "@/lib/copy-code";
import { useMermaidRenderer } from "@/hooks/use-mermaid";
import { Icon } from "@/components/ui/icon";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { QuoteCardDialog, SelectionQuoteToolbar, type SelectedQuoteState } from "@/components/quote-card-dialog";
import { ReadingControls, useReadingPreferences } from "@/components/reading-controls";
import { TableOfContents, ReadingProgressBar } from "@/components/toc";
import { SeoHead } from "@/components/seo-head";
import { CommentsSection } from "@/components/comments";
import { PostWebmentions } from "@/components/post-webmentions";
import { NewsletterBox } from "@/components/newsletter-box";
import { RelatedPosts } from "@/components/related-posts";
import { PostBacklinks } from "@/components/post-backlinks";
import { SeriesNav } from "@/components/series-nav";
import { PostReactions } from "@/components/post-reactions";
import { PostRevisions } from "@/components/post-revisions";
import { ShareButtons } from "@/components/share-buttons";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";
import { tagHueClass } from "@/lib/tag-color";
import { estimateReadingMinutes, shouldIgnoreReadingShortcut } from "@/lib/reading-mode";
import { resolveLightboxClick, type LightboxImageItem } from "@/lib/prose-images";

const renderedPostCache = new Map<string, {
  htmlContent: string;
  headings: { id: string; text: string; level: number }[];
}>();

function getRenderedPostCacheKey(post: Pick<Post, "slug" | "updatedAt">) {
  return `${post.slug}:${post.updatedAt}`;
}

export function PostPage() {
  const { settings, dateSettings } = useSiteSettings();
  const params = useParams<{ slug: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lockedLocks, setLockedLocks] = useState<LockInfo[]>([]);
  const [readingMode, setReadingMode] = useState(false);
  const [readingProgress, setReadingProgress] = useState(0);
  const [lightboxImages, setLightboxImages] = useState<LightboxImageItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [activeQuote, setActiveQuote] = useState<SelectedQuoteState | null>(null);
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const { preferences, updatePreference, resetPreferences } = useReadingPreferences();
  const requestIdRef = useRef(0);

  const loadPost = useCallback(async (slug: string) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError("");
    setLockedLocks([]);
    try {
      const data = await fetchPost(slug);
      if (requestId !== requestIdRef.current) return;
      setPost(data);
    } catch (cause) {
      if (requestId !== requestIdRef.current) return;
      setPost(null);
      if (cause instanceof LockedPostError) {
        setLockedLocks(cause.locks);
      } else if (cause instanceof ApiError && cause.status === 404) {
        setError("文章未找到");
      } else {
        setError("文章加载失败，请稍后重试");
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, []);

  // 阅读模式切换
  const toggleReadingMode = useCallback(() => {
    setReadingMode((prev) => !prev);
  }, []);

  // 快捷键切换 / ESC 退出石碑阅读模式
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && readingMode) {
        setReadingMode(false);
        return;
      }
      if (
        (e.key === "r" || e.key === "R")
        && !e.ctrlKey
        && !e.metaKey
        && !e.altKey
        && !e.shiftKey
        && !shouldIgnoreReadingShortcut(e.target)
      ) {
        e.preventDefault();
        setReadingMode((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
    };
  }, [readingMode]);

  // 处理阅读模式样式与属性
  useEffect(() => {
    document.documentElement.classList.toggle("reading-mode", readingMode);
    
    if (readingMode && preferences.theme !== "system") {
      document.documentElement.setAttribute("data-reading-theme", preferences.theme);
    } else {
      document.documentElement.removeAttribute("data-reading-theme");
    }

    return () => {
      document.documentElement.classList.remove("reading-mode");
      document.documentElement.removeAttribute("data-reading-theme");
    };
  }, [readingMode, preferences.theme]);

  useEffect(() => {
    if (!params.slug) return;

    // 路由跳转时如果不带锚点，强制回到顶部
    if (!window.location.hash) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }

    void loadPost(params.slug);
  }, [params.slug, loadPost]);

  // 提取标题列表（用于 TOC）和 Markdown 渲染
  const [headings, setHeadings] = useState<{ id: string; text: string; level: number }[]>([]);
  const [htmlContent, setHtmlContent] = useState("");
  const [wikilinkTitleMap, setWikilinkTitleMap] = useState<ReadonlyMap<string, string> | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLinkGraph()
      .then((graph) => {
        if (cancelled) return;
        setWikilinkTitleMap(new Map(graph.nodes.map((node) => [node.slug, node.title])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!post) {
      setHeadings([]);
      setHtmlContent("");
      return;
    }

    const cacheKey = `${getRenderedPostCacheKey(post)}:${wikilinkTitleMap ? wikilinkTitleMap.size : 0}`;
    const cached = renderedPostCache.get(cacheKey);
    if (cached) {
      setHeadings(cached.headings);
      setHtmlContent(cached.htmlContent);
      return;
    }

    const renderOptions = wikilinkTitleMap ? { wikilinkTitleMap } : undefined;
    const nextHeadings = extractHeadings(post.content);
    const nextHtmlContent = renderMarkdown(post.content, renderOptions);
    setHeadings(nextHeadings);
    setHtmlContent(nextHtmlContent);

    if (wikilinkTitleMap && (!hasMathFormula(post.content) || isKatexLoaded())) {
      renderedPostCache.set(cacheKey, {
        headings: nextHeadings,
        htmlContent: nextHtmlContent,
      });
      return;
    }

    if (!hasMathFormula(post.content) || isKatexLoaded()) {
      return;
    }

    let cancelled = false;
    void renderMarkdownAsync(post.content, renderOptions)
      .then((mathHtml) => {
        if (cancelled) return;
        if (wikilinkTitleMap) {
          renderedPostCache.set(cacheKey, {
            headings: nextHeadings,
            htmlContent: mathHtml,
          });
        }
        // innerHTML 替换会生成新的标题节点；headings 必须换成新数组引用，
        // TableOfContents 的 [headings] effect 才会重新绑定观察器
        setHeadings([...nextHeadings]);
        setHtmlContent(mathHtml);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [post, wikilinkTitleMap]);

  // 图片渐进淡入（Intersection Observer）
  const contentRef = useRef<HTMLDivElement>(null);
  useMermaidRenderer(contentRef, htmlContent);

  // 石碑阅读模式下跟踪实时阅读进度（%），并在正文加载 / 排版 / KaTeX 重排导致文档高度变化时同步重算
  useEffect(() => {
    if (!readingMode) {
      setReadingProgress(0);
      return;
    }
    const updateProgress = () => {
      const scrollTop = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) {
        setReadingProgress(100);
        return;
      }
      setReadingProgress(Math.max(0, Math.min(100, (scrollTop / docHeight) * 100)));
    };
    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(updateProgress);
      resizeObserver.observe(document.documentElement);
      if (contentRef.current) {
        resizeObserver.observe(contentRef.current);
      }
    }

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, [
    readingMode,
    post?.slug,
    htmlContent,
    preferences.fontFamily,
    preferences.fontSize,
    preferences.lineHeight,
    preferences.maxWidth,
  ]);
  useEffect(() => {
    if (!contentRef.current) return;
    const imgs = contentRef.current.querySelectorAll<HTMLImageElement>("img[data-lazy-img]");
    if (imgs.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const img = entry.target as HTMLImageElement;
            img.classList.add("lazy-img--loaded");
            observer.unobserve(img);
          }
        });
      },
      { rootMargin: "100px", threshold: 0.01 }
    );

    imgs.forEach((img) => {
      if (img.complete) {
        img.classList.add("lazy-img--loaded");
      } else {
        img.addEventListener("load", () => img.classList.add("lazy-img--loaded"), { once: true });
        observer.observe(img);
      }
    });

    return () => observer.disconnect();
  }, [htmlContent]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[720px] py-[40px] sm:py-[56px] px-[16px] lg:px-0">
        <div className="animate-pulse space-y-[16px]">
          <div className="h-[20px] w-[100px] rounded bg-card/30" />
          <div className="h-[40px] w-3/4 rounded bg-card/30" />
          <div className="h-[16px] w-full rounded bg-card/30" />
          <div className="h-[16px] w-5/6 rounded bg-card/30" />
        </div>
      </div>
    );
  }

  if (lockedLocks.length > 0 && params.slug) {
    return (
      <>
        <SeoHead
          title="受保护的文章"
          description="这篇文章需要密码才能阅读。"
          url={`/posts/${params.slug}`}
          noindex
        />
        <UnlockGate
          slug={params.slug}
          locks={lockedLocks}
          onUnlocked={() => void loadPost(params.slug)}
        />
      </>
    );
  }

  if (error || !post) {
    const isNotFound = error === "文章未找到" || !error;
    const openSearch = () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    };
    return (
      <>
        <SeoHead title={error || "文章未找到"} url={params.slug ? `/posts/${params.slug}` : undefined} noindex />
        <div className="mx-auto flex w-full max-w-[540px] flex-1 flex-col items-center justify-center px-[16px] py-[56px] text-center">
          <div className="mb-[14px] flex h-[48px] w-[48px] items-center justify-center rounded-full border border-border/25 bg-card/20 text-muted-foreground">
            <Icon name={isNotFound ? "file-text" : "alert-triangle"} className="h-[20px] w-[20px]" />
          </div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">
            {error || "文章未找到"}
          </h1>
          <p className="mt-[8px] text-[14px] leading-[1.7] text-muted-foreground">
            {isNotFound
              ? "这篇文章可能已被移动、重命名或尚未公开。你可以返回首页、按归档浏览，或直接搜索站内内容。"
              : "网络或边缘服务暂时波动，你可以重试加载或先浏览站内其他内容。"}
          </p>
          <div className="mt-[24px] flex flex-wrap items-center justify-center gap-[10px]">
            {!isNotFound && params.slug && (
              <button
                type="button"
                onClick={() => void loadPost(params.slug)}
                className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md bg-foreground px-[16px] text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Icon name="refresh" className="h-[14px] w-[14px]" />
                重新加载
              </button>
            )}
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md bg-foreground px-[16px] text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="arrow-left" className="h-[14px] w-[14px]" />
              返回首页
            </Link>
            <Link
              href="/archive"
              className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md border border-border/30 bg-background/40 px-[16px] text-[13px] text-foreground transition-colors hover:border-foreground/35 hover:bg-accent/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="book-open" className="h-[14px] w-[14px]" />
              浏览归档
            </Link>
            <button
              type="button"
              onClick={openSearch}
              className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md border border-border/30 bg-background/40 px-[16px] text-[13px] text-muted-foreground transition-colors hover:border-foreground/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="search" className="h-[14px] w-[14px]" />
              搜索文章
            </button>
          </div>
        </div>
      </>
    );
  }

  const readingMinutes = estimateReadingMinutes(post.content);
  const rssEnabled = settings.rss_enabled !== "false";
  const pageUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/posts/${post.slug}`
      : `/posts/${post.slug}`;

  const handleProseClick = (event: React.MouseEvent<HTMLDivElement>) => {
    handleCopyCodeClick(event);
    const resolved = resolveLightboxClick(contentRef.current, event.target);
    if (resolved) {
      event.preventDefault();
      setLightboxImages(resolved.images);
      setLightboxIndex(resolved.index);
    }
  };

  return (
    <>
      {/* SEO 元数据 */}
      <SeoHead
        title={post.title}
        description={post.excerpt || undefined}
        url={`/posts/${post.slug}`}
        type="article"
        image={post.coverImage || undefined}
        publishedTime={post.createdAt}
        modifiedTime={post.updatedAt}
        tags={post.tags}
        breadcrumbs={[
          { name: "首页", url: "/" },
          { name: post.title, url: `/posts/${post.slug}` },
        ]}
      />

      {/* 阅读进度条 */}
      <ReadingProgressBar />

      {/* 三栏布局容器：文章 + TOC 侧边栏 */}
      <div 
        className="post-layout mx-auto w-full max-w-[1100px] px-[16px] lg:px-[24px]"
        style={readingMode ? {
          "--rm-width": `${preferences.maxWidth}px`,
          "--rm-font": preferences.fontFamily === "serif" ? "ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif" : "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          "--rm-size": `${preferences.fontSize}px`,
          "--rm-line-height": preferences.lineHeight,
        } as React.CSSProperties : undefined}
      >
        {/* 主内容区 */}
        <article className="post-content py-[28px] lg:py-[48px]">
          {readingMode && (
            <div className="reading-stele-bar mb-[20px] flex flex-wrap items-center justify-between gap-[10px] pb-[14px] print:hidden">
              <div className="flex min-w-0 items-center gap-[8px]">
                <span className="shrink-0 whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.08em]">石碑阅读</span>
                <span aria-hidden="true">·</span>
                <span className="truncate text-[12px] font-medium">{post.title}</span>
              </div>
              <div className="flex shrink-0 items-center gap-[10px]">
                <span className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                  {Math.round(readingProgress)}% · 约 {readingMinutes} 分钟
                </span>
                <button
                  type="button"
                  onClick={() => setReadingMode(false)}
                  className="inline-flex min-h-[44px] items-center gap-[4px] whitespace-nowrap rounded border border-current/25 px-[10px] text-[12px] transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[32px] sm:px-[8px] sm:text-[11px]"
                  aria-label="退出石碑阅读模式"
                >
                  <Icon name="x" className="h-[12px] w-[12px]" />
                  <span>退出<span className="hidden sm:inline"> (ESC)</span></span>
                </button>
              </div>
            </div>
          )}

          <div className="mb-[32px] flex items-center justify-between gap-[12px] animate-fade-in print:hidden">
            <Link href="/" className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md text-[13px] text-muted-foreground transition-all duration-200 hover:-translate-x-[2px] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <Icon name="arrow-left" className="h-[14px] w-[14px]" />返回首页
            </Link>
            <button
              type="button"
              onClick={toggleReadingMode}
              className="reading-mode-toggle inline-flex min-h-[44px] items-center gap-[6px] rounded-md px-[10px] text-[12px] text-muted-foreground transition-all duration-200 hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              title="进入石碑阅读模式 (R)"
              aria-label="进入石碑阅读模式"
              aria-pressed={readingMode}
            >
              <Icon name="book-open" className="h-[14px] w-[14px]" />
              <span>石碑阅读</span>
              <kbd className="hidden rounded border border-border/35 px-[5px] py-[1px] font-mono text-[10px] text-muted-foreground sm:inline-block">R</kbd>
            </button>
          </div>

          <header className="mb-[32px] animate-fade-in-up delay-1 rounded-md border border-border/20 bg-background/28 p-[18px] sm:p-[24px]">
            <div className="mb-[18px] flex flex-wrap items-center gap-[12px]">
              <div className="h-[2px] w-[64px] rounded-full bg-foreground/36" />
              <span className="font-mono text-[11px] text-muted-foreground">READING FILE</span>
              {post.category && (
                <span className="rounded-[4px] border border-border/18 px-[6px] py-[2px] text-[11px] text-muted-foreground">{post.category}</span>
              )}
            </div>
            <div className="mb-[16px] flex flex-wrap items-center gap-[8px]">
              {post.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className={`tag-chip ${tagHueClass(tag)} h-[22px] rounded-[4px] px-[8px] text-[12px] font-normal`}>{tag}</Badge>
              ))}
              <span className="whitespace-nowrap text-[12px] text-muted-foreground">{formatSiteDate(post.createdAt, dateSettings)}</span>
              <span className="inline-flex items-center gap-[4px] whitespace-nowrap text-[12px] text-muted-foreground"><Icon name="clock" className="h-[12px] w-[12px]" />约 {readingMinutes} 分钟阅读</span>
              <span className="inline-flex items-center gap-[4px] whitespace-nowrap text-[12px] text-muted-foreground"><Icon name="eye" className="h-[12px] w-[12px]" />{(post.viewCount ?? 0).toLocaleString()}</span>
            </div>
            <h1 className="font-heading text-[30px] font-semibold tracking-[-0.035em] leading-[1.08] sm:text-[40px] lg:text-[48px]">{post.title}</h1>
            <p className="mt-[18px] max-w-[680px] text-[16px] leading-[1.85] text-muted-foreground">{post.excerpt}</p>
            <div className="mt-[20px] flex flex-wrap items-center gap-x-[20px] gap-y-[6px] border-t border-border/16 pt-[14px] text-[12px] text-muted-foreground">
              <span className="whitespace-nowrap">发布：{formatSiteDate(post.createdAt, dateSettings)}</span>
              <span className="whitespace-nowrap">阅读：约 {readingMinutes} 分钟</span>
              <span className="whitespace-nowrap">浏览：{(post.viewCount ?? 0).toLocaleString()}</span>
              <span className="whitespace-nowrap">更新：{formatSiteDate(post.updatedAt, dateSettings)}</span>
            </div>
          </header>

          {/* 移动端 TOC（显示在正文上方） */}
          {headings.length >= 2 && (
            <div className="mb-[24px] xl:hidden print:hidden">
              <TableOfContents headings={headings} />
            </div>
          )}

          <p className="print-only hidden mb-[16px] font-mono text-[11px] text-foreground">
            原文地址：{pageUrl} · 更新于 {formatSiteDate(post.updatedAt, dateSettings)}
          </p>

          <Separator className="mb-[32px] bg-border/30" />

          {/* 文章正文，同时处理代码块复制与图片灯箱 */}
          <div 
            ref={contentRef}
            className="prose-monolith animate-fade-in delay-3" 
            dangerouslySetInnerHTML={{ __html: htmlContent }} 
            onClick={handleProseClick}
          />

          <Separator className="mt-[48px] bg-border/30 print:hidden" />
          <div className="mt-[24px] flex items-center justify-between flex-wrap gap-[16px] animate-fade-in delay-4 print:hidden">
            <div className="flex flex-wrap items-center gap-[14px]">
              <Link href="/" className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md text-[13px] text-muted-foreground transition-all duration-200 hover:-translate-x-[2px] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <Icon name="arrow-left" className="h-[14px] w-[14px]" />返回首页
              </Link>
              {rssEnabled && (
                <a
                  href="/rss.xml"
                  className="inline-flex min-h-[44px] items-center gap-[5px] rounded-md text-[13px] text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  title="通过 RSS 订阅后续更新"
                >
                  <Icon name="rss" className="h-[13px] w-[13px]" />
                  <span>RSS 订阅</span>
                </a>
              )}
              <span className="hidden text-[12px] text-muted-foreground sm:inline-block">发布于 {formatSiteDate(post.createdAt, dateSettings)}</span>
            </div>
            
            {/* 分享按钮组件 */}
            <ShareButtons title={post.title} />
          </div>

          {/* 表情反应 */}
          <div className="print:hidden">
            <PostReactions slug={post.slug} />

            {/* 修订历史：有存档快照时才渲染 */}
            <PostRevisions slug={post.slug} />

            {/* 系列导航 */}
            {post.seriesSlug && (
              <SeriesNav seriesSlug={post.seriesSlug} currentSlug={post.slug} />
            )}

            {/* 双向链接与反向引用 */}
            <PostBacklinks currentSlug={post.slug} />

            {/* 外部提及与引用（IndieWeb Webmention） */}
            <div className="print:hidden">
              <PostWebmentions slug={post.slug} />
            </div>

            {/* 相关推荐 */}
            <RelatedPosts currentSlug={post.slug} currentTags={post.tags} />

            {/* 邮件订阅 */}
            <div className="print:hidden">
              <NewsletterBox variant="card" />
            </div>

            {/* 评论区 */}
            <CommentsSection slug={post.slug} />
          </div>
        </article>

        {/* 桌面端 TOC 侧边栏 */}
        {headings.length >= 2 && (
          <div className="hidden xl:block print:hidden">
            <TableOfContents headings={headings} />
          </div>
        )}
      </div>
      {/* 划词引用工具栏与海报弹窗 */}
      <SelectionQuoteToolbar
        containerRef={contentRef}
        title={post.title}
        pageUrl={pageUrl}
        onOpenCard={(quote) => {
          setActiveQuote(quote);
          setQuoteDialogOpen(true);
        }}
      />
      <QuoteCardDialog
        open={quoteDialogOpen}
        onOpenChange={setQuoteDialogOpen}
        quote={activeQuote}
        siteTitle={settings.site_title || "Monolith"}
        postTitle={post.title}
        postSlug={post.slug}
        dateLabel={formatSiteDate(post.updatedAt || post.createdAt, dateSettings)}
        pageUrl={pageUrl}
      />
      {/* 正文图片全屏灯箱 */}
      <ImageLightbox
        images={lightboxImages}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
      />
      {/* 阅读模式控制面板 */}
      <div className="print:hidden">
        <ReadingControls
          isActive={readingMode}
          onClose={() => setReadingMode(false)}
          preferences={preferences}
          updatePreference={updatePreference}
          onReset={resetPreferences}
          progress={readingProgress}
          readingMinutes={readingMinutes}
        />
      </div>
    </>
  );
}
