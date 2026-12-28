import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { SeoHead } from "@/components/seo-head";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { LoadErrorNotice } from "@/components/status-notice";
import { fetchNotes, type NoteItem } from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";
import { tagHueClass } from "@/lib/tag-color";
import type { LightboxImageItem } from "@/lib/prose-images";

export function NotesPage({ mode = "notes" }: { mode?: "notes" | "now" }) {
  const isNowView = mode === "now";
  const { settings, dateSettings } = useSiteSettings();
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [lightboxImages, setLightboxImages] = useState<LightboxImageItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const siteTitle = settings.site_title?.trim() || "Monolith";

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchNotes(20);
      setNotes(data.items);
      setHasMore(data.hasMore);
      setNextBeforeId(data.nextBeforeId);
    } catch {
      setError("碎碎念加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextBeforeId || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchNotes(20, nextBeforeId);
      setNotes((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...data.items.filter((item) => !seen.has(item.id))];
      });
      setHasMore(data.hasMore);
      setNextBeforeId(data.nextBeforeId);
    } catch {
      setError("加载更多失败，请重试。");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, nextBeforeId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"));
  }, [notes]);

  const pinnedNotes = useMemo(
    () => notes.filter((note) => note.pinned),
    [notes],
  );

  const visibleNotes = useMemo(() => {
    const base = selectedTag ? notes.filter((note) => note.tags.includes(selectedTag)) : notes;
    if (isNowView && !selectedTag && pinnedNotes.length > 0) {
      return base.filter((note) => !note.pinned);
    }
    return base;
  }, [isNowView, notes, pinnedNotes.length, selectedTag]);

  const featuredNowNotes = useMemo(
    () => (isNowView && !selectedTag ? (pinnedNotes.length > 0 ? pinnedNotes : notes.slice(0, 1)) : []),
    [isNowView, notes, pinnedNotes, selectedTag],
  );

  const openMedia = (urls: string[], index: number, noteTitle: string) => {
    setLightboxImages(urls.map((src, idx) => ({ src, alt: `${noteTitle} 配图 ${idx + 1}` })));
    setLightboxIndex(index);
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-[16px] py-[32px] lg:px-0 lg:py-[56px]">
      <SeoHead
        title={isNowView ? "此刻 · Now" : "碎碎念 · Notes"}
        description={
          isNowView
            ? `${siteTitle} 的当前近况、正在关注的事与近期短动态。`
            : `${siteTitle} 的轻量动态流与当前状态记录（/now）。`
        }
        url={isNowView ? "/now" : "/notes"}
      />

      <header className="mb-[28px] rounded-md border border-border/20 bg-background/30 p-[18px] sm:p-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-[8px]">
          <div className="flex items-center gap-[8px] font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
            <Icon name={isNowView ? "pin" : "note"} className="h-[13px] w-[13px]" />
            <span>{isNowView ? "Now · 当前状态" : "Notes · Now"}</span>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Link
              href={isNowView ? "/notes" : "/now"}
              className="inline-flex min-h-[32px] items-center gap-[5px] rounded-md border border-border/25 bg-background/40 px-[10px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name={isNowView ? "note" : "pin"} className="h-[12px] w-[12px]" />
              <span>{isNowView ? "全部碎碎念" : "查看此刻 /now"}</span>
            </Link>
            {settings.rss_enabled !== "false" && (
              <a
                href="/notes/rss.xml"
                className="inline-flex min-h-[32px] items-center gap-[5px] rounded-md border border-border/25 bg-background/40 px-[10px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                title="订阅碎碎念 RSS"
              >
                <Icon name="rss" className="h-[12px] w-[12px]" />
                <span>RSS 订阅</span>
              </a>
            )}
          </div>
        </div>
        <h1 className="mt-[10px] font-heading text-[28px] font-semibold tracking-[-0.025em] text-foreground sm:text-[36px]">
          {isNowView ? "此刻" : "碎碎念"}
        </h1>
        <p className="mt-[8px] text-[14px] leading-[1.75] text-muted-foreground">
          {isNowView
            ? "集中记录此刻正在做的事、阅读与专注方向。置顶动态自动同步到此页，下方保留近期时间线。"
            : "没写成长文的零散想法、摘录、截图与近况。置顶动态代表此刻正在做的事。"}
        </p>
      </header>

      {tagCounts.length > 0 && (
        <div className="mb-[20px] flex flex-wrap items-center gap-[6px]">
          <button
            type="button"
            onClick={() => setSelectedTag("")}
            aria-pressed={!selectedTag}
            className={`min-h-[34px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              !selectedTag
                ? "border-foreground/50 bg-foreground font-medium text-background"
                : "border-border/25 bg-background/35 text-muted-foreground hover:text-foreground"
            }`}
          >
            全部
          </button>
          {tagCounts.map(([tag, count]) => {
            const active = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(active ? "" : tag)}
                aria-pressed={active}
                className={`min-h-[34px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  active
                    ? "border-foreground/50 bg-foreground font-medium text-background"
                    : "border-border/25 bg-background/35 text-muted-foreground hover:text-foreground"
                }`}
              >
                #{tag} <span className="ml-[2px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="space-y-[12px]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-[112px] animate-pulse rounded-md border border-border/20 bg-card/20" />
          ))}
        </div>
      ) : error && notes.length === 0 ? (
        <LoadErrorNotice message={error} onRetry={() => void loadInitial()} />
      ) : notes.length === 0 || (featuredNowNotes.length === 0 && visibleNotes.length === 0) ? (
        <div className="rounded-md border border-dashed border-border/25 bg-background/20 px-[20px] py-[56px] text-center">
          <p className="text-[15px] font-medium text-foreground">{isNowView ? "暂未更新此刻状态" : "暂无碎碎念"}</p>
          <p className="mt-[6px] text-[13px] text-muted-foreground">
            {selectedTag ? "当前标签下还没有动态。" : "作者还没发过短动态，可以先去看看归档文章。"}
          </p>
        </div>
      ) : (
        <div className="space-y-[20px]">
          {featuredNowNotes.length > 0 && (
            <section aria-label="当前置顶状态" className="space-y-[12px]">
              <h2 className="flex items-center gap-[6px] font-mono text-[12px] font-medium text-muted-foreground">
                <Icon name="pin" className="h-[12px] w-[12px]" />
                <span>{pinnedNotes.length > 0 ? "当前置顶状态" : "最新动态"}</span>
              </h2>
              {featuredNowNotes.map((note) => {
                const dateLabel = formatSiteDate(note.createdAt, dateSettings);
                return (
                  <article
                    key={`now-${note.id}`}
                    className="rounded-md border border-primary/45 bg-card/45 p-[18px] sm:p-[22px]"
                  >
                    <div className="mb-[10px] flex flex-wrap items-center gap-[8px] text-[12px] text-muted-foreground">
                      <span className="inline-flex items-center gap-[4px] rounded-[4px] border border-primary/40 bg-primary/10 px-[6px] py-[1px] font-mono text-[10px] font-medium uppercase text-foreground">
                        <Icon name="pin" className="h-[10px] w-[10px]" />
                        {note.pinned ? "NOW · 置顶" : "NOW · 最新"}
                      </span>
                      <time className="font-mono tabular-nums">{dateLabel}</time>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.85] text-foreground">
                      {note.content}
                    </p>
                    {note.linkUrl && (
                      <a
                        href={note.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-[12px] flex min-h-[44px] items-center justify-between gap-[10px] rounded-md border border-border/25 bg-background/45 px-[12px] py-[8px] text-[13px] transition-colors hover:border-border/50 hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <div className="flex min-w-0 items-center gap-[8px]">
                          <Icon name="link2" className="h-[13px] w-[13px] shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium text-foreground">
                            {note.linkTitle || note.linkUrl}
                          </span>
                        </div>
                        <Icon name="external-link" className="h-[13px] w-[13px] shrink-0 text-muted-foreground" />
                      </a>
                    )}
                  </article>
                );
              })}
            </section>
          )}
          <div className="space-y-[14px]">
            {isNowView && featuredNowNotes.length > 0 && visibleNotes.length > 0 && (
              <h2 className="font-mono text-[12px] font-medium text-muted-foreground">
                近期时间线
              </h2>
            )}
            {visibleNotes.map((note) => {
            const dateLabel = formatSiteDate(note.createdAt, dateSettings);
            return (
              <article
                key={note.id}
                className={`rounded-md border p-[16px] sm:p-[20px] ${
                  note.pinned
                    ? "border-primary/40 bg-card/40"
                    : "border-border/20 bg-card/22"
                }`}
              >
                <div className="mb-[10px] flex flex-wrap items-center gap-[8px] text-[12px] text-muted-foreground">
                  {note.pinned && (
                    <span className="inline-flex items-center gap-[4px] rounded-[4px] border border-primary/40 bg-primary/10 px-[6px] py-[1px] font-mono text-[10px] font-medium uppercase text-foreground">
                      <Icon name="pin" className="h-[10px] w-[10px]" />
                      NOW · 置顶
                    </span>
                  )}
                  <time className="font-mono tabular-nums">{dateLabel}</time>
                  {note.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className={`tag-chip ${tagHueClass(tag)} h-[20px] rounded-[3px] px-[6px] text-[11px] font-normal`}>
                      #{tag}
                    </Badge>
                  ))}
                </div>

                <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.85] text-foreground">
                  {note.content}
                </p>

                {note.mediaUrls.length > 0 && (
                  <div className={`mt-[12px] grid gap-[8px] ${note.mediaUrls.length === 1 ? "grid-cols-1 sm:max-w-[460px]" : "grid-cols-2 sm:grid-cols-3"}`}>
                    {note.mediaUrls.map((url, idx) => (
                      <button
                        key={`${note.id}-${url}`}
                        type="button"
                        onClick={() => openMedia(note.mediaUrls, idx, dateLabel)}
                        className="group overflow-hidden rounded-md border border-border/20 bg-background/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <img
                          src={url}
                          alt={`碎碎念配图 ${idx + 1}`}
                          loading="lazy"
                          className={`w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] ${note.mediaUrls.length === 1 ? "max-h-[340px]" : "aspect-square"}`}
                        />
                      </button>
                    ))}
                  </div>
                )}

                {note.linkUrl && (
                  <a
                    href={note.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-[12px] flex min-h-[44px] items-center justify-between gap-[10px] rounded-md border border-border/25 bg-background/45 px-[12px] py-[8px] text-[13px] transition-colors hover:border-border/50 hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className="flex min-w-0 items-center gap-[8px]">
                      <Icon name="link2" className="h-[13px] w-[13px] shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium text-foreground">
                        {note.linkTitle || note.linkUrl}
                      </span>
                    </div>
                    <Icon name="external-link" className="h-[13px] w-[13px] shrink-0 text-muted-foreground" />
                  </a>
                )}
              </article>
            );
          })}

          {hasMore && (
            <div className="flex justify-center pt-[8px]">
              <Button
                type="button"
                variant="outline"
                loading={loadingMore}
                onClick={() => void loadMore()}
                className="min-h-[44px] px-[20px]"
              >
                加载更多
              </Button>
            </div>
          )}
          </div>
        </div>
      )}

      <ImageLightbox
        images={lightboxImages}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
      />
    </div>
  );
}
