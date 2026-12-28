import type { PostMeta } from "./api";
import {
  clampInt,
  cloneHomeLayout,
  getHomeLayoutByteLength,
  HOME_BLOCK_META,
  HOME_LAYOUT_MAX_ARTICLE_OVERRIDES,
  HOME_LAYOUT_MAX_BYTES,
  isSafeHomeLayoutSlug,
  type HomeBlockConfig,
  type HomeBlockId,
  type HomeLayoutConfig,
  type HomeSurfaceStyle,
} from "./home-layout";

export const MAX_LAYOUT_HISTORY = 30;

export interface HomeLayoutHistoryState {
  past: HomeLayoutConfig[];
  present: HomeLayoutConfig;
  future: HomeLayoutConfig[];
}

export function createLayoutHistory(initial: HomeLayoutConfig): HomeLayoutHistoryState {
  return {
    past: [],
    present: cloneHomeLayout(initial),
    future: [],
  };
}

export function commitLayoutHistory(
  state: HomeLayoutHistoryState,
  next: HomeLayoutConfig,
): HomeLayoutHistoryState {
  const past = [...state.past, cloneHomeLayout(state.present)].slice(-MAX_LAYOUT_HISTORY);
  return {
    past,
    present: cloneHomeLayout(next),
    future: [],
  };
}

export function undoLayoutHistory(state: HomeLayoutHistoryState): HomeLayoutHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: cloneHomeLayout(previous),
    future: [cloneHomeLayout(state.present), ...state.future].slice(0, MAX_LAYOUT_HISTORY),
  };
}

export function redoLayoutHistory(state: HomeLayoutHistoryState): HomeLayoutHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, cloneHomeLayout(state.present)].slice(-MAX_LAYOUT_HISTORY),
    present: cloneHomeLayout(next),
    future: state.future.slice(1),
  };
}

export function moveBlock(
  layout: HomeLayoutConfig,
  fromId: HomeBlockId,
  toId: HomeBlockId,
): HomeLayoutConfig {
  if (fromId === toId) return layout;
  const next = cloneHomeLayout(layout);
  const fromIdx = next.blocks.findIndex((block) => block.id === fromId);
  const toIdx = next.blocks.findIndex((block) => block.id === toId);
  if (fromIdx < 0 || toIdx < 0) return layout;
  const [moved] = next.blocks.splice(fromIdx, 1);
  next.blocks.splice(toIdx, 0, moved);
  return next;
}

export function moveBlockByOffset(
  layout: HomeLayoutConfig,
  id: HomeBlockId,
  delta: -1 | 1,
): HomeLayoutConfig {
  const next = cloneHomeLayout(layout);
  const idx = next.blocks.findIndex((block) => block.id === id);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= next.blocks.length) return layout;
  const [moved] = next.blocks.splice(idx, 1);
  next.blocks.splice(target, 0, moved);
  return next;
}

export function toggleBlockVisibility(
  layout: HomeLayoutConfig,
  id: HomeBlockId,
): HomeLayoutConfig {
  const next = cloneHomeLayout(layout);
  const visibleCount = next.blocks.filter((block) => block.visible).length;
  const target = next.blocks.find((block) => block.id === id);
  if (!target) return layout;
  if (target.visible && visibleCount <= 1) return layout;
  target.visible = !target.visible;
  return next;
}

export function setBlockColSpan(
  layout: HomeLayoutConfig,
  id: HomeBlockId,
  colSpan: number,
): HomeLayoutConfig {
  const next = cloneHomeLayout(layout);
  const target = next.blocks.find((block) => block.id === id);
  if (!target) return layout;
  const meta = HOME_BLOCK_META[id];
  const clamped = clampInt(colSpan, meta.minColSpan, meta.maxColSpan, target.colSpan);
  if (clamped === target.colSpan) return layout;
  target.colSpan = clamped;
  return next;
}

