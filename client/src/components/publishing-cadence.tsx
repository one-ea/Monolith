import { useState } from "react";
import { Link } from "wouter";
import { Icon } from "@/components/ui/icon";
import type { PostMeta } from "@/lib/api";
import type { SiteDateSettings } from "@/lib/site-settings";
import { buildPublishingCadence, type CadenceBucket } from "@/lib/publishing-cadence";
import { cn } from "@/lib/utils";

interface PublishingCadenceProps {
  posts: readonly PostMeta[];
  dateSettings: SiteDateSettings;
  variant?: "compact" | "full";
  selectedMonth?: string;
  onSelectMonth?: (monthKey: string) => void;
  className?: string;
}

export function PublishingCadence({
  posts,
  dateSettings,
  variant = "compact",
  selectedMonth = "",
  onSelectMonth,
  className = "",
}: PublishingCadenceProps) {
  const summary = buildPublishingCadence(posts, {
    months: 12,
    dateSettings,
  });
  const [hoveredKey, setHoveredKey] = useState<string>("");

  const activeKey = hoveredKey || selectedMonth;
  const inspectedBucket: CadenceBucket | null = activeKey
    ? summary.buckets.find((bucket) => bucket.key === activeKey) ?? null
    : null;

  const statusText = inspectedBucket
    ? `${inspectedBucket.label} · ${inspectedBucket.count} 篇`
    : summary.peakBucket
      ? `峰值 ${summary.peakBucket.label} (${summary.peakBucket.count} 篇)`
      : "近 12 个月暂无更新";

  return (
    <section
      aria-label="发布节奏带"
      className={cn(
        "cadence-strip rounded-md border border-border/70 bg-card/60 px-[16px] py-[14px]",
        variant === "compact" ? "mt-[14px]" : "mb-[24px]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
            Cadence
          </span>
          <span className="text-[12px] text-foreground/85">
            近 12 月 {summary.windowTotal} 篇 · {summary.activeMonths}/12 活跃月
            {summary.activeStreakMonths >= 2 && ` · 连续 ${summary.activeStreakMonths} 月`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-[10px] text-[12px]">
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {statusText}
          </span>
          {onSelectMonth && selectedMonth && (
            <button
              type="button"
              onClick={() => onSelectMonth("")}
              className="inline-flex min-h-[44px] items-center gap-[4px] rounded border border-border/65 px-[10px] text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="rotate-ccw" className="h-[11px] w-[11px]" />
              重置月份
            </button>
          )}
          {variant === "compact" && (
            <Link
              href="/archive"
              className="inline-flex min-h-[44px] items-center gap-[4px] px-[4px] text-[11px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              全部归档
              <Icon name="arrow-right" className="h-[11px] w-[11px]" />
            </Link>
          )}
        </div>
      </div>

      <div
        className="mt-[12px] grid grid-cols-4 gap-[8px] sm:grid-cols-6 md:grid-cols-12"
        role="group"
        aria-label="近 12 个月发布分布"
      >
        {summary.buckets.map((bucket) => {
          const isSelected = Boolean(selectedMonth && selectedMonth === bucket.key);
          const interactive = Boolean(onSelectMonth);
          return (
            <button
              key={bucket.key}
              type="button"
              onMouseEnter={() => setHoveredKey(bucket.key)}
              onMouseLeave={() => setHoveredKey((prev) => (prev === bucket.key ? "" : prev))}
              onFocus={() => setHoveredKey(bucket.key)}
              onBlur={() => setHoveredKey((prev) => (prev === bucket.key ? "" : prev))}
              onClick={() => {
                if (onSelectMonth) {
                  onSelectMonth(isSelected ? "" : bucket.key);
                }
              }}
              aria-pressed={interactive ? isSelected : undefined}
              aria-label={`${bucket.label}，发布 ${bucket.count} 篇${interactive ? "，点击筛选该月归档" : ""}`}
              title={`${bucket.label}：${bucket.count} 篇`}
              className={`cadence-cell group flex min-h-[44px] flex-col justify-end rounded-[4px] border px-[6px] py-[6px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                interactive ? "cursor-pointer" : "cursor-default"
              } ${
                isSelected
                  ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                  : "border-border/55 bg-background/45 hover:border-border/80"
              }`}
              data-level={bucket.level}
            >
              <span className="flex h-[18px] w-full items-end">
                <span
                  className="cadence-fill block w-full rounded-[2px] transition-all duration-200"
                  data-level={bucket.level}
                />
              </span>
              <span className="mt-[4px] flex w-full items-center justify-between font-mono text-[10px] leading-none tabular-nums text-muted-foreground">
                <span>{bucket.shortLabel}</span>
                {bucket.count > 0 && <span className="text-foreground/80">{bucket.count}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
