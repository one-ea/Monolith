import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { SeoHead } from "@/components/seo-head";
import { Icon } from "@/components/ui/icon";
import { LoadErrorNotice } from "@/components/status-notice";
import { fetchFriendFeed, type FriendFeedItem } from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

export function CirclePage() {
  const { settings, dateSettings } = useSiteSettings();
  const [items, setItems] = useState<FriendFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedFriendId, setSelectedFriendId] = useState<number | null>(null);

  const siteTitle = settings.site_title?.trim() || "Monolith";

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchFriendFeed();
      setItems(data.items);
    } catch {
      setError("友链动态加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const sources = useMemo(() => {
    const map = new Map<number, { id: number; name: string; count: number }>();
    for (const item of items) {
      const existing = map.get(item.friendId);
      if (existing) existing.count += 1;
      else map.set(item.friendId, { id: item.friendId, name: item.friendName, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
  }, [items]);

  const visibleItems = useMemo(
    () => (selectedFriendId === null ? items : items.filter((item) => item.friendId === selectedFriendId)),
    [items, selectedFriendId],
  );

  return (
    <div className="mx-auto w-full max-w-[900px] px-[16px] py-[32px] lg:px-0 lg:py-[56px]">
      <SeoHead
        title="朋友圈 · Circle"
        description={`${siteTitle} 的友链 RSS 聚合动态：看看朋友们最近写了什么。`}
        url="/circle"
      />

      <header className="mb-[28px] flex flex-col gap-[14px] rounded-md border border-border/20 bg-background/30 p-[18px] sm:flex-row sm:items-end sm:justify-between sm:p-[22px]">
        <div>
          <div className="flex items-center gap-[8px] font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
            <Icon name="rss" className="h-[13px] w-[13px]" />
            <span>Circle · Friend Feeds</span>
          </div>
          <h1 className="mt-[10px] font-heading text-[28px] font-semibold tracking-[-0.025em] text-foreground sm:text-[36px]">
            朋友圈
          </h1>
          <p className="mt-[8px] max-w-[600px] text-[14px] leading-[1.75] text-muted-foreground">
            汇总已批准且开启 RSS 的友链站点最新更新（纯文本摘要，每站保留近期最多 3 篇）。
          </p>
        </div>
        <Link
          href="/friends"
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-[6px] rounded-md border border-border/30 bg-background/40 px-[12px] text-[12px] text-foreground transition-colors hover:bg-accent/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Icon name="link2" className="h-[13px] w-[13px]" />
          <span>全部友链</span>
        </Link>
      </header>

      {sources.length > 1 && (
        <div className="mb-[20px] flex flex-wrap items-center gap-[6px]">
          <button
            type="button"
            onClick={() => setSelectedFriendId(null)}
            aria-pressed={selectedFriendId === null}
            className={`min-h-[34px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              selectedFriendId === null
                ? "border-foreground/50 bg-foreground font-medium text-background"
                : "border-border/25 bg-background/35 text-muted-foreground hover:text-foreground"
            }`}
          >
            全部站点
          </button>
          {sources.map((src) => {
            const active = selectedFriendId === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => setSelectedFriendId(active ? null : src.id)}
                aria-pressed={active}
                className={`min-h-[34px] rounded-md border px-[10px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  active
                    ? "border-foreground/50 bg-foreground font-medium text-background"
                    : "border-border/25 bg-background/35 text-muted-foreground hover:text-foreground"
                }`}
              >
                {src.name} <span className="ml-[2px] opacity-75">{src.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="space-y-[12px]">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[96px] animate-pulse rounded-md border border-border/20 bg-card/20" />
          ))}
        </div>
      ) : error ? (
        <LoadErrorNotice message={error} onRetry={() => void loadFeed()} />
      ) : visibleItems.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/25 bg-background/20 px-[20px] py-[56px] text-center">
          <p className="text-[15px] font-medium text-foreground">暂无朋友圈更新</p>
          <p className="mt-[6px] text-[13px] text-muted-foreground">
            在后台「友链管理」为已通过的站点填写 HTTPS RSS 地址并启用聚合后，系统将每 6 小时自动更新。
          </p>
        </div>
      ) : (
        <div className="space-y-[12px]">
          {visibleItems.map((item) => (
            <a
              key={item.id}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer ugc nofollow"
              className="group block rounded-md border border-border/20 bg-card/20 p-[16px] transition-all duration-200 hover:-translate-y-[2px] hover:border-border/45 hover:bg-card/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex flex-wrap items-center justify-between gap-[8px] text-[12px] text-muted-foreground">
                <div className="flex min-w-0 items-center gap-[8px]">
                  <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-sm border border-border/25 bg-background/60 text-[11px] font-semibold text-foreground">
                    {item.friendName.trim().slice(0, 1).toUpperCase() || "F"}
                  </span>
                  <span className="truncate font-medium text-foreground">{item.friendName}</span>
                </div>
                <time className="shrink-0 font-mono text-[11px] tabular-nums">
                  {formatSiteDate(item.publishedAt, dateSettings)}
                </time>
              </div>
              <h2 className="mt-[8px] text-[16px] font-semibold leading-[1.45] text-foreground transition-colors group-hover:text-primary">
                {item.title}
              </h2>
              {item.summary && (
                <p className="mt-[6px] line-clamp-2 text-[13px] leading-[1.7] text-muted-foreground">
                  {item.summary}
                </p>
              )}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
