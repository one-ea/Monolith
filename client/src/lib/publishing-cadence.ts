import type { SiteDateSettings } from "./site-settings";
import { getSiteDateYearMonth } from "./date-format";

export type CadenceLevel = 0 | 1 | 2 | 3;

export interface CadenceBucket {
  /** YYYY-MM */
  key: string;
  /** 2026 年 11 月 */
  label: string;
  /** 11 月 / 11 */
  shortLabel: string;
  count: number;
  level: CadenceLevel;
}

export interface PublishingCadenceSummary {
  buckets: CadenceBucket[];
  windowTotal: number;
  totalPosts: number;
  activeMonths: number;
  activeStreakMonths: number;
  peakBucket: CadenceBucket | null;
}

function buildTrailingMonthKeys(anchorYearMonth: string, count: number): { year: number; month: number; key: string }[] {
  const [yStr, mStr] = anchorYearMonth.split("-");
  const anchorYear = Number(yStr);
  const anchorMonth = Number(mStr);
  if (!Number.isInteger(anchorYear) || !Number.isInteger(anchorMonth) || anchorMonth < 1 || anchorMonth > 12) {
    return [];
  }

  const totalMonths = anchorYear * 12 + (anchorMonth - 1);
  const result: { year: number; month: number; key: string }[] = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const idx = totalMonths - offset;
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    result.push({ year, month, key });
  }
  return result;
}

function computeCadenceLevel(count: number, maxCount: number): CadenceLevel {
  if (count <= 0 || maxCount <= 0) return 0;
  if (maxCount === 1) return 2;
  const ratio = count / maxCount;
  if (ratio <= 0.34) return 1;
  if (ratio <= 0.72) return 2;
  return 3;
}

/**
 * 统计近 N 个月的写作发布节奏（按站点时区归档到 YYYY-MM）。
 */
export function buildPublishingCadence(
  posts: readonly { createdAt: string }[],
  options?: {
    months?: number;
    dateSettings?: SiteDateSettings;
    now?: Date;
  },
): PublishingCadenceSummary {
  const months = Math.max(1, Math.min(24, options?.months ?? 12));
  const dateSettings: SiteDateSettings = options?.dateSettings ?? {
    timezone: "Asia/Shanghai",
    datePrecision: "date",
  };
  const anchor = getSiteDateYearMonth(options?.now ?? new Date(), dateSettings) || "2026-01";
  const slots = buildTrailingMonthKeys(anchor, months);

  const countsByMonth = new Map<string, number>();
  for (const post of posts) {
    const ym = getSiteDateYearMonth(post.createdAt, dateSettings);
    if (!ym) continue;
    countsByMonth.set(ym, (countsByMonth.get(ym) ?? 0) + 1);
  }

  let maxCount = 0;
  for (const slot of slots) {
    const c = countsByMonth.get(slot.key) ?? 0;
    if (c > maxCount) maxCount = c;
  }

  let windowTotal = 0;
  let activeMonths = 0;
  let peakBucket: CadenceBucket | null = null;

  const buckets: CadenceBucket[] = slots.map((slot) => {
    const count = countsByMonth.get(slot.key) ?? 0;
    windowTotal += count;
    if (count > 0) activeMonths += 1;
    const bucket: CadenceBucket = {
      key: slot.key,
      label: `${slot.year} 年 ${slot.month} 月`,
      shortLabel: String(slot.month).padStart(2, "0"),
      count,
      level: computeCadenceLevel(count, maxCount),
    };
    if (count > 0 && (!peakBucket || count >= peakBucket.count)) {
      peakBucket = bucket;
    }
    return bucket;
  });

  // 连续活跃月数：从当前月（若本月尚未发稿，则宽容从上月起）向前连续计数
  let activeStreakMonths = 0;
  if (buckets.length > 0) {
    let cursor = buckets.length - 1;
    if (buckets[cursor].count === 0 && cursor > 0 && buckets[cursor - 1].count > 0) {
      cursor -= 1;
    }
    while (cursor >= 0 && buckets[cursor].count > 0) {
      activeStreakMonths += 1;
      cursor -= 1;
    }
  }

  return {
    buckets,
    windowTotal,
    totalPosts: posts.length,
    activeMonths,
    activeStreakMonths,
    peakBucket,
  };
}