export function setSurfaceStyle(
  layout: HomeLayoutConfig,
  surfaceStyle: HomeSurfaceStyle,
): HomeLayoutConfig {
  if (layout.surfaceStyle === surfaceStyle) return layout;
  const next = cloneHomeLayout(layout);
  next.surfaceStyle = surfaceStyle;
  return next;
}

/**
 * Compute adaptive vertical span for `posts` when narrow rail modules immediately follow it,
 * so the right-hand stack packs snugly alongside the article feed with no wasted gap.
 */
export function computeBlockRowSpan(
  visibleBlocks: readonly HomeBlockConfig[],
  index: number,
): number {
  const block = visibleBlocks[index];
  if (!block || block.id !== "posts" || block.colSpan >= 10) return 1;
  const remaining = 12 - block.colSpan;
  let consecutiveRail = 0;
  for (let i = index + 1; i < visibleBlocks.length; i += 1) {
    if (visibleBlocks[i].colSpan <= remaining) {
      consecutiveRail += 1;
    } else {
      break;
    }
  }
  return Math.max(1, Math.min(6, consecutiveRail));
}

export function computeSnapColSpan(
  startColSpan: number,
  deltaPx: number,
  gridWidthPx: number,
  minCol: number,
  maxCol: number,
): number {
  if (!Number.isFinite(gridWidthPx) || gridWidthPx <= 0) return startColSpan;
  const colWidth = gridWidthPx / 12;
  const deltaCols = Math.round(deltaPx / colWidth);
  return clampInt(startColSpan + deltaCols, minCol, maxCol, startColSpan);
}

export function computeSnapArticleColSpan(
  startColSpan: number,
  deltaPx: number,
  containerWidthPx: number,
): 4 | 6 | 8 | 12 {
  const safeWidth = Math.max(240, containerWidthPx);
  const raw = startColSpan + (deltaPx / safeWidth) * 12;
  const stops: readonly (4 | 6 | 8 | 12)[] = [4, 6, 8, 12];
  let best: 4 | 6 | 8 | 12 = 6;
  let bestDist = Infinity;
  for (const stop of stops) {
    const dist = Math.abs(raw - stop);
    if (dist < bestDist) {
      bestDist = dist;
      best = stop;
    }
  }
  return best;
}

export function articleWidthToColSpan(widthPercent: number): 4 | 6 | 8 | 12 {
  if (widthPercent >= 84) return 12;
  if (widthPercent >= 70) return 8;
  if (widthPercent >= 54) return 6;
  return 4;
}

export function colSpanToArticleWidth(colSpan: number): number {
  if (colSpan >= 10) return 100;
  if (colSpan >= 8) return 74;
  if (colSpan >= 5) return 62;
  return 46;
}

export function applyOrderedPosts(
  posts: readonly PostMeta[],
  overrides: HomeLayoutConfig["articleOverrides"],
): PostMeta[] {
  const result: (PostMeta | undefined)[] = new Array(posts.length);
  const pinnedEntries: { post: PostMeta; order: number; idx: number }[] = [];
  const unpinned: PostMeta[] = [];

  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    const order = overrides[post.slug]?.order;
    if (typeof order === "number" && Number.isFinite(order)) {
      pinnedEntries.push({ post, order: Math.max(0, Math.round(order)), idx: i });
    } else {
      unpinned.push(post);
    }
  }

  pinnedEntries.sort((a, b) => (a.order !== b.order ? a.order - b.order : a.idx - b.idx));
  // 预留尾部槽位并保持升序分配，避免文章删减后目标槽位回绕到开头破坏相对顺序
  const slots = pinnedEntries.map((entry) => Math.min(posts.length - 1, entry.order));
  for (let i = slots.length - 2; i >= 0; i -= 1) {
    if (slots[i] >= slots[i + 1]) {
      slots[i] = Math.max(0, slots[i + 1] - 1);
    }
  }
  for (let i = 1; i < slots.length; i += 1) {
    if (slots[i] <= slots[i - 1]) {
      slots[i] = Math.min(posts.length - 1, slots[i - 1] + 1);
    }
  }
  for (let i = 0; i < pinnedEntries.length; i += 1) {
    result[slots[i]] = pinnedEntries[i].post;
  }

  let cursor = 0;
  for (const post of unpinned) {
    while (cursor < posts.length && result[cursor] !== undefined) cursor += 1;
    if (cursor < posts.length) {
      result[cursor] = post;
      cursor += 1;
    }
  }

  return result.filter((item): item is PostMeta => item !== undefined);
}

