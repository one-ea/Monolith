import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { fetchPosts, type PostMeta } from "@/lib/api";
import { AnimateIn } from "@/hooks/use-animate";
import { SeoHead } from "@/components/seo-head";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate, getSiteDateYear } from "@/lib/date-format";
import { tagHueClass } from "@/lib/tag-color";

export function ArchivePage() {
  const { dateSettings } = useSiteSettings();
  const searchString = useSearch();
  const [posts, setPosts] = useState<PostMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
  const visiblePosts = posts.filter((post) => {
    if (selectedCategory && post.category !== selectedCategory) return false;
    if (selectedTag && !post.tags.includes(selectedTag)) return false;
    return true;
  });

  const grouped = new Map<string, PostMeta[]>();
  for (const post of visiblePosts) {
    const year = getSiteDateYear(post.createdAt, dateSettings);
    if (!grouped.has(year)) grouped.set(year, []);
    grouped.get(year)!.push(post);
  }
  const years = Array.from(grouped.keys()).sort((a, b) => Number(b) - Number(a));
  const archiveTitle = selectedCategory && selectedTag
    ? `分类：${selectedCategory} · 标签：${selectedTag}`
    : selectedCategory
      ? `分类：${selectedCategory}`
      : selectedTag
        ? `标签：${selectedTag}`
        : "归档";
  const archiveDescription = selectedCategory && selectedTag
    ? `共 ${visiblePosts.length} 篇 ${selectedCategory} 分类下「${selectedTag}」标签文章，按时间倒序排列。`
    : selectedCategory
      ? `共 ${visiblePosts.length} 篇 ${selectedCategory} 分类文章，按时间倒序排列。`
      : selectedTag
        ? `共 ${visiblePosts.length} 篇「${selectedTag}」标签文章，按时间倒序排列。`
        : `共 ${posts.length} 篇文章，按时间倒序排列。`;
  const queryParts: string[] = [];
  if (selectedCategory) queryParts.push(`category=${encodeURIComponent(selectedCategory)}`);
  if (selectedTag) queryParts.push(`tag=${encodeURIComponent(selectedTag)}`);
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
        <p className="font-mono text-[11px] uppercase text-muted-foreground/42">Archive Index</p>
        <div className="mt-[10px] flex flex-col gap-[14px] sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-heading text-[28px] font-semibold tracking-[-0.03em] sm:text-[36px]">{archiveTitle}</h1>
            <p className="mt-[8px] text-[14px] leading-[1.7] text-muted-foreground">{archiveDescription}</p>
          </div>
          {(selectedCategory || selectedTag) && (
            <Link href="/archive" className="inline-flex min-h-[40px] items-center justify-center rounded-md border border-border/20 px-[12px] text-[12px] text-muted-foreground/70 transition-colors hover:bg-accent/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              查看全部
            </Link>
          )}
        </div>
      </div>
      <Separator className="my-[24px] bg-border/25" />

      {loading ? (
        <div className="space-y-[12px]">{[1, 2, 3, 4].map((i) => <div key={i} className="h-[44px] animate-pulse rounded bg-card/20" />)}</div>
      ) : error ? (
        <div className="rounded-md border border-dashed border-red-400/25 bg-red-400/8 px-[20px] py-[52px] text-center">
          <p className="text-[15px] font-medium text-red-400/90">{error}</p>
          <button
            type="button"
            onClick={loadPosts}
            className="mt-[14px] inline-flex min-h-[40px] items-center rounded-md border border-border/20 px-[12px] text-[12px] text-muted-foreground/75 transition-colors hover:bg-accent/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            重试
          </button>
        </div>
      ) : visiblePosts.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/25 bg-background/20 px-[20px] py-[52px] text-center">
          <p className="text-[15px] font-medium text-foreground/80">
            {selectedCategory || selectedTag ? "没有找到匹配文章" : "暂无文章"}
          </p>
          <p className="mx-auto mt-[8px] max-w-[360px] text-[13px] leading-[1.7] text-muted-foreground/60">
            {selectedCategory || selectedTag
              ? "当前筛选条件下暂无可见文章，可以返回全部归档继续浏览。"
              : "博客暂无已发布文章，请稍后再来。"}
          </p>
        </div>
      ) : (
        years.map((year, yi) => (
          <AnimateIn key={year} delay={`delay-${Math.min(yi, 4)}`} className="mb-[32px]">
            <div className="mb-[12px] flex items-center gap-[12px]">
              <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em] text-muted-foreground/45">{year}</h2>
              <div className="h-px flex-1 bg-border/18" />
              <span className="font-mono text-[11px] text-muted-foreground/32">{grouped.get(year)!.length} 篇</span>
            </div>
            <div className="overflow-hidden rounded-md border border-border/16 bg-background/22">
              {grouped.get(year)!.map((post) => (
                <Link key={post.slug} href={`/posts/${post.slug}`} className="group grid min-h-[52px] grid-cols-[86px_minmax(0,1fr)] items-center gap-[12px] border-b border-border/10 px-[12px] py-[10px] transition-all duration-200 last:border-b-0 hover:bg-accent/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:grid-cols-[106px_minmax(0,1fr)_160px]">
                  <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground/40">{formatSiteDate(post.createdAt, dateSettings).replace(/\d{4}年/, "")}</span>
                  <span className="min-w-0 truncate text-[15px] text-foreground transition-colors duration-200 group-hover:text-foreground/82">{post.title}</span>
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
