import { describe, expect, it } from "vitest";
import { buildPublishingCadence } from "../src/lib/publishing-cadence";

describe("buildPublishingCadence", () => {
  it("按站点时区汇总近 12 个月发布频次并计算活跃月数与连续月数", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const posts = [
      { createdAt: "2026-12-01 08:00:00" },
      { createdAt: "2026-12-05 08:00:00" },
      { createdAt: "2026-11-18 10:00:00" },
      { createdAt: "2026-10-02 01:00:00" },
      { createdAt: "2026-10-12 01:00:00" },
      { createdAt: "2026-10-20 01:00:00" },
      // 超出 12 月窗口的早期文章：计入 totalPosts，不计入 windowTotal
      { createdAt: "2025-05-01 00:00:00" },
    ];

    const summary = buildPublishingCadence(posts, { now });
    expect(summary.buckets).toHaveLength(12);
    expect(summary.buckets[0].key).toBe("2026-01");
    expect(summary.buckets[11].key).toBe("2026-12");
    expect(summary.windowTotal).toBe(6);
    expect(summary.totalPosts).toBe(7);
    expect(summary.activeMonths).toBe(3);
    expect(summary.activeStreakMonths).toBe(3);
    expect(summary.peakBucket?.key).toBe("2026-10");
    expect(summary.peakBucket?.count).toBe(3);
    expect(summary.peakBucket?.level).toBe(3);
    expect(summary.buckets[11].level).toBe(2);
    expect(summary.buckets[0].level).toBe(0);
  });

  it("本月尚未发布但上月有连续更新时，保留连续月数宽容计算", () => {
    const now = new Date("2026-12-03T12:00:00Z");
    const posts = [
      { createdAt: "2026-11-20 08:00:00" },
      { createdAt: "2026-10-20 08:00:00" },
    ];

    const summary = buildPublishingCadence(posts, { now });
    expect(summary.activeStreakMonths).toBe(2);
    expect(summary.peakBucket?.level).toBe(2);
  });

  it("SQLite UTC 跨天边界按站点时区正确归月", () => {
    const now = new Date("2026-04-15T12:00:00Z");
    // 2026-03-31 18:00 UTC 在 Asia/Shanghai 是 2026-04-01 02:00
    const posts = [{ createdAt: "2026-03-31 18:00:00" }];
    const summary = buildPublishingCadence(posts, {
      months: 3,
      dateSettings: { timezone: "Asia/Shanghai", datePrecision: "date" },
      now,
    });
    expect(summary.buckets.map((b) => [b.key, b.count])).toEqual([
      ["2026-02", 0],
      ["2026-03", 0],
      ["2026-04", 1],
    ]);
  });
});
