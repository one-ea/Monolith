import { describe, expect, it } from "vitest";
import { getPresetHomeLayout } from "../src/lib/home-layout";
import {
  applyOrderedPosts,
  commitLayoutHistory,
  computeBlockRowSpan,
  computeSnapArticleColSpan,
  computeSnapColSpan,
  createLayoutHistory,
  moveArticle,
  moveBlock,
  moveBlockByOffset,
  redoLayoutHistory,
  setArticleColSpan,
  setArticleHeight,
  setBlockColSpan,
  toggleBlockVisibility,
  undoLayoutHistory,
} from "../src/lib/home-grid";
import type { PostMeta } from "../src/lib/api";

function mockPost(slug: string): PostMeta {
  return {
    slug,
    title: slug,
    excerpt: "",
    tags: [],
    category: "",
    createdAt: "2026-12-01",
    updatedAt: "2026-12-01",
    pinned: false,
    coverImage: "",
    cardWidth: 100,
    cardHeight: 220,
    wordCount: 100,
    readTime: 1,
    hasPassword: false,
    views: 0,
  } as unknown as PostMeta;
}

describe("home-grid pure ops", () => {
  it("reorders blocks and guards against hiding the last visible block", () => {
    const base = getPresetHomeLayout("bento");
    const moved = moveBlock(base, "tags", "hero");
    expect(moved.blocks[0].id).toBe("tags");

    const nudged = moveBlockByOffset(moved, "tags", 1);
    expect(nudged.blocks[1].id).toBe("tags");

    let single = getPresetHomeLayout("bento");
    for (const block of single.blocks) {
      if (block.id !== "hero") {
        single = toggleBlockVisibility(single, block.id);
      }
    }
    expect(single.blocks.filter((b) => b.visible)).toHaveLength(1);
    expect(toggleBlockVisibility(single, "hero").blocks.filter((b) => b.visible)).toHaveLength(1);
  });

  it("computes posts rowSpan from consecutive narrow rail blocks", () => {
    const bento = getPresetHomeLayout("bento");
    const visible = bento.blocks.filter((b) => b.visible);
    const postsIdx = visible.findIndex((b) => b.id === "posts");
    expect(computeBlockRowSpan(visible, postsIdx)).toBe(4);
  });

  it("snaps block and article resize deltas to valid stops", () => {
    expect(computeSnapColSpan(6, 200, 1200, 4, 12)).toBe(8);
    expect(computeSnapColSpan(6, -900, 1200, 4, 12)).toBe(4);
    expect(computeSnapArticleColSpan(6, 200, 900)).toBe(8);
    expect(computeSnapArticleColSpan(4, 900, 900)).toBe(12);
  });

  it("orders and overrides individual article cards and supports undo/redo", () => {
    const posts = [mockPost("a"), mockPost("b"), mockPost("c")];
    const start = createLayoutHistory(getPresetHomeLayout("bento"));
    let next = moveArticle(start.present, ["a", "b", "c"], "c", "a");
    next = setArticleColSpan(next, "c", 6);
    next = setArticleHeight(next, "c", 300);

    const h1 = commitLayoutHistory(start, next);
    expect(applyOrderedPosts(posts, h1.present.articleOverrides).map((p) => p.slug)).toEqual(["c", "a", "b"]);
    expect(h1.present.articleOverrides.c).toMatchObject({ colSpan: 6, height: 300 });

    const undone = undoLayoutHistory(h1);
    expect(applyOrderedPosts(posts, undone.present.articleOverrides).map((p) => p.slug)).toEqual(["a", "b", "c"]);

    const redone = redoLayoutHistory(undone);
    expect(applyOrderedPosts(posts, redone.present.articleOverrides).map((p) => p.slug)).toEqual(["c", "a", "b"]);

    const clamped = setBlockColSpan(redone.present, "hero", 2);
    expect(clamped.blocks.find((b) => b.id === "hero")?.colSpan).toBe(4);
  });

  it("keeps minimal overrides when reordering large lists and enforces the 60-override cap", () => {
    const many = Array.from({ length: 62 }, (_, i) => mockPost(`p${i}`));
    const slugs = many.map((p) => p.slug);
    const swapped = moveArticle(getPresetHomeLayout("bento"), slugs, "p61", "p60");
    expect(Object.keys(swapped.articleOverrides)).toHaveLength(2);
    const ordered = applyOrderedPosts(many, swapped.articleOverrides).map((p) => p.slug);
    expect(ordered.slice(58)).toEqual(["p58", "p59", "p61", "p60"]);

    let capped = getPresetHomeLayout("bento");
    for (let i = 0; i < 60; i += 1) {
      capped = setArticleColSpan(capped, `p${i}`, 6);
    }
    expect(Object.keys(capped.articleOverrides)).toHaveLength(60);
    const rejected = setArticleColSpan(capped, "p60", 8);
    expect(Object.keys(rejected.articleOverrides)).toHaveLength(60);
    expect(rejected.articleOverrides.p60).toBeUndefined();
  });

  it("preserves relative order of remaining pinned articles after deletion", () => {
    const remaining = [mockPost("a"), mockPost("b")];
    const overrides = { c: { order: 0 }, a: { order: 1 }, b: { order: 2 } };
    expect(applyOrderedPosts(remaining, overrides).map((p) => p.slug)).toEqual(["a", "b"]);
  });
});
