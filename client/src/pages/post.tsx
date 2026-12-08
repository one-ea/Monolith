import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "wouter";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { fetchPost, LockedPostError, ApiError, type Post, type LockInfo } from "@/lib/api";
import { UnlockGate } from "@/components/unlock-gate";
import { renderMarkdown, renderMarkdownAsync, extractHeadings, hasMathFormula, isKatexLoaded } from "@/lib/markdown";
import { ArrowLeft, Eye, BookOpen, X } from "lucide-react";
import { ReadingControls, useReadingPreferences } from "@/components/reading-controls";
import { TableOfContents, ReadingProgressBar } from "@/components/toc";
import { SeoHead } from "@/components/seo-head";
import { CommentsSection } from "@/components/comments";
import { RelatedPosts } from "@/components/related-posts";
import { SeriesNav } from "@/components/series-nav";
import { PostReactions } from "@/components/post-reactions";
import { PostRevisions } from "@/components/post-revisions";
import { ShareButtons } from "@/components/share-buttons";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";
import { tagHueClass } from "@/lib/tag-color";

const renderedPostCache = new Map<string, {
  htmlContent: string;
  headings: { id: string; text: string; level: number }[];
}>();

function getRenderedPostCacheKey(post: Pick<Post, "slug" | "updatedAt">) {
  return `${post.slug}:${post.updatedAt}`;
}

