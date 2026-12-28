import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import type { PostMeta } from "@/lib/api";
import { clampCardHeight, clampCardWidth, getArticleCardGridClass, getArticleCardImageMode } from "@/lib/card-layout";
import { Icon } from "@/components/ui/icon";
import { useCallback, useSyncExternalStore, type CSSProperties } from "react";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";
import { tagHueClass } from "@/lib/tag-color";

function useMediaQuery(query: string | null): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!query || typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onStoreChange);
      return () => mql.removeEventListener("change", onStoreChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (!query) return true;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot, () => !query);
}

export function ArticleCard({
  post,
  priority = false,
  overrideWidth,
  overrideHeight,
  disableGridClass = false,
  surfaceStyle = "classic",
  disableNavigation = false,
}: {
  post: PostMeta;
  priority?: boolean;
  overrideWidth?: number;
  overrideHeight?: number;
  disableGridClass?: boolean;
  surfaceStyle?: "classic" | "soft" | "bordered";
  disableNavigation?: boolean;
}) {
  const { dateSettings } = useSiteSettings();
  const imgLoading = priority ? "eager" : "lazy";
  const imgFetchPriority = priority ? "high" : undefined;
  const width = clampCardWidth(overrideWidth ?? post.cardWidth);
  const height = clampCardHeight(overrideHeight ?? post.cardHeight);
  const cover = post.coverImage?.trim() || "";
  const imageMode = getArticleCardImageMode(width, height, Boolean(cover));
  const responsiveCoverQuery =
    imageMode === "side"
      ? "(min-width: 48rem)"
      : imageMode === "thumbnail"
        ? "(min-width: 40rem)"
        : null;
  const showResponsiveCover = useMediaQuery(responsiveCoverQuery);
  const isBackground = imageMode === "background";
  const compact = height < 190;
  const style = {
    "--article-card-height": `${height}px`,
  } as CSSProperties;
  const gridClass = disableGridClass ? "" : getArticleCardGridClass(width);
  const surfaceClass =
    surfaceStyle === "soft"
      ? "border-border/28 bg-card/42 hover:border-border/60 hover:bg-card/65"
      : surfaceStyle === "bordered"
        ? "border-border/90 bg-card/82 hover:border-ring/65 hover:bg-card/92"
        : "border-border/75 bg-card/70 hover:border-border hover:bg-card/85";
  const titleClass = "home-article-title line-clamp-2 font-heading text-[20px] font-semibold leading-snug tracking-[-0.018em] text-foreground transition-colors duration-200 group-hover:text-foreground/90 lg:text-[23px]";
  const excerptClass = compact
    ? "home-article-excerpt mt-[8px] line-clamp-1 text-[13px] leading-[1.65] text-muted-foreground"
    : "home-article-excerpt mt-[10px] line-clamp-2 text-[14px] leading-[1.75] text-muted-foreground";

  const meta = (
    <div className="mb-[10px] flex flex-wrap items-center gap-[8px]">
      {post.pinned && (
        <Badge variant="outline" className="h-[24px] rounded-[4px] border-amber-600/35 bg-amber-500/12 px-[8px] text-[12px] font-normal tracking-normal text-amber-800 dark:border-amber-400/35 dark:bg-amber-400/12 dark:text-amber-300">
          <Icon name="pin" className="h-[12px] w-[12px]" />
          置顶
        </Badge>
      )}
      {post.tags.slice(0, 2).map((tag) => (
        <Badge key={tag} variant="secondary" className={`tag-chip ${tagHueClass(tag)} h-[24px] rounded-[4px] px-[8px] text-[12px] font-normal tracking-normal`}>{tag}</Badge>
      ))}
      <span className="inline-flex items-center gap-[4px] text-[12px] text-muted-foreground">
        <Icon name="calendar" className="h-[12px] w-[12px]" />
        {formatSiteDate(post.createdAt, dateSettings)}
      </span>
    </div>
  );

  const body = (
    <>
      {meta}
      <h2 className={titleClass}>{post.title}</h2>
      <p className={excerptClass}>{post.excerpt}</p>
      <div className={`mt-auto flex min-h-[36px] items-end justify-between gap-[12px] ${compact ? "pt-[8px]" : "pt-[14px]"}`}>
        <span className="inline-flex min-w-0 items-center gap-[4px] text-[12px] text-muted-foreground">
          <Icon name="folder" className="h-[12px] w-[12px] shrink-0" />
          <span className="truncate">{post.category || "未分类"}</span>
        </span>
        <span className="inline-flex items-center gap-[6px] text-[13px] text-muted-foreground transition-colors duration-200 group-hover:text-foreground">
          阅读全文
          <Icon name="arrow-right" className="h-[14px] w-[14px] transition-transform duration-200 group-hover:translate-x-[3px]" />
        </span>
      </div>
    </>
  );

  const articleEl = (
    <article
      className={`home-article-container relative glass-surface flex h-full min-h-[var(--article-card-height)] overflow-hidden rounded-md border transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${disableNavigation ? "" : "hover:-translate-y-[2px]"} ${surfaceClass} ${isBackground ? "bg-card/80" : ""}`}
    >
        {imageMode === "background" && (
          <>
            <img src={cover} alt="" loading={imgLoading} fetchPriority={imgFetchPriority} decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-40 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]" />
            <div className="absolute inset-0 bg-gradient-to-br from-background/92 via-background/74 to-background/44" />
            <div className="relative flex min-h-0 w-full flex-col p-[16px] sm:p-[18px] lg:p-[20px]">{body}</div>
          </>
        )}
        {imageMode === "side" && (
          <div className="grid min-h-0 w-full md:grid-cols-[minmax(0,1fr)_34%]">
            <div className="flex min-w-0 flex-col p-[16px] sm:p-[18px] lg:p-[20px]">{body}</div>
            <div className="hidden border-l border-border/55 md:relative md:block">
              {showResponsiveCover && (
                <img src={cover} alt={post.title} loading={imgLoading} fetchPriority={imgFetchPriority} decoding="async" className="h-full w-full object-cover opacity-80 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04] md:absolute md:inset-0" />
              )}
            </div>
          </div>
        )}
        {imageMode === "top" && (
          <div className="flex min-h-0 w-full flex-col">
            <div className="h-[132px] overflow-hidden border-b border-border/55">
              <img src={cover} alt={post.title} loading={imgLoading} fetchPriority={imgFetchPriority} decoding="async" className="h-full w-full object-cover opacity-80 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col p-[16px] sm:p-[18px] lg:p-[20px]">{body}</div>
          </div>
        )}
        {imageMode === "thumbnail" && (
          <div className="flex min-h-0 w-full gap-[14px] p-[16px] sm:p-[18px] lg:p-[20px]">
            <div className="flex min-w-0 flex-1 flex-col">{body}</div>
            <div className="hidden h-[76px] w-[116px] shrink-0 overflow-hidden rounded-md border border-border/55 sm:block">
              {showResponsiveCover && (
                <img src={cover} alt={post.title} loading={imgLoading} fetchPriority={imgFetchPriority} decoding="async" className="h-full w-full object-cover opacity-80 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]" />
              )}
            </div>
          </div>
        )}
        {imageMode === "text" && (
          <div className="flex min-h-0 w-full flex-col p-[16px] sm:p-[18px] lg:p-[20px]">{body}</div>
        )}
    </article>
  );

  if (disableNavigation) {
    return (
      <div className={`group block min-h-0 flex-1 w-full rounded-md ${gridClass}`} style={style}>
        {articleEl}
      </div>
    );
  }

  return (
    <Link
      href={`/posts/${post.slug}`}
      className={`group block h-full w-full rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${gridClass}`}
      style={style}
    >
      {articleEl}
    </Link>
  );
}
