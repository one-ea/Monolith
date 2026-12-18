import { useEffect, useState, useMemo } from "react";
import { Link } from "wouter";
import { fetchPosts, type PostMeta } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { Badge } from "@/components/ui/badge";

type RelatedPostsProps = {
  currentSlug: string;
  currentTags: string[];
};

function compareCreatedDesc(a: PostMeta, b: PostMeta): number {
  const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  return diff !== 0 ? diff : b.slug.localeCompare(a.slug);
}

/**
 * 文末延伸阅读组件
 * 复用一次公开文章列表：提供按时间顺序的上一篇 / 下一篇导航 + 基于标签交集的相关推荐
 */
export function RelatedPosts({ currentSlug, currentTags }: RelatedPostsProps) {
  const [allPosts, setAllPosts] = useState<PostMeta[]>([]);

  useEffect(() => {
    fetchPosts().then(setAllPosts).catch(() => {});
  }, []);

  const { newerPost, olderPost } = useMemo(() => {
    if (allPosts.length < 2) return { newerPost: null, olderPost: null };
    const chronological = [...allPosts].sort(compareCreatedDesc);
    const idx = chronological.findIndex((p) => p.slug === currentSlug);
    if (idx === -1) return { newerPost: null, olderPost: null };
    return {
      newerPost: idx > 0 ? chronological[idx - 1] : null,
      olderPost: idx < chronological.length - 1 ? chronological[idx + 1] : null,
    };
  }, [allPosts, currentSlug]);

  const related = useMemo(() => {
    if (allPosts.length === 0 || currentTags.length === 0) return [];

    const currentTagSet = new Set(currentTags);

    return allPosts
      .filter((p) => p.slug !== currentSlug)
      .map((p) => {
        const overlap = p.tags.filter((t) => currentTagSet.has(t)).length;
        return { post: p, score: overlap };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || compareCreatedDesc(a.post, b.post))
      .slice(0, 3)
      .map((item) => item.post);
  }, [allPosts, currentSlug, currentTags]);

  if (!newerPost && !olderPost && related.length === 0) return null;

  return (
    <>
      {(newerPost || olderPost) && (
        <nav
          aria-label="相邻文章导航"
          className="mt-[36px] grid grid-cols-1 gap-[12px] sm:grid-cols-2 animate-fade-in"
        >
          {newerPost ? (
            <Link
              href={`/posts/${newerPost.slug}`}
              className="group flex min-h-[76px] flex-col justify-between rounded-md border border-border/20 bg-card/10 p-[14px] transition-all duration-200 hover:-translate-y-[2px] hover:border-border/40 hover:bg-card/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="inline-flex items-center gap-[4px] text-[11px] text-muted-foreground">
                <Icon name="arrow-left" className="h-[12px] w-[12px]" />
                上一篇（较新）
              </span>
              <span className="mt-[6px] line-clamp-2 text-[14px] font-medium text-foreground/90 transition-colors group-hover:text-foreground">
                {newerPost.title}
              </span>
            </Link>
          ) : (
            <div className="hidden sm:block" aria-hidden="true" />
          )}

          {olderPost ? (
            <Link
              href={`/posts/${olderPost.slug}`}
              className="group flex min-h-[76px] flex-col justify-between rounded-md border border-border/20 bg-card/10 p-[14px] text-left transition-all duration-200 hover:-translate-y-[2px] hover:border-border/40 hover:bg-card/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-right"
            >
              <span className="inline-flex items-center gap-[4px] text-[11px] text-muted-foreground sm:justify-end">
                下一篇（较早）
                <Icon name="arrow-right" className="h-[12px] w-[12px]" />
              </span>
              <span className="mt-[6px] line-clamp-2 text-[14px] font-medium text-foreground/90 transition-colors group-hover:text-foreground">
                {olderPost.title}
              </span>
            </Link>
          ) : null}
        </nav>
      )}

      {related.length > 0 && (
        <section className="mt-[48px] animate-fade-in">
          <h2 className="mb-[20px] flex items-center gap-[8px] text-[14px] font-medium uppercase tracking-normal text-muted-foreground">
            <span className="h-[1px] flex-1 bg-border/20" />
            相关推荐
            <span className="h-[1px] flex-1 bg-border/20" />
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-[12px]">
            {related.map((post) => (
              <Link
                key={post.slug}
                href={`/posts/${post.slug}`}
                className="group relative flex flex-col rounded-md border border-border/15 bg-card/5 p-[16px] transition-all duration-300 hover:-translate-y-[2px] hover:border-border/35 hover:bg-card/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <div className={`mb-[12px] h-[2px] w-[32px] rounded-full bg-gradient-to-r ${post.coverColor || "from-gray-500/30 to-gray-600/30"} grayscale transition-all duration-300 group-hover:w-[48px]`} />

                <div className="mb-[8px] flex flex-wrap gap-[4px]">
                  {post.tags.slice(0, 2).map((tag) => (
                    <Badge key={tag} variant="secondary" className="h-[18px] rounded-[3px] px-[6px] text-[10px] font-normal">
                      {tag}
                    </Badge>
                  ))}
                </div>

                <h3 className="text-[14px] font-medium leading-[1.5] text-foreground/85 group-hover:text-foreground transition-colors line-clamp-2 flex-1">
                  {post.title}
                </h3>

                <div className="mt-[12px] flex items-center text-[11px] text-muted-foreground transition-colors group-hover:text-foreground">
                  阅读全文
                  <Icon name="arrow-right" className="ml-[4px] h-[10px] w-[10px] translate-x-0 group-hover:translate-x-[3px] transition-transform" />
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
