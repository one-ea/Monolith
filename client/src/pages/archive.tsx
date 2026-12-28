import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Separator } from "@/components/ui/separator";

const KnowledgeGraph = lazy(() =>
  import("@/components/knowledge-graph").then((m) => ({ default: m.KnowledgeGraph })),
);
import { fetchPosts, type PostMeta } from "@/lib/api";
import { AnimateIn } from "@/hooks/use-animate";
import { SeoHead } from "@/components/seo-head";
import { PublishingCadence } from "@/components/publishing-cadence";
import { LoadErrorNotice } from "@/components/status-notice";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate, getSiteDateYear, getSiteDateYearMonth } from "@/lib/date-format";
import { tagHueClass } from "@/lib/tag-color";

function compareByCreatedDesc(a: PostMeta, b: PostMeta): number {
  const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  return diff !== 0 ? diff : b.slug.localeCompare(a.slug);
}

export function ArchivePage() {
  const { dateSettings } = useSiteSettings();
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const [posts, setPosts] = useState<PostMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "graph">("list");

  const loadPosts = () => {
    setLoading(true);
    setError("");
    fetchPosts()
      .then((data) => {
        setPosts(data);
        setError("");
      })
      .catch((err: unknown) => {
        console.error(err);
        setError("归档加载失败，请检查网络后重试。");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadPosts();
  }, []);

  const params = new URLSearchParams(searchString);
  const selectedCategory = params.get("category") || "";
  const selectedTag = params.get("tag") || "";
  const selectedMonth = params.get("month") || "";

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      const category = post.category?.trim();
      if (category) counts.set(category, (counts.get(category) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"));
  }, [posts]);

  const tagOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const tag of post.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .slice(0, 14);
  }, [posts]);

  const visiblePosts = useMemo(
    () =>
      posts
        .filter((post) => {
          if (selectedCategory && post.category !== selectedCategory) return false;
          if (selectedTag && !post.tags.includes(selectedTag)) return false;
          if (selectedMonth && getSiteDateYearMonth(post.createdAt, dateSettings) !== selectedMonth) return false;
          return true;
        })
        .sort(compareByCreatedDesc),
    [posts, selectedCategory, selectedTag, selectedMonth, dateSettings],
  );

  const updateFilter = (key: "category" | "tag" | "month", value: string) => {
    const next = new URLSearchParams(searchString);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    const qs = next.toString();
    setLocation(qs ? `/archive?${qs}` : "/archive");
  };

  const handleSelectMonth = (monthKey: string) => {
    updateFilter("month", monthKey);
  };

  const grouped = new Map<string, PostMeta[]>();
  for (const post of visiblePosts) {
    const year = getSiteDateYear(post.createdAt, dateSettings);
    if (!grouped.has(year)) grouped.set(year, []);
    grouped.get(year)!.push(post);
  }
  const years = Array.from(grouped.keys()).sort((a, b) => Number(b) - Number(a));
  const titleParts: string[] = [];
  if (selectedCategory) titleParts.push(`分类：${selectedCategory}`);
  if (selectedTag) titleParts.push(`标签：${selectedTag}`);
  if (selectedMonth) titleParts.push(`月份：${selectedMonth}`);
  const archiveTitle = titleParts.length > 0 ? titleParts.join(" · ") : "归档";

  const archiveDescription = titleParts.length > 0
    ? `共 ${visiblePosts.length} 篇符合筛选条件的已发布文章，按时间倒序排列。`
    : `共 ${posts.length} 篇文章，按时间倒序排列。`;
  const queryParts: string[] = [];
  if (selectedCategory) queryParts.push(`category=${encodeURIComponent(selectedCategory)}`);
  if (selectedTag) queryParts.push(`tag=${encodeURIComponent(selectedTag)}`);
  if (selectedMonth) queryParts.push(`month=${encodeURIComponent(selectedMonth)}`);
  const archiveUrl = queryParts.length > 0 ? `/archive?${queryParts.join("&")}` : "/archive";
  const categoryUrl = selectedCategory
    ? `/archive?category=${encodeURIComponent(selectedCategory)}`
    : "/archive";
  const breadcrumbs = [
    { name: "首页", url: "/" },
    { name: "归档", url: "/archive" },
    ...(selectedCategory ? [{ name: `分类：${selectedCategory}`, url: categoryUrl }] : []),
    ...(selectedTag ? [{ name: `标签：${selectedTag}`, url: archiveUrl }] : []),
  ];

  return (
    <div className="mx-auto w-full max-w-[900px] px-[16px] py-[32px] lg:px-0 lg:py-[56px]">
      <SeoHead title={archiveTitle} description={archiveDescription} url={archiveUrl} breadcrumbs={breadcrumbs} />
      <div className="animate-fade-in-up rounded-md border border-border/20 bg-background/30 p-[18px] sm:p-[22px]">
        <p className="font-mono text-[11px] uppercase text-muted-foreground">Archive Index</p>
        <div className="mt-[10px] flex flex-col gap-[14px] sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-heading text-[28px] font-semibold tracking-[-0.03em] sm:text-[36px]">{archiveTitle}</h1>
            <p className="mt-[8px] text-[14px] leading-[1.7] text-muted-foreground">{archiveDescription}</p>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="inline-flex items-center rounded-md border border-border/25 bg-background/40 p-[2px]" role="group" aria-label="归档视图">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-pressed={viewMode === "list"}
                className={`inline-flex min-h-[34px] items-center gap-[5px] rounded-sm px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  viewMode === "list" ? "bg-foreground font-medium text-background" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon name="list" className="h-[13px] w-[13px]" />
                <span>列表</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("graph")}
                aria-pressed={viewMode === "graph"}
                className={`inline-flex min-h-[34px] items-center gap-[5px] rounded-sm px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  viewMode === "graph" ? "bg-foreground font-medium text-background" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon name="shapes" className="h-[13px] w-[13px]" />
                <span>图谱</span>
              </button>
            </div>
            {(selectedCategory || selectedTag || selectedMonth) && (
              <Link href="/archive" className="inline-flex min-h-[40px] items-center justify-center rounded-md border border-border/20 px-[12px] text-[12px] text-muted-foreground transition-colors hover:bg-accent/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                查看全部
              </Link>
            )}
          </div>
        </div>
      </div>
      <Separator className="my-[24px] bg-border/25" />

      {!loading && !error && posts.length > 0 && (
        <>
          <PublishingCadence
            posts={posts}
            dateSettings={dateSettings}
            variant="full"
            selectedMonth={selectedMonth}
            onSelectMonth={handleSelectMonth}
          />
          {(categoryOptions.length > 0 || tagOptions.length > 0) && (
            <div className="mb-[24px] space-y-[12px] rounded-md border border-border/16 bg-background/20 p-[14px]">
              {categoryOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="mr-[4px] text-[12px] text-muted-foreground">分类：</span>
                  <button
                    type="button"
                    onClick={() => updateFilter("category", "")}
                    aria-pressed={!selectedCategory}
                    className={`min-h-[36px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                      !selectedCategory
                        ? "border-foreground/50 bg-foreground text-background font-medium"
                        : "border-border/25 bg-background/35 text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                    }`}
                  >
                    全部
                  </button>
                  {categoryOptions.map(([cat, count]) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => updateFilter("category", active ? "" : cat)}
                        aria-pressed={active}
                        className={`min-h-[36px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                          active
                            ? "border-foreground/50 bg-foreground text-background font-medium"
                            : "border-border/25 bg-background/35 text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                        }`}
                      >
                        {cat} <span className="ml-[2px] opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {tagOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="mr-[4px] text-[12px] text-muted-foreground">热门标签：</span>
                  {tagOptions.map(([tag]) => {
                    const active = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => updateFilter("tag", active ? "" : tag)}
                        aria-pressed={active}
                        className={`min-h-[36px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                          active
                            ? "border-foreground/50 bg-foreground text-background font-medium"
                            : "border-border/20 bg-background/25 text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {viewMode === "graph" ? (
        <Suspense fallback={<div className="h-[320px] animate-pulse rounded-md border border-border/20 bg-card/20" />}>
          <KnowledgeGraph selectedTag={selectedTag} />
        </Suspense>
      ) : loading ? (
        <div className="space-y-[12px]">{[1, 2, 3, 4].map((i) => <div key={i} className="h-[44px] animate-pulse rounded bg-card/20" />)}</div>
      ) : error ? (
        <LoadErrorNotice message={error} onRetry={loadPosts} />
      ) : visiblePosts.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/25 bg-background/20 px-[20px] py-[52px] text-center">
          <p className="text-[15px] font-medium text-foreground/80">
            {selectedCategory || selectedTag || selectedMonth ? "没有找到匹配文章" : "暂无文章"}
          </p>
          <p className="mx-auto mt-[8px] max-w-[360px] text-[13px] leading-[1.7] text-muted-foreground">
            {selectedCategory || selectedTag || selectedMonth
              ? "当前筛选条件下暂无可见文章，可以返回全部归档继续浏览。"
              : "博客暂无已发布文章，请稍后再来。"}
          </p>
        </div>
      ) : (
        years.map((year, yi) => (
          <AnimateIn key={year} delay={`delay-${Math.min(yi, 4)}`} className="mb-[32px]">
            <div className="mb-[12px] flex items-center gap-[12px]">
              <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em] text-muted-foreground">{year}</h2>
              <div className="h-px flex-1 bg-border/18" />
              <span className="font-mono text-[11px] text-muted-foreground">{grouped.get(year)!.length} 篇</span>
            </div>
            <div className="overflow-hidden rounded-md border border-border/16 bg-background/22">
              {grouped.get(year)!.map((post) => (
                <Link key={post.slug} href={`/posts/${post.slug}`} className="group grid min-h-[52px] grid-cols-[86px_minmax(0,1fr)] items-center gap-[12px] border-b border-border/10 px-[12px] py-[10px] transition-all duration-200 last:border-b-0 hover:bg-accent/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:grid-cols-[106px_minmax(0,1fr)_160px]">
                  <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground">{formatSiteDate(post.createdAt, dateSettings).replace(/\d{4}年/, "")}</span>
                  <span className="min-w-0 truncate text-[15px] text-foreground transition-colors duration-200 group-hover:text-foreground/82">
                    {post.pinned && (
                      <span className="mr-[6px] inline-block rounded-[3px] border border-border/35 bg-card/40 px-[5px] py-[1px] align-middle text-[10px] font-medium text-muted-foreground">置顶</span>
                    )}
                    {post.title}
                  </span>
                  <div className="ml-auto hidden shrink-0 gap-[4px] sm:flex">
                    {post.tags.slice(0, 1).map((tag) => (
                      <Badge key={tag} variant="outline" className={`tag-chip ${tagHueClass(tag)} h-[20px] rounded-[3px] px-[6px] text-[11px] font-normal`}>{tag}</Badge>
                    ))}
                  </div>
                </Link>
              ))}
            </div>
          </AnimateIn>
        ))
      )}
    </div>
  );
}
