import type { PostMeta } from "./api";
import {
  clampInt,
  cloneHomeLayout,
  HOME_BLOCK_META,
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
  const withIndex = posts.map((post, idx) => ({
    post,
    idx,
    order: overrides[post.slug]?.order,
  }));
  withIndex.sort((a, b) => {
    const aHas = typeof a.order === "number";
    const bHas = typeof b.order === "number";
    if (aHas && bHas && a.order !== b.order) return (a.order as number) - (b.order as number);
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    return a.idx - b.idx;
  });
  return withIndex.map((item) => item.post);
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
  for (let i = 0; i < slugs.length; i += 1) {
    const slug = slugs[i];
    next.articleOverrides[slug] = {
      ...(next.articleOverrides[slug] || {}),
      order: i,
    };
  }
  return next;
}

export function setArticleColSpan(
  layout: HomeLayoutConfig,
  slug: string,
  colSpan: 4 | 6 | 8 | 12,
): HomeLayoutConfig {
  const next = cloneHomeLayout(layout);
  next.articleOverrides[slug] = {
    ...(next.articleOverrides[slug] || {}),
    colSpan,
  };
  return next;
}

export function setArticleHeight(
  layout: HomeLayoutConfig,
  slug: string,
  height: number,
): HomeLayoutConfig {
  const next = cloneHomeLayout(layout);
  next.articleOverrides[slug] = {
    ...(next.articleOverrides[slug] || {}),
    height: clampInt(height, 156, 420, 220),
  };
  return next;
}

export function clearArticleOverrides(layout: HomeLayoutConfig): HomeLayoutConfig {
  if (Object.keys(layout.articleOverrides).length === 0) return layout;
  const next = cloneHomeLayout(layout);
  next.articleOverrides = {};
  return next;
}
