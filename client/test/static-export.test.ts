import { describe, expect, it } from "vitest";
import { buildZipArchive, crc32 } from "../src/lib/zip-store";
import { buildStaticExportZip } from "../src/lib/static-export";

describe("zip-store", () => {
  it("CRC-32 与标准测试向量 123456789 一致", () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("生成带 UTF-8 标志位的标准 STORE ZIP 头与 EOCD 尾记录", () => {
    const archive = buildZipArchive([
      { path: "posts/中文文章.md", content: "你好 Monolith" },
      { path: "README.md", content: "# Hello" },
    ], new Date("2026-12-28T00:00:00Z"));
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

    // Local file header signature PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // UTF-8 filename flag (0x0800)
    expect(view.getUint16(6, true)).toBe(0x0800);
    // End of central directory signature PK\x05\x06 位于末尾 22 字节
    const eocdOffset = archive.byteLength - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);
  });
});

describe("buildStaticExportZip", () => {
  const baseInput = {
    posts: [
      { id: 1, slug: "public-post", title: "公开文章", content: "![a](/cdn/uploads/a.png)", published: true, listed: true, category: "技术", seriesSlug: null },
      { id: 2, slug: "draft-post", title: "草稿", content: "秘密", published: false, listed: true, category: "技术", seriesSlug: null },
      { id: 3, slug: "locked-by-tag", title: "标签锁文章", content: "私密", published: true, listed: true, category: "技术", seriesSlug: null },
      { id: 4, slug: "locked-by-series", title: "系列锁文章", content: "私密", published: true, listed: true, category: "技术", seriesSlug: "vip" },
    ],
    tags: [{ id: 10, name: "private-tag" }],
    postTags: [{ postId: 3, tagId: 10 }],
    pages: [
      { slug: "about", title: "关于", content: "公开页", published: true },
      { slug: "hidden", title: "草稿页", content: "隐藏页", published: false },
    ],
    notes: [
      { id: 1, content: "公开碎碎念", mediaUrls: ["/cdn/uploads/n1.png"], tags: ["now"], published: true },
      { id: 2, content: "草稿碎碎念", mediaUrls: [], tags: [], published: false },
    ],
    locks: [
      { kind: "tag" as const, name: "private-tag" },
      { kind: "series" as const, name: "vip" },
    ],
  };

  it("publicOnly=true 排除草稿与命中任意访问锁的文章和草稿独立页", () => {
    const res = buildStaticExportZip(baseInput, {
      target: "hugo",
      publicOnly: true,
      now: new Date("2026-12-28T00:00:00Z"),
    });
    expect(res.postCount).toBe(1);
    expect(res.pageCount).toBe(1);
    expect(res.noteCount).toBe(1);
    expect(res.mediaCount).toBe(2);
    expect(res.filename).toBe("monolith-hugo-public-2026-12-28.zip");
  });

  it("publicOnly=false 导出全部内容", () => {
    const res = buildStaticExportZip(baseInput, {
      target: "astro",
      publicOnly: false,
      now: new Date("2026-12-28T00:00:00Z"),
    });
    expect(res.postCount).toBe(4);
    expect(res.pageCount).toBe(2);
    expect(res.noteCount).toBe(2);
    expect(res.filename).toBe("monolith-astro-2026-12-28.zip");
  });
});
