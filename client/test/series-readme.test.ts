import { describe, expect, it } from "vitest";
import { buildSeriesOverviewSummary, isSeriesReadmeSlug, splitSeriesReadme } from "../src/lib/series-readme";

describe("series-readme helpers", () => {
  it("识别 readme 与 *-readme 系列导读约定", () => {
    expect(isSeriesReadmeSlug("readme")).toBe(true);
    expect(isSeriesReadmeSlug("cloudflare-workers-README")).toBe(true);
    expect(isSeriesReadmeSlug("readme-intro")).toBe(false);
    expect(isSeriesReadmeSlug("01-getting-started")).toBe(false);
  });

  it("分离系列导读与有序章节目录", () => {
    const posts = [
      { slug: "01-setup", title: "环境搭建", seriesOrder: 1 },
      { slug: "guide-readme", title: "系列概览", seriesOrder: 0 },
      { slug: "02-deploy", title: "上线部署", seriesOrder: 2 },
    ];
    const { readmeItem, chapters } = splitSeriesReadme(posts);
    expect(readmeItem?.slug).toBe("guide-readme");
    expect(chapters.map((c) => c.slug)).toEqual(["01-setup", "02-deploy"]);
  });

  it("没有专属 README 时完整保留 chapters 且支持生成概览摘要", () => {
    const posts = [
      { slug: "01-intro", title: "第一章", seriesOrder: 1 },
      { slug: "02-next", title: "第二章", seriesOrder: 2 },
    ];
    const { readmeItem, chapters } = splitSeriesReadme(posts);
    expect(readmeItem).toBeNull();
    expect(chapters).toHaveLength(2);
    expect(
      buildSeriesOverviewSummary({ seriesTitle: "边缘架构", chapterCount: 2, leadExcerpt: null }),
    ).toContain("共收录 2 篇章节");
    expect(
      buildSeriesOverviewSummary({ seriesTitle: "边缘架构", chapterCount: 2, leadExcerpt: "自定义导读摘要" }),
    ).toBe("自定义导读摘要");
  });
});