function canKeepOverride(layout: HomeLayoutConfig, slug: string): boolean {
  if (!isSafeHomeLayoutSlug(slug)) return false;
  if (Object.prototype.hasOwnProperty.call(layout.articleOverrides, slug)) return true;
  return Object.keys(layout.articleOverrides).length < HOME_LAYOUT_MAX_ARTICLE_OVERRIDES;
}

export function moveArticle(
  layout: HomeLayoutConfig,
  orderedSlugs: readonly string[],
  fromSlug: string,
  toSlug: string,
): HomeLayoutConfig {
  if (fromSlug === toSlug) return layout;
  const slugs = [...orderedSlugs];
  const fromIdx = slugs.indexOf(fromSlug);
  const toIdx = slugs.indexOf(toSlug);
  if (fromIdx < 0 || toIdx < 0) return layout;
  const [moved] = slugs.splice(fromIdx, 1);
  slugs.splice(toIdx, 0, moved);

  const next = cloneHomeLayout(layout);
  // 只为本次换位受影响的最小区间写入 order，避免为全部文章生成覆盖并严守 60 条 / 16 KB 上限
  const affectedSlugs = new Set<string>(Object.keys(next.articleOverrides));
  const lo = Math.min(fromIdx, toIdx);
  const hi = Math.max(fromIdx, toIdx);
  for (let i = lo; i <= hi; i += 1) {
    affectedSlugs.add(slugs[i]);
  }
  if (affectedSlugs.size > HOME_LAYOUT_MAX_ARTICLE_OVERRIDES) return layout;
  for (const slug of affectedSlugs) {
    if (!isSafeHomeLayoutSlug(slug)) return layout;
  }

  for (let i = lo; i <= hi; i += 1) {
    const slug = slugs[i];
    next.articleOverrides[slug] = {
      ...(next.articleOverrides[slug] || {}),
      order: i,
    };
  }
  // 维持已存在覆盖项的相对顺序索引，确保回读一致
  for (const slug of Object.keys(next.articleOverrides)) {
    const idx = slugs.indexOf(slug);
    if (idx >= 0 && next.articleOverrides[slug].order !== undefined) {
      next.articleOverrides[slug].order = idx;
    }
  }
  if (getHomeLayoutByteLength(next) > HOME_LAYOUT_MAX_BYTES) return layout;
  return next;
}

export function setArticleColSpan(
  layout: HomeLayoutConfig,
  slug: string,
  colSpan: 4 | 6 | 8 | 12,
): HomeLayoutConfig {
  if (!canKeepOverride(layout, slug)) return layout;
  const next = cloneHomeLayout(layout);
  next.articleOverrides[slug] = {
    ...(next.articleOverrides[slug] || {}),
    colSpan,
  };
  if (getHomeLayoutByteLength(next) > HOME_LAYOUT_MAX_BYTES) return layout;
  return next;
}

export function setArticleHeight(
  layout: HomeLayoutConfig,
  slug: string,
  height: number,
): HomeLayoutConfig {
  if (!canKeepOverride(layout, slug)) return layout;
  const next = cloneHomeLayout(layout);
  next.articleOverrides[slug] = {
    ...(next.articleOverrides[slug] || {}),
    height: clampInt(height, 156, 420, 220),
  };
  if (getHomeLayoutByteLength(next) > HOME_LAYOUT_MAX_BYTES) return layout;
  return next;
}

export function clearArticleOverrides(layout: HomeLayoutConfig): HomeLayoutConfig {
  if (Object.keys(layout.articleOverrides).length === 0) return layout;
  const next = cloneHomeLayout(layout);
  next.articleOverrides = {};
  return next;
}