export function PostPage() {
  const { dateSettings } = useSiteSettings();
  const params = useParams<{ slug: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lockedLocks, setLockedLocks] = useState<LockInfo[]>([]);
  const [readingMode, setReadingMode] = useState(false);
  const { preferences, updatePreference } = useReadingPreferences();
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

  // ESC 退出阅读模式
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && readingMode) setReadingMode(false);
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

  useEffect(() => {
    if (!post) {
      setHeadings([]);
      setHtmlContent("");
      return;
    }

    const cacheKey = getRenderedPostCacheKey(post);
    const cached = renderedPostCache.get(cacheKey);
    if (cached) {
      setHeadings(cached.headings);
      setHtmlContent(cached.htmlContent);
      return;
    }

    const nextHeadings = extractHeadings(post.content);
    const nextHtmlContent = renderMarkdown(post.content);
    setHeadings(nextHeadings);
    setHtmlContent(nextHtmlContent);

    if (!hasMathFormula(post.content) || isKatexLoaded()) {
      renderedPostCache.set(cacheKey, {
        headings: nextHeadings,
        htmlContent: nextHtmlContent,
      });
      return;
    }

    let cancelled = false;
    void renderMarkdownAsync(post.content)
      .then((mathHtml) => {
        if (cancelled) return;
        renderedPostCache.set(cacheKey, {
          headings: nextHeadings,
          htmlContent: mathHtml,
        });
        // innerHTML 替换会生成新的标题节点；headings 必须换成新数组引用，
        // TableOfContents 的 [headings] effect 才会重新绑定观察器
        setHeadings([...nextHeadings]);
        setHtmlContent(mathHtml);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [post]);

  // 图片渐进淡入（Intersection Observer）
  const contentRef = useRef<HTMLDivElement>(null);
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

  if (!loading && lockedLocks.length > 0 && params.slug) {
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
    return (
      <>
        <SeoHead title={error || "文章未找到"} url={params.slug ? `/posts/${params.slug}` : undefined} noindex />
        <div className="flex flex-1 items-center justify-center">
          <h1 className="text-[20px] text-muted-foreground">{error || "文章未找到"}</h1>
        </div>
      </>
    );
  }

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
          <div className="mb-[32px] flex items-center justify-between gap-[12px] animate-fade-in">
            <Link href="/" className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md text-[13px] text-muted-foreground transition-all duration-200 hover:-translate-x-[2px] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <ArrowLeft className="h-[14px] w-[14px]" />返回首页
            </Link>
            <button
              onClick={toggleReadingMode}
              className="reading-mode-toggle inline-flex min-h-[44px] items-center gap-[6px] rounded-md px-[8px] text-[12px] text-muted-foreground transition-all duration-200 hover:bg-accent/30 hover:text-foreground/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              title="进入专注阅读模式"
              aria-label="进入专注阅读模式"
            >
              <BookOpen className="h-[14px] w-[14px]" />
              专注阅读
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
              <span className="text-[12px] text-muted-foreground">{formatSiteDate(post.createdAt, dateSettings)}</span>
              <span className="text-[12px] text-muted-foreground inline-flex items-center gap-[4px]"><Eye className="h-[12px] w-[12px]" />{(post.viewCount ?? 0).toLocaleString()}</span>
            </div>
            <h1 className="font-heading text-[30px] font-semibold tracking-[-0.035em] leading-[1.08] sm:text-[40px] lg:text-[48px]">{post.title}</h1>
            <p className="mt-[18px] max-w-[680px] text-[16px] leading-[1.85] text-muted-foreground">{post.excerpt}</p>
            <div className="mt-[20px] grid grid-cols-2 gap-[8px] border-t border-border/16 pt-[14px] text-[12px] text-muted-foreground sm:grid-cols-3">
              <span>发布：{formatSiteDate(post.createdAt, dateSettings)}</span>
              <span>浏览：{(post.viewCount ?? 0).toLocaleString()}</span>
              <span className="col-span-2 sm:col-span-1">更新：{formatSiteDate(post.updatedAt, dateSettings)}</span>
            </div>
          </header>

          {/* 移动端 TOC（显示在正文上方） */}
          {headings.length >= 2 && (
            <div className="mb-[24px] xl:hidden">
              <TableOfContents headings={headings} />
            </div>
          )}

          <Separator className="mb-[32px] bg-border/30" />

          {/* 文章正文，同时处理代码块复制逻辑 */}
          <div 
            ref={contentRef}
            className="prose-monolith animate-fade-in delay-3" 
            dangerouslySetInnerHTML={{ __html: htmlContent }} 
            onClick={(e) => {
          const target = e.target as HTMLElement;
              const btn = target.closest('.copy-code-btn');
              if (btn) {
                const wrapper = btn.closest('.code-block-wrapper');
                const codeNode = wrapper?.querySelector('code');
                if (codeNode && codeNode.textContent) {
                  // 固定 SVG 常量（避免从 DOM 属性读取后设 innerHTML 的 XSS 风险）
                  const COPY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
                  const CHECK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-green-400"><path d="M20 6 9 17l-5-5"/></svg>';
                  navigator.clipboard.writeText(codeNode.textContent).then(() => {
                    btn.innerHTML = CHECK_SVG;
                    setTimeout(() => {
                      btn.innerHTML = COPY_SVG;
                    }, 2000);
                  }).catch(console.error);
                }
              }
            }}
          />

          <Separator className="mt-[48px] bg-border/30" />
          <div className="mt-[24px] flex items-center justify-between flex-wrap gap-[16px] animate-fade-in delay-4">
            <div className="flex items-center gap-[16px]">
              <Link href="/" className="inline-flex min-h-[44px] items-center gap-[6px] rounded-md text-[13px] text-muted-foreground transition-all duration-200 hover:-translate-x-[2px] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <ArrowLeft className="h-[14px] w-[14px]" />返回首页
              </Link>
              <span className="text-[12px] text-muted-foreground hidden sm:inline-block">发布于 {formatSiteDate(post.createdAt, dateSettings)}</span>
            </div>
            
            {/* 分享按钮组件 */}
            <ShareButtons title={post.title} />
          </div>

          {/* 表情反应 */}
          <PostReactions slug={post.slug} />

          {/* 修订历史：有存档快照时才渲染 */}
          <PostRevisions slug={post.slug} />

          {/* 系列导航 */}
          {post.seriesSlug && (
            <SeriesNav seriesSlug={post.seriesSlug} currentSlug={post.slug} />
          )}

          {/* 相关推荐 */}
          <RelatedPosts currentSlug={post.slug} currentTags={post.tags} />

          {/* 评论区 */}
          <CommentsSection slug={post.slug} />
        </article>

        {/* 桌面端 TOC 侧边栏 */}
        {headings.length >= 2 && (
          <div className="hidden xl:block">
            <TableOfContents headings={headings} />
          </div>
        )}
      </div>
      {/* 阅读模式控制面板 */}
      <ReadingControls
        isActive={readingMode}
        onClose={() => setReadingMode(false)}
        preferences={preferences}
        updatePreference={updatePreference}
      />
    </>
  );
}
