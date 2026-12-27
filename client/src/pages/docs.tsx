import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useParams } from "wouter";
import { Icon } from "@/components/ui/icon";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SeoHead } from "@/components/seo-head";
import { TableOfContents, ReadingProgressBar } from "@/components/toc";
import { fetchPost, fetchSeriesPosts, LockedPostError, ApiError, type LockInfo, type Post, type SeriesPost } from "@/lib/api";
import { UnlockGate } from "@/components/unlock-gate";
import { extractHeadings, renderMarkdown, renderMarkdownAsync, hasMathFormula, isKatexLoaded, type TocHeading } from "@/lib/markdown";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";
import { buildSeriesOverviewSummary, splitSeriesReadme } from "@/lib/series-readme";
import { handleCopyCodeClick } from "@/lib/copy-code";
import { useMermaidRenderer } from "@/hooks/use-mermaid";
import { resolveLightboxClick, type LightboxImageItem } from "@/lib/prose-images";

const README_SENTINEL = "__readme__";

function SeriesDirectory({
  seriesSlug,
  currentSlug,
  posts,
  mobile = false,
}: {
  seriesSlug: string;
  currentSlug: string;
  posts: SeriesPost[];
  mobile?: boolean;
}) {
  const isOverviewActive = currentSlug === README_SENTINEL;
  return (
    <nav aria-label={`${seriesSlug} 文档目录`} className={mobile ? "space-y-[4px]" : "sticky top-[88px] space-y-[10px]"}>
      <div className="flex items-center gap-[8px] text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
        <Icon name="list" className="h-[13px] w-[13px]" />
        <span>文档目录</span>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{posts.length}</span>
      </div>
      <div className="border-b border-border/15 pb-[6px]">
        {isOverviewActive ? (
          <div className="flex min-h-[40px] items-center gap-[8px] rounded-md border border-border/35 bg-card/60 px-[10px] py-[8px] text-[13px] font-medium text-foreground">
            <Icon name="file-text" className="h-[13px] w-[13px] shrink-0" />
            <span>系列 README · 概览</span>
          </div>
        ) : (
          <Link
            href={`/docs/${seriesSlug}`}
            className="flex min-h-[40px] items-center gap-[8px] rounded-md px-[10px] py-[8px] text-[13px] text-muted-foreground transition-colors hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Icon name="file-text" className="h-[13px] w-[13px] shrink-0" />
            <span>系列 README · 概览</span>
          </Link>
        )}
      </div>
      <ol className="space-y-[4px] pt-[2px]">
        {posts.map((item, idx) => {
          const active = item.slug === currentSlug;
          return (
            <li key={item.slug}>
              {active ? (
                <div className="flex min-h-[40px] items-start gap-[8px] rounded-md border border-border/35 bg-card/60 px-[10px] py-[8px] text-[13px] font-medium text-foreground">
                  <span className="mt-[2px] font-mono text-[11px] text-muted-foreground">{String(idx + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 leading-[1.45]">{item.title}</span>
                </div>
              ) : (
                <Link
                  href={`/docs/${seriesSlug}/${item.slug}`}
                  className="flex min-h-[40px] items-start gap-[8px] rounded-md px-[10px] py-[8px] text-[13px] text-muted-foreground transition-colors hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="mt-[2px] font-mono text-[11px] text-muted-foreground">{String(idx + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 leading-[1.45]">{item.title}</span>
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function DocsPage() {
  const params = useParams<{ seriesSlug: string; slug?: string }>();
  const { dateSettings, settings } = useSiteSettings();
  const [seriesPosts, setSeriesPosts] = useState<SeriesPost[]>([]);
  const [post, setPost] = useState<Post | null>(null);
  const [leadMetaPost, setLeadMetaPost] = useState<Post | null>(null);
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const [htmlContent, setHtmlContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [seriesLocked, setSeriesLocked] = useState(false);
  const [lockedLocks, setLockedLocks] = useState<LockInfo[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [lightboxImages, setLightboxImages] = useState<LightboxImageItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useMermaidRenderer(contentRef, htmlContent);

  const handleProseClick = (event: MouseEvent<HTMLDivElement>) => {
    handleCopyCodeClick(event);
    const resolved = resolveLightboxClick(contentRef.current, event.target);
    if (resolved) {
      event.preventDefault();
      setLightboxImages(resolved.images);
      setLightboxIndex(resolved.index);
    }
  };

  const isOverviewMode = !params.slug;

  useEffect(() => {
    if (!params.seriesSlug) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPost(null);
    setLeadMetaPost(null);
    setSeriesLocked(false);
    setLockedLocks([]);

    fetchSeriesPosts(params.seriesSlug)
      .then(async (items) => {
        if (cancelled) return;
        setSeriesPosts(items);

        if (params.slug) {
          // 章节阅读模式：即使系列下公开列表因单篇/标签加锁而为空，仍需继续请求目标文章，
          // 由后端 resolvePostAccess 与 LockedPostError 触发解锁入口，并核验 seriesSlug 归属。
          const currentPost = await fetchPost(params.slug);
          if ((currentPost.seriesSlug || "") !== params.seriesSlug) {
            throw new Error("文章不存在");
          }
          if (!cancelled) setPost(currentPost);
          return;
        }

        if (items.length === 0) throw new Error("文档系列不存在");

        // 系列 README 概览模式（/docs/:seriesSlug）：若有专属 readme 文章则渲染正文；否则提取首篇摘要辅助展示
        const { readmeItem, chapters } = splitSeriesReadme(items);
        if (readmeItem) {
          const readmePost = await fetchPost(readmeItem.slug);
          if ((readmePost.seriesSlug || "") !== params.seriesSlug) {
            throw new Error("文章不存在");
          }
          if (!cancelled) {
            setPost(readmePost);
            setLeadMetaPost(readmePost);
          }
          return;
        }

        const firstItem = chapters[0] ?? items[0];
        if (firstItem) {
          try {
            const candidate = await fetchPost(firstItem.slug);
            if (!cancelled && (candidate.seriesSlug || "") === params.seriesSlug) {
              setLeadMetaPost(candidate);
            }
          } catch {
            /* 首篇单独被锁或异常时不阻断系列 README 章节目录页展示 */
          }
        }
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.code === "series_locked") {
          setSeriesLocked(true);
          return;
        }
        if (cause instanceof LockedPostError) {
          setLockedLocks(cause.locks);
          return;
        }
        if (
          cause instanceof Error
          && (cause.message === "文档系列不存在" || cause.message === "文章不存在")
        ) {
          setError(cause.message);
          return;
        }
        setError("文档系列加载失败，请检查链接或稍后重试。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [params.seriesSlug, params.slug, reloadKey]);

  useEffect(() => {
    if (!post) {
      setHeadings([]);
      setHtmlContent("");
      return;
    }
    const nextHeadings = extractHeadings(post.content);
    setHeadings(nextHeadings);
    setHtmlContent(renderMarkdown(post.content));
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });

    if (!hasMathFormula(post.content) || isKatexLoaded()) {
      return;
    }

    let cancelled = false;
    void renderMarkdownAsync(post.content)
      .then((mathHtml) => {
        if (cancelled) return;
        setHeadings([...nextHeadings]);
        setHtmlContent(mathHtml);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [post]);

  const { readmeItem, chapters } = useMemo(() => splitSeriesReadme(seriesPosts), [seriesPosts]);
  const directoryPosts = chapters;
  const currentIndex = useMemo(
    () => (post ? directoryPosts.findIndex((item) => item.slug === post.slug) : -1),
    [directoryPosts, post],
  );
  const previous = currentIndex > 0 ? directoryPosts[currentIndex - 1] : null;
  const next = currentIndex >= 0 && currentIndex < directoryPosts.length - 1 ? directoryPosts[currentIndex + 1] : null;
  const seriesTitle = params.seriesSlug || "文档系列";

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1120px] px-[16px] py-[40px] sm:px-[20px] sm:py-[56px]">
        <div className="animate-pulse space-y-[16px]">
          <div className="h-[18px] w-[180px] rounded-md bg-card/30" />
          <div className="h-[42px] w-3/4 rounded-md bg-card/30" />
          <div className="h-[18px] w-full rounded-md bg-card/30" />
          <div className="h-[18px] w-5/6 rounded-md bg-card/30" />
        </div>
      </div>
    );
  }

  if (seriesLocked && params.seriesSlug) {
    return (
      <>
        <SeoHead title="受保护的文档系列" description="这个文档系列需要密码才能阅读。" url={`/docs/${params.seriesSlug}`} noindex />
        <UnlockGate
          seriesSlug={params.seriesSlug}
          locks={[{ kind: "series", key: params.seriesSlug }]}
          title="受保护的文档系列"
          onUnlocked={() => setReloadKey((value) => value + 1)}
        />
      </>
    );
  }

  if (lockedLocks.length > 0) {
    const lockedSlug = params.slug ?? readmeItem?.slug ?? seriesPosts[0]?.slug;
    if (lockedSlug) {
      return (
        <>
          <SeoHead title="受保护的文章" description="这篇文章需要密码才能阅读。" url={`/docs/${params.seriesSlug}/${lockedSlug}`} noindex />
          <UnlockGate
            slug={lockedSlug}
            locks={lockedLocks}
            onUnlocked={() => setReloadKey((value) => value + 1)}
          />
        </>
      );
    }
  }

  if (error || (!isOverviewMode && !post) || (isOverviewMode && seriesPosts.length === 0)) {
    return (
      <>
        <SeoHead
          title={error || "文档未找到"}
          url={params.seriesSlug ? `/docs/${params.seriesSlug}` : undefined}
          noindex
        />
        <div className="mx-auto flex w-full max-w-[720px] flex-1 items-center justify-center px-[20px] py-[80px] text-center">
          <div>
            <p className="text-[18px] font-medium text-foreground/80">{error || "文档未找到"}</p>
            <Link href="/" className="mt-[14px] inline-flex min-h-[44px] items-center rounded-md border border-border/25 px-[14px] text-[13px] text-muted-foreground transition-colors hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">返回首页</Link>
          </div>
        </div>
      </>
    );
  }

  const firstChapter = directoryPosts[0] ?? null;
  const overviewDescription = buildSeriesOverviewSummary({
    seriesTitle,
    chapterCount: directoryPosts.length,
    leadExcerpt: leadMetaPost?.excerpt,
  });

  if (isOverviewMode) {
    const seriesUrl = `/docs/${params.seriesSlug}`;
    return (
      <>
        <SeoHead
          title={`${seriesTitle} · 文档系列`}
          siteName={settings.site_title}
          description={overviewDescription}
          url={seriesUrl}
          type="website"
          breadcrumbs={[
            { name: "首页", url: "/" },
            { name: seriesTitle, url: seriesUrl },
          ]}
        />

        <div className="mx-auto w-full max-w-[1240px] px-[16px] sm:px-[20px] lg:px-[32px] xl:px-[20px]">
          <div className="flex items-center gap-[8px] py-[18px] text-[12px] text-muted-foreground print:hidden">
            <Link href="/" className="transition-colors hover:text-foreground">首页</Link>
            <Icon name="chevron-right" className="h-[12px] w-[12px]" />
            <span className="text-muted-foreground">文档</span>
            <Icon name="chevron-right" className="h-[12px] w-[12px]" />
            <span className="truncate text-foreground/80">{seriesTitle}</span>
          </div>

          <div className="mb-[20px] xl:hidden print:hidden">
            <Sheet>
              <SheetTrigger className="inline-flex min-h-[44px] items-center gap-[8px] rounded-md border border-border/25 bg-card/30 px-[12px] text-[13px] text-muted-foreground transition-colors hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <Icon name="menu" className="h-[15px] w-[15px]" />
                打开文档目录
              </SheetTrigger>
              <SheetContent side="left" className="w-[min(88vw,340px)] bg-background/95 p-[20px] backdrop-blur-xl">
                <SheetTitle className="mb-[20px] flex items-center gap-[8px] text-[15px]"><Icon name="book-open" className="h-[16px] w-[16px]" />{seriesTitle}</SheetTitle>
                <SeriesDirectory seriesSlug={params.seriesSlug} currentSlug={README_SENTINEL} posts={directoryPosts} mobile />
              </SheetContent>
            </Sheet>
          </div>

          <div className="grid gap-[28px] pb-[64px] xl:grid-cols-[200px_minmax(0,720px)_180px] xl:gap-[28px]">
            <aside className="hidden xl:block print:hidden">
              <SeriesDirectory seriesSlug={params.seriesSlug} currentSlug={README_SENTINEL} posts={directoryPosts} />
            </aside>

            <main className="min-w-0 space-y-[28px]">
              <header className="rounded-md border border-border/25 bg-background/30 p-[18px] sm:p-[24px]">
                <div className="mb-[14px] flex flex-wrap items-center gap-[8px]">
                  <span className="inline-flex items-center gap-[6px] font-mono text-[11px] uppercase text-muted-foreground">
                    <Icon name="file-text" className="h-[12px] w-[12px]" />
                    README · {seriesTitle}
                  </span>
                  {leadMetaPost?.category && (
                    <Badge variant="outline" className="h-[22px] rounded-[4px] px-[7px] text-[11px]">
                      {leadMetaPost.category}
                    </Badge>
                  )}
                </div>

                <h1 className="font-heading text-[30px] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[42px]">
                  {post ? post.title : seriesTitle}
                </h1>
                <p className="mt-[14px] max-w-[680px] text-[15px] leading-[1.8] text-muted-foreground">
                  {overviewDescription}
                </p>

                <div className="mt-[18px] flex flex-wrap items-center justify-between gap-[12px] border-t border-border/16 pt-[14px]">
                  <div className="flex flex-wrap items-center gap-[10px] text-[12px] text-muted-foreground">
                    <span>共 {directoryPosts.length} 篇章节</span>
                    {leadMetaPost?.updatedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>最近更新 {formatSiteDate(leadMetaPost.updatedAt, dateSettings)}</span>
                      </>
                    )}
                  </div>
                  {firstChapter && (
                    <Link
                      href={`/docs/${params.seriesSlug}/${firstChapter.slug}`}
                      className="inline-flex min-h-[40px] items-center gap-[6px] rounded-md bg-foreground px-[14px] text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      开始阅读
                      <Icon name="arrow-right" className="h-[14px] w-[14px]" />
                    </Link>
                  )}
                </div>
              </header>

              {post && (
                <section aria-label="系列 README 正文">
                  {headings.length >= 2 && (
                    <div className="mb-[24px] xl:hidden">
                      <TableOfContents headings={headings} />
                    </div>
                  )}
                  <div ref={contentRef} className="prose-monolith" dangerouslySetInnerHTML={{ __html: htmlContent }} onClick={handleProseClick} />
                </section>
              )}

              {directoryPosts.length > 0 && (
                <section aria-label="系列章节索引" className="rounded-md border border-border/20 bg-background/25 p-[18px] sm:p-[22px]">
                  <div className="mb-[14px] flex items-center justify-between border-b border-border/15 pb-[10px]">
                    <h2 className="flex items-center gap-[8px] text-[15px] font-semibold text-foreground">
                      <Icon name="list" className="h-[15px] w-[15px] text-muted-foreground" />
                      章节目录
                    </h2>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {directoryPosts.length} 篇
                    </span>
                  </div>
                  <ol className="space-y-[8px]">
                    {directoryPosts.map((item, idx) => (
                      <li key={item.slug}>
                        <Link
                          href={`/docs/${params.seriesSlug}/${item.slug}`}
                          className="group flex min-h-[52px] items-center justify-between gap-[12px] rounded-md border border-border/18 bg-card/15 px-[14px] py-[10px] transition-colors hover:border-border/40 hover:bg-card/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <div className="flex min-w-0 items-center gap-[12px]">
                            <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span className="truncate text-[14px] font-medium text-foreground">
                              {item.title}
                            </span>
                          </div>
                          <Icon name="chevron-right" className="h-[15px] w-[15px] shrink-0 text-muted-foreground transition-transform group-hover:translate-x-[2px] group-hover:text-foreground" />
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </main>

            <div className="hidden xl:col-start-3 xl:block">
              {post && headings.length >= 2 && <TableOfContents headings={headings} />}
            </div>
          </div>
        </div>
        <ImageLightbox
          images={lightboxImages}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
        />
      </>
    );
  }

  // 章节阅读模式（/docs/:seriesSlug/:slug）
  if (!post) return null;

  return (
    <>
      <SeoHead
        title={`${seriesTitle} · ${post.title}`}
        siteName={settings.site_title}
        description={post.excerpt || `${seriesTitle} 文档系列`}
        url={`/docs/${params.seriesSlug}/${post.slug}`}
        type="article"
        publishedTime={post.createdAt}
        modifiedTime={post.updatedAt}
        tags={post.tags}
        breadcrumbs={[
          { name: "首页", url: "/" },
          { name: "文档", url: `/docs/${params.seriesSlug}` },
          { name: post.title, url: `/docs/${params.seriesSlug}/${post.slug}` },
        ]}
      />
      <ReadingProgressBar />

      <div className="mx-auto w-full max-w-[1240px] px-[16px] sm:px-[20px] lg:px-[32px] xl:px-[20px]">
        <div className="flex items-center gap-[8px] py-[18px] text-[12px] text-muted-foreground print:hidden">
          <Link href="/" className="transition-colors hover:text-foreground">首页</Link>
          <Icon name="chevron-right" className="h-[12px] w-[12px]" />
          <span className="text-muted-foreground">文档</span>
          <Icon name="chevron-right" className="h-[12px] w-[12px]" />
          <Link href={`/docs/${params.seriesSlug}`} className="truncate text-foreground/80 transition-colors hover:text-foreground">
            {seriesTitle}
          </Link>
        </div>

        <div className="mb-[20px] xl:hidden print:hidden">
          <Sheet>
            <SheetTrigger className="inline-flex min-h-[44px] items-center gap-[8px] rounded-md border border-border/25 bg-card/30 px-[12px] text-[13px] text-muted-foreground transition-colors hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <Icon name="menu" className="h-[15px] w-[15px]" />
              打开文档目录
            </SheetTrigger>
            <SheetContent side="left" className="w-[min(88vw,340px)] bg-background/95 p-[20px] backdrop-blur-xl">
              <SheetTitle className="mb-[20px] flex items-center gap-[8px] text-[15px]"><Icon name="book-open" className="h-[16px] w-[16px]" />{seriesTitle}</SheetTitle>
              <SeriesDirectory seriesSlug={params.seriesSlug} currentSlug={post.slug} posts={directoryPosts} mobile />
            </SheetContent>
          </Sheet>
        </div>

        <div className="grid gap-[28px] pb-[64px] xl:grid-cols-[200px_minmax(0,720px)_180px] xl:gap-[28px]">
          <aside className="hidden xl:block print:hidden">
            <SeriesDirectory seriesSlug={params.seriesSlug} currentSlug={post.slug} posts={directoryPosts} />
          </aside>

          <article className="min-w-0">
            <header className="mb-[28px] rounded-md border border-border/20 bg-background/25 p-[18px] sm:p-[24px]">
              <div className="mb-[16px] flex flex-wrap items-center gap-[8px]">
                <Link
                  href={`/docs/${params.seriesSlug}`}
                  className="inline-flex items-center gap-[6px] font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Icon name="book-open" className="h-[12px] w-[12px]" />DOCS / {seriesTitle.toUpperCase()}
                </Link>
                {post.category && <Badge variant="outline" className="h-[22px] rounded-[4px] px-[7px] text-[11px]">{post.category}</Badge>}
              </div>
              <h1 className="font-heading text-[30px] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[42px]">{post.title}</h1>
              <p className="mt-[14px] max-w-[680px] text-[15px] leading-[1.8] text-muted-foreground">{post.excerpt}</p>
              <div className="mt-[18px] flex flex-wrap items-center gap-[10px] border-t border-border/16 pt-[12px] text-[12px] text-muted-foreground">
                <span>{formatSiteDate(post.createdAt, dateSettings)}</span>
                {currentIndex >= 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{currentIndex + 1} / {directoryPosts.length}</span>
                  </>
                )}
              </div>
            </header>

            {headings.length >= 2 && <div className="mb-[24px] xl:hidden"><TableOfContents headings={headings} /></div>}

            <div ref={contentRef} className="prose-monolith" dangerouslySetInnerHTML={{ __html: htmlContent }} onClick={handleProseClick} />

            <div className="mt-[44px] grid grid-cols-1 gap-[10px] border-t border-border/20 pt-[20px] sm:grid-cols-2 print:hidden">
              {previous ? (
                <Link href={`/docs/${params.seriesSlug}/${previous.slug}`} className="group flex min-h-[72px] min-w-0 items-center gap-[10px] rounded-md border border-border/18 bg-card/15 p-[12px] transition-colors hover:bg-card/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <Icon name="chevron-left" className="h-[16px] w-[16px] shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-[2px]" />
                  <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">上一篇</span><span className="mt-[4px] block truncate text-[13px] text-foreground/85">{previous.title}</span></span>
                </Link>
              ) : <div className="hidden sm:block" />}
              {next && (
                <Link href={`/docs/${params.seriesSlug}/${next.slug}`} className="group flex min-h-[72px] min-w-0 items-center justify-end gap-[10px] rounded-md border border-border/18 bg-card/15 p-[12px] text-right transition-colors hover:bg-card/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">下一篇</span><span className="mt-[4px] block truncate text-[13px] text-foreground/85">{next.title}</span></span><Icon name="chevron-right" className="h-[16px] w-[16px] shrink-0 text-muted-foreground transition-transform group-hover:translate-x-[2px]" />
                </Link>
              )}
            </div>
          </article>

          <div className="hidden xl:col-start-3 xl:block print:hidden">
            {headings.length >= 2 && <TableOfContents headings={headings} />}
          </div>
        </div>
      </div>
      <ImageLightbox
        images={lightboxImages}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
      />
    </>
  );
}
