import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "wouter";
import { Hero, HeroThreads, type HeroAction, type HeroTopic } from "@/components/hero";
import { ArticleCard } from "@/components/article-card";
import { HomeDiyToolbar, type HomeLayoutEditScope } from "@/components/home-diy-toolbar";
import { Separator } from "@/components/ui/separator";
import { checkAuth, fetchPosts, fetchCategories, getToken, type PostMeta, type CategoryInfo } from "@/lib/api";
import { AnimateIn } from "@/hooks/use-animate";
import { SeoHead } from "@/components/seo-head";
import { Icon } from "@/components/ui/icon";
import { clampCardHeight, clampCardWidth, getArticleCardGridClass } from "@/lib/card-layout";
import { useSiteSettings } from "@/lib/site-settings";
import { getPublicSocialLinks } from "@/lib/social-links";
import { PublishingCadence } from "@/components/publishing-cadence";
import {
  clearVisitorHomeLayout,
  getPresetHomeLayout,
  HOME_BLOCK_META,
  HOME_LAYOUT_EDIT_EVENT,
  HOME_LAYOUT_PRESETS,
  HOME_LAYOUT_STATE_EVENT,
  readVisitorHomeLayout,
  resolveEffectiveHomeLayout,
  resolveSiteHomeLayout,
  serializeHomeLayout,
  validateHomeLayoutJson,
  writeVisitorHomeLayout,
  type HomeBlockId,
  type HomeLayoutConfig,
  type HomeLayoutPresetId,
  type HomeSurfaceStyle,
} from "@/lib/home-layout";
import {
  applyOrderedPosts,
  articleWidthToColSpan,
  colSpanToArticleWidth,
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
  setSurfaceStyle,
  toggleBlockVisibility,
  undoLayoutHistory,
  type HomeLayoutHistoryState,
} from "@/lib/home-grid";
import { cn } from "@/lib/utils";

const DEFAULT_HERO_ACTIONS: HeroAction[] = [
  { label: "最新文章", href: "#latest-posts" },
  { label: "主题索引", href: "#content-index" },
  { label: "工程笔记", href: "/archive" },
];

const DEFAULT_HERO_TOPICS: HeroTopic[] = [
  { title: "系统设计", desc: "从边界、接口和运维成本切入" },
  { title: "阅读体验", desc: "让长文、代码与目录保持同一节奏" },
  { title: "边缘部署", desc: "Workers / D1 / R2 的真实工程路径" },
];

type TrafficData = {
  totalViews: number;
  totalPosts: number;
  chart: { date: string; count: number }[];
};

function surfaceCardClass(surfaceStyle: HomeSurfaceStyle, defaultClass = "rounded-md border border-border/70 bg-card/60 p-[18px]"): string {
  if (surfaceStyle === "soft") {
    return "rounded-md border border-border/28 bg-card/40 p-[18px] transition-colors hover:border-border/55 hover:bg-card/58";
  }
  if (surfaceStyle === "bordered") {
    return "rounded-md border border-border/90 bg-card/82 p-[18px]";
  }
  return defaultClass;
}

function parseHeroActions(value?: string): HeroAction[] {
  if (!value?.trim()) return DEFAULT_HERO_ACTIONS;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_HERO_ACTIONS;
    const actions = parsed
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item) => ({
        label: typeof item.label === "string" ? item.label : "",
        href: typeof item.href === "string" ? item.href : "",
      }))
      .filter((item) => item.label.trim() && item.href.trim());
    return actions.length > 0 ? actions : DEFAULT_HERO_ACTIONS;
  } catch {
    return DEFAULT_HERO_ACTIONS;
  }
}

function parseHeroTopics(value?: string): HeroTopic[] {
  if (!value?.trim()) return DEFAULT_HERO_TOPICS;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_HERO_TOPICS;
    const topics = parsed
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item) => ({
        title: typeof item.title === "string" ? item.title : "",
        desc: typeof item.desc === "string" ? item.desc : "",
      }))
      .filter((item) => item.title.trim() && item.desc.trim());
    return topics.length > 0 ? topics : DEFAULT_HERO_TOPICS;
  } catch {
    return DEFAULT_HERO_TOPICS;
  }
}

/* ── 紧凑标签云 ── */
const TAG_VISIBLE = 15;
const CATEGORY_VISIBLE = 5;

function TagCloud({
  tags,
  maxCount,
  surfaceStyle = "classic",
}: {
  tags: [string, number][];
  maxCount: number;
  surfaceStyle?: HomeSurfaceStyle;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasMore = tags.length > TAG_VISIBLE;
  const visible = expanded ? tags : tags.slice(0, TAG_VISIBLE);
  return (
    <div className={`surface-card ${surfaceCardClass(surfaceStyle)}`}>
      <h3 className="mb-[12px] flex items-center gap-[6px] text-[13px] font-medium tracking-normal text-muted-foreground">
        <Icon name="hash" className="h-[12px] w-[12px]" />
        标签
        <span className="ml-auto text-[10px] font-mono text-muted-foreground normal-case tracking-normal">{tags.length}</span>
      </h3>
      <div className="flex flex-wrap gap-x-[6px] gap-y-[4px] leading-[1.9]">
        {visible.map(([tag, count]) => {
          const ratio = maxCount > 1 ? (count - 1) / (maxCount - 1) : 0;
          const weight = 42 + ratio * 44;
          const size = 11 + ratio * 3;
          return (
            <Link
              key={tag}
              href={`/archive?tag=${encodeURIComponent(tag)}`}
              className="inline-flex items-center whitespace-nowrap rounded-sm px-[6px] leading-[36px] transition-colors duration-200 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              style={{ fontSize: `${size}px`, color: `color-mix(in oklch, var(--foreground) ${weight}%, var(--muted-foreground))` }}
              title={`${tag}（${count} 篇）`}
            >
              {tag}
            </Link>
          );
        })}
      </div>
      {hasMore && !expanded && (
        <button
          onClick={() => setExpanded(true)}
          className="mt-[8px] inline-flex min-h-[32px] items-center gap-[4px] rounded-md text-[11px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          展开全部 <Icon name="chevron-down" className="h-[12px] w-[12px]" />
        </button>
      )}
    </div>
  );
}

function CategoryList({
  categories,
  surfaceStyle = "classic",
}: {
  categories: CategoryInfo[];
  surfaceStyle?: HomeSurfaceStyle;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasMore = categories.length > CATEGORY_VISIBLE;
  const visibleCategories = expanded ? categories : categories.slice(0, CATEGORY_VISIBLE);

  return (
    <div className={`surface-card ${surfaceCardClass(surfaceStyle)}`}>
      <h3 className="mb-[12px] flex items-center gap-[6px] text-[13px] font-medium tracking-normal text-muted-foreground">
        <Icon name="folder" className="h-[14px] w-[14px]" />
        分类
        <span className="ml-auto text-[10px] font-mono text-muted-foreground">{categories.length}</span>
      </h3>
      <div className={`space-y-[4px] ${expanded && categories.length > 8 ? "max-h-[280px] overflow-y-auto pr-[4px]" : ""}`}>
        {visibleCategories.map((cat) => (
          <Link
            key={cat.name}
            href={`/archive?category=${encodeURIComponent(cat.name)}`}
            className="group flex min-h-[44px] items-center justify-between rounded-md px-[8px] py-[6px] transition-colors hover:bg-accent/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[36px]"
          >
            <span className="min-w-0 truncate text-[12px] text-muted-foreground transition-colors group-hover:text-foreground">{cat.name}</span>
            <span className="ml-[12px] shrink-0 rounded-[4px] bg-foreground/[0.04] px-[6px] py-[2px] text-[10px] font-mono text-muted-foreground">{cat.count}</span>
          </Link>
        ))}
      </div>
      {hasMore && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-[10px] inline-flex min-h-[36px] w-full items-center justify-center gap-[4px] rounded-md border border-border/55 text-[11px] text-muted-foreground transition-colors hover:bg-accent/35 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {expanded ? "收起分类" : `展开 ${categories.length - CATEGORY_VISIBLE} 个更多分类`}
          <Icon name="chevron-down" className={`h-[12px] w-[12px] transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}

/* ── 纯 SVG 迷你折线图 ── */
function SparkLine({ data, width = 240, height = 48 }: { data: number[]; width?: number; height?: number }) {
  const gradId = `sparkGrad-${useId().replace(/:/g, "")}`;
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const pad = 2;
  const step = (width - pad * 2) / (data.length - 1);
  const points = data.map((v, i) => {
    const x = pad + i * step;
    const y = height - pad - ((v / max) * (height - pad * 2));
    return `${x},${y}`;
  });
  const polyline = points.join(" ");
  const areaPath = `M${pad},${height - pad} ${points.map((p) => `L${p}`).join(" ")} L${pad + (data.length - 1) * step},${height - pad} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full text-foreground/75" style={{ height }} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" points={polyline} />
      {data.length > 0 && (
        <circle cx={pad + (data.length - 1) * step} cy={height - pad - ((data[data.length - 1] / max) * (height - pad * 2))} r="2.5" fill="currentColor" />
      )}
    </svg>
  );
}

function getResponsiveArticleSpanClass(colSpan: number): string {
  if (colSpan >= 10) return "sm:col-span-6 md:col-span-12";
  if (colSpan >= 8) return "sm:col-span-6 md:col-span-8";
  if (colSpan >= 5) return "sm:col-span-3 md:col-span-6";
  return "sm:col-span-2 md:col-span-4";
}

export function HomePage() {
  const { settings, dateSettings, patchSettings } = useSiteSettings();
  const [posts, setPosts] = useState<PostMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [traffic, setTraffic] = useState<TrafficData | null>(null);
  const [trafficLoaded, setTrafficLoaded] = useState(false);
  const [categories, setCategories] = useState<CategoryInfo[]>([]);

  const visitorDiyEnabled = settings.home_layout_visitor_diy !== "false";
  const [isAdmin, setIsAdmin] = useState(false);
  const [visitorLayout, setVisitorLayout] = useState<HomeLayoutConfig | null>(() => readVisitorHomeLayout());
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState<HomeLayoutEditScope>("visitor");
  const [history, setHistory] = useState<HomeLayoutHistoryState>(() =>
    createLayoutHistory(getPresetHomeLayout("classic")),
  );
  const [selectedBlockId, setSelectedBlockId] = useState<HomeBlockId | null>(null);
  const [draggingBlockId, setDraggingBlockId] = useState<HomeBlockId | null>(null);
  const [dropTargetBlockId, setDropTargetBlockId] = useState<HomeBlockId | null>(null);
  const [draggingArticleSlug, setDraggingArticleSlug] = useState<string | null>(null);
  const [dropTargetArticleSlug, setDropTargetArticleSlug] = useState<string | null>(null);
  const [selectedArticleSlug, setSelectedArticleSlug] = useState<string | null>(null);
  const [resizingLabel, setResizingLabel] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const gridRef = useRef<HTMLDivElement | null>(null);
  const postsGridRef = useRef<HTMLDivElement | null>(null);
  const resizeStateRef = useRef<{
    kind: "block" | "article";
    id: string;
    startX: number;
    startY: number;
    startSpan: number;
    startHeight: number;
    gridWidth: number;
  } | null>(null);

  useEffect(() => {
    fetchPosts()
      .then(setPosts)
      .catch(console.error)
      .finally(() => setLoading(false));

    fetch("/api/stats/traffic")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => setTraffic(data))
      .catch(() => setTraffic(null))
      .finally(() => setTrafficLoaded(true));

    fetchCategories().then(setCategories).catch(() => {});

    checkAuth()
      .then(setIsAdmin)
      .catch(() => {});
  }, []);

  const effective = useMemo(
    () => resolveEffectiveHomeLayout(settings.home_layout_json, visitorLayout, visitorDiyEnabled),
    [settings.home_layout_json, visitorLayout, visitorDiyEnabled],
  );

  const activeLayout = editing ? history.present : effective.layout;
  const savedBaselineForScope = useMemo(
    () => (scope === "site" ? resolveSiteHomeLayout(settings.home_layout_json) : effective.layout),
    [scope, settings.home_layout_json, effective.layout],
  );
  const dirty = editing && serializeHomeLayout(history.present) !== serializeHomeLayout(savedBaselineForScope);

  const toggleEditing = useCallback(() => {
    if (!isAdmin && !visitorDiyEnabled) return;
    setEditing((prev) => {
      const next = !prev;
      if (next) {
        const nextScope: HomeLayoutEditScope = !visitorDiyEnabled && isAdmin ? "site" : "visitor";
        setScope(nextScope);
        const startLayout = nextScope === "site" ? resolveSiteHomeLayout(settings.home_layout_json) : effective.layout;
        setHistory(createLayoutHistory(startLayout));
        setSaveMessage("");
        setSelectedBlockId(null);
        setSelectedArticleSlug(null);
      }
      return next;
    });
  }, [isAdmin, visitorDiyEnabled, settings.home_layout_json, effective.layout]);

  useEffect(() => {
    const handler = () => toggleEditing();
    window.addEventListener(HOME_LAYOUT_EDIT_EVENT, handler);
    return () => window.removeEventListener(HOME_LAYOUT_EDIT_EVENT, handler);
  }, [toggleEditing]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(HOME_LAYOUT_STATE_EVENT, { detail: { editing } }));
  }, [editing]);

  const applyDraft = useCallback((updater: (prev: HomeLayoutConfig) => HomeLayoutConfig) => {
    setHistory((state) => {
      const next = updater(state.present);
      if (next === state.present) return state;
      return commitLayoutHistory(state, next);
    });
    setSaveMessage("");
  }, []);

  const handleScopeChange = (nextScope: HomeLayoutEditScope) => {
    if (nextScope === scope) return;
    if (nextScope === "site" && !isAdmin) return;
    setScope(nextScope);
    const seed = nextScope === "site" ? resolveSiteHomeLayout(settings.home_layout_json) : effective.layout;
    setHistory(createLayoutHistory(seed));
    setSaveMessage("");
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage("");
    try {
      const serialized = serializeHomeLayout(history.present);
      const checked = validateHomeLayoutJson(serialized);
      if (!checked.ok || checked.warnings.length > 0) {
        setSaveMessage(
          checked.ok
            ? `保存已拦截，请先调整：${checked.warnings.join("；")}`
            : `保存已拦截：${checked.error}`,
        );
        return;
      }

      if (scope === "site") {
        const token = getToken();
        if (!token) {
          setSaveMessage("管理员登录已失效，请重新登录");
          return;
        }
        const res = await fetch("/api/admin/settings", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ home_layout_json: serialized }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          setSaveMessage(payload?.error || "保存失败，请稍后重试");
          return;
        }
        patchSettings({ home_layout_json: serialized });
        setSaveMessage("已发布为全站默认布局");
      } else {
        const ok = writeVisitorHomeLayout(history.present);
        if (!ok) {
          setSaveMessage("保存失败：浏览器存储空间不足或已禁用");
          return;
        }
        setVisitorLayout(history.present);
        setSaveMessage("已保存到本机浏览器");
      }
    } catch {
      setSaveMessage("保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (scope === "visitor") {
      clearVisitorHomeLayout();
      setVisitorLayout(null);
      setHistory(createLayoutHistory(resolveSiteHomeLayout(settings.home_layout_json)));
      setSaveMessage("已恢复为站长默认布局");
    } else {
      applyDraft(() => getPresetHomeLayout("classic"));
      setSaveMessage("已重置为经典原版草稿（点击发布生效）");
    }
  };

  /* ── 模块拖拽换位（Pointer Events，兼容鼠标/触屏） ── */
  const handleBlockDragStart = (event: ReactPointerEvent<HTMLElement>, blockId: HomeBlockId) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setDraggingBlockId(blockId);
    setDropTargetBlockId(blockId);
    setSelectedBlockId(blockId);

    const onMove = (moveEvent: PointerEvent) => {
      const elements = document.elementsFromPoint(moveEvent.clientX, moveEvent.clientY);
      const hit = elements.find((el) => el instanceof HTMLElement && el.dataset.homeBlock && el.dataset.homeBlock !== blockId) as HTMLElement | undefined;
      if (hit?.dataset.homeBlock) {
        setDropTargetBlockId(hit.dataset.homeBlock as HomeBlockId);
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      target.releasePointerCapture(upEvent.pointerId);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      const elements = document.elementsFromPoint(upEvent.clientX, upEvent.clientY);
      const hit = elements.find((el) => el instanceof HTMLElement && el.dataset.homeBlock && el.dataset.homeBlock !== blockId) as HTMLElement | undefined;
      const destId = hit?.dataset.homeBlock as HomeBlockId | undefined;
      if (destId && destId !== blockId) {
        applyDraft((prev) => moveBlock(prev, blockId, destId));
      }
      setDraggingBlockId(null);
      setDropTargetBlockId(null);
    };

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  /* ── 模块宽度拉角缩放 ── */
  const handleBlockResizeStart = (event: ReactPointerEvent<HTMLElement>, blockId: HomeBlockId, startSpan: number) => {
    event.preventDefault();
    event.stopPropagation();
    const gridWidth = gridRef.current?.getBoundingClientRect().width || 1100;
    resizeStateRef.current = {
      kind: "block",
      id: blockId,
      startX: event.clientX,
      startY: event.clientY,
      startSpan,
      startHeight: 0,
      gridWidth,
    };
    const meta = HOME_BLOCK_META[blockId];
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setSelectedBlockId(blockId);

    let latestSpan = startSpan;
    const onMove = (moveEvent: PointerEvent) => {
      const state = resizeStateRef.current;
      if (!state) return;
      const nextSpan = computeSnapColSpan(
        state.startSpan,
        moveEvent.clientX - state.startX,
        state.gridWidth,
        meta.minColSpan,
        meta.maxColSpan,
      );
      if (nextSpan !== latestSpan) {
        latestSpan = nextSpan;
        setResizingLabel(`${nextSpan}/12 列`);
        setHistory((prev) => ({
          ...prev,
          present: setBlockColSpan(prev.present, blockId, nextSpan),
        }));
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      target.releasePointerCapture(upEvent.pointerId);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      const state = resizeStateRef.current;
      resizeStateRef.current = null;
      setResizingLabel("");
      if (state && latestSpan !== state.startSpan) {
        setHistory((prev) => commitLayoutHistory(
          { ...prev, present: setBlockColSpan(prev.present, blockId, state.startSpan) },
          prev.present,
        ));
      }
    };

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  /* ── 文章单卡拖拽换位 ── */
  const handleArticleDragStart = (event: ReactPointerEvent<HTMLElement>, slug: string, orderedSlugs: string[]) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setDraggingArticleSlug(slug);
    setDropTargetArticleSlug(slug);
    setSelectedArticleSlug(slug);

    const onMove = (moveEvent: PointerEvent) => {
      const elements = document.elementsFromPoint(moveEvent.clientX, moveEvent.clientY);
      const hit = elements.find((el) => el instanceof HTMLElement && el.dataset.homeArticle && el.dataset.homeArticle !== slug) as HTMLElement | undefined;
      if (hit?.dataset.homeArticle) {
        setDropTargetArticleSlug(hit.dataset.homeArticle);
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      target.releasePointerCapture(upEvent.pointerId);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      const elements = document.elementsFromPoint(upEvent.clientX, upEvent.clientY);
      const hit = elements.find((el) => el instanceof HTMLElement && el.dataset.homeArticle && el.dataset.homeArticle !== slug) as HTMLElement | undefined;
      const destSlug = hit?.dataset.homeArticle;
      if (destSlug && destSlug !== slug) {
        applyDraft((prev) => moveArticle(prev, orderedSlugs, slug, destSlug));
      }
      setDraggingArticleSlug(null);
      setDropTargetArticleSlug(null);
    };

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  /* ── 文章单卡拉角缩放（宽度 + 高度） ── */
  const handleArticleResizeStart = (
    event: ReactPointerEvent<HTMLElement>,
    slug: string,
    startSpan: 4 | 6 | 8 | 12,
    startHeight: number,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const gridWidth = postsGridRef.current?.getBoundingClientRect().width || 800;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setSelectedArticleSlug(slug);
    const hadOriginalOverride = Object.prototype.hasOwnProperty.call(history.present.articleOverrides, slug);
    const originalOverride = hadOriginalOverride ? { ...history.present.articleOverrides[slug] } : undefined;

    let latestSpan = startSpan;
    let latestHeight = startHeight;
    const onMove = (moveEvent: PointerEvent) => {
      const nextSpan = computeSnapArticleColSpan(startSpan, moveEvent.clientX - event.clientX, gridWidth);
      const rawHeight = startHeight + (moveEvent.clientY - event.clientY);
      const nextHeight = Math.min(420, Math.max(156, Math.round(rawHeight / 16) * 16));
      if (nextSpan !== latestSpan || nextHeight !== latestHeight) {
        latestSpan = nextSpan;
        latestHeight = nextHeight;
        setResizingLabel(`${nextSpan}/12 · ${nextHeight}px`);
        setHistory((prev) => ({
          ...prev,
          present: setArticleHeight(setArticleColSpan(prev.present, slug, nextSpan), slug, nextHeight),
        }));
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      target.releasePointerCapture(upEvent.pointerId);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      setResizingLabel("");
      if (latestSpan !== startSpan || latestHeight !== startHeight) {
        setHistory((prev) => {
          const revertedOverrides = { ...prev.present.articleOverrides };
          if (hadOriginalOverride && originalOverride) {
            revertedOverrides[slug] = originalOverride;
          } else {
            delete revertedOverrides[slug];
          }
          const reverted = { ...prev.present, articleOverrides: revertedOverrides };
          return commitLayoutHistory({ ...prev, present: reverted }, prev.present);
        });
      }
    };

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  // 计算标签频次并按热度排序
  const tagCounts = new Map<string, number>();
  for (const p of posts) {
    for (const t of p.tags) {
      tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    }
  }
  const sortedTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]);
  const maxTagCount = sortedTags.length > 0 ? sortedTags[0][1] : 1;

  const authorName = settings.author_name;
  const authorTitle = settings.author_title;
  const authorBio = settings.author_bio;
  const authorAvatar = settings.author_avatar;
  const siteTitle = settings.site_title;
  const siteDescription = settings.site_description;
  const heroDescription = settings.hero_description || settings.site_description || undefined;
  const heroActions = parseHeroActions(settings.hero_actions);
  const heroTopics = parseHeroTopics(settings.hero_topics);
  const socialLinks = getPublicSocialLinks(settings);

  const orderedPosts = useMemo(
    () => applyOrderedPosts(posts, activeLayout.articleOverrides),
    [posts, activeLayout.articleOverrides],
  );
  const orderedSlugs = useMemo(() => orderedPosts.map((post) => post.slug), [orderedPosts]);
  const latestPost = orderedPosts[0];

  const surfaceStyle = activeLayout.surfaceStyle;
  const isSoft = surfaceStyle === "soft";
  const isUntouchedClassic =
    !editing && serializeHomeLayout(activeLayout) === serializeHomeLayout(HOME_LAYOUT_PRESETS.classic);

  const authorCardNode = (
    <div className={`surface-card h-full flex flex-col justify-between ${surfaceCardClass(surfaceStyle)}`}>
      <div className="mb-[12px] flex items-center gap-[12px]">
        {authorAvatar ? (
          <img
            src={authorAvatar}
            alt={authorName}
            className="h-[40px] w-[40px] rounded-full border border-border/65 object-cover"
          />
        ) : (
          <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-border/65 bg-foreground/[0.06] text-[15px] font-semibold text-foreground">
            {authorName.charAt(0).toUpperCase()}
          </div>
        )}
        <div>
          <p className="text-[14px] font-semibold text-foreground">{authorName}</p>
          <p className="text-[12px] text-muted-foreground">{authorTitle}</p>
        </div>
      </div>
      <p className="text-[13px] leading-[1.7] text-muted-foreground">{authorBio}</p>
      {socialLinks.length > 0 && (
        <div className={`mt-[14px] flex items-center gap-[12px] border-t pt-[14px] ${isSoft ? "border-border/28" : "border-border/55"}`}>
          {socialLinks.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target={link.href.startsWith("http") ? "_blank" : undefined}
              rel={link.href.startsWith("http") ? "noopener noreferrer" : undefined}
              title={link.label}
              aria-label={link.label}
              className="flex h-[44px] w-[44px] items-center justify-center rounded-md text-muted-foreground transition-colors duration-200 hover:bg-accent/45 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[32px] sm:w-[32px]"
            >
              <Icon name={link.icon} className="h-[14px] w-[14px]" />
            </a>
          ))}
          {posts.length > 0 && (
            <span className="ml-auto text-[11px] text-muted-foreground">{posts.length} 篇文章</span>
          )}
        </div>
      )}
    </div>
  );

  const trafficCardNode = (
    <div className={`surface-card ${surfaceCardClass(surfaceStyle)}`}>
      <div className="mb-[12px] flex items-center justify-between">
        <h3 className="text-[13px] font-medium tracking-normal text-muted-foreground">访问趋势</h3>
        <span className="text-[10px] text-muted-foreground">14 日</span>
      </div>
      {traffic?.chart && traffic.chart.some((d) => d.count > 0) ? (
        <>
          <div className="mb-[10px] flex items-baseline gap-[6px]">
            <span className="text-[24px] font-bold leading-none tracking-tight text-foreground">{traffic.totalViews.toLocaleString()}</span>
            <span className="text-[11px] text-muted-foreground">次访问</span>
          </div>
          <SparkLine data={traffic.chart.map((d) => d.count)} />
        </>
      ) : (
        <div className="flex items-center gap-[6px] py-[8px]">
          <Icon name="eye" className="h-[14px] w-[14px] text-muted-foreground/45" />
          <span className="text-[12px] text-muted-foreground">暂无访问数据</span>
        </div>
      )}
    </div>
  );

  const stackCardNode = (
    <div className={`surface-card ${surfaceCardClass(surfaceStyle)}`}>
      <h3 className="mb-[12px] text-[13px] font-medium tracking-normal text-muted-foreground">技术栈</h3>
      <div className="flex flex-col gap-[8px] text-[13px]">
        <div className="flex justify-between"><span className="text-muted-foreground">前端</span><span className="font-medium text-foreground">React 19</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">构建</span><span className="font-medium text-foreground">Vite 8</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">样式</span><span className="font-medium text-foreground">Tailwind v4</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">后端</span><span className="font-medium text-foreground">Hono</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">数据库</span><span className="font-medium text-foreground">Cloudflare D1</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">存储</span><span className="font-medium text-foreground">Cloudflare R2</span></div>
        <Separator className={isSoft ? "bg-border/28" : "bg-border/55"} />
        <div className="flex justify-between"><span className="text-muted-foreground">部署</span><span className="font-medium text-foreground">Workers + Pages</span></div>
      </div>
    </div>
  );

  const kpiCardsNode = (
    <div className={cn("grid grid-cols-1 gap-[12px] sm:grid-cols-3", isUntouchedClassic ? "border-b border-border/55 py-[18px]" : "h-full")}>
      {[
        { label: "文章", value: loading ? "..." : posts.length.toString(), detail: "可读内容" },
        { label: "标签", value: loading ? "..." : sortedTags.length.toString(), detail: "主题索引" },
        { label: "浏览", value: traffic ? traffic.totalViews.toLocaleString() : (trafficLoaded ? "—" : "..."), detail: "累计访问" },
      ].map((item) => (
        <div
          key={item.label}
          className={`surface-card flex flex-col justify-between rounded-md px-[16px] py-[14px] transition-colors ${
            isSoft
              ? "border border-border/25 bg-card/35 hover:border-border/50 hover:bg-card/55"
              : surfaceStyle === "bordered"
                ? "border border-border/90 bg-card/82"
                : "border border-border/65 bg-card/55 hover:border-border hover:bg-card/75"
          }`}
        >
          <p className="font-mono text-[11px] text-muted-foreground">{item.label}</p>
          <div className="mt-[8px] flex flex-wrap items-end justify-between gap-x-[8px] gap-y-[4px]">
            <span className="font-heading text-[28px] font-semibold leading-none tracking-[-0.03em] text-foreground/90">{item.value}</span>
            <span className="whitespace-nowrap text-[12px] text-muted-foreground">{item.detail}</span>
          </div>
        </div>
      ))}
    </div>
  );

  const renderLatestBanner = (isClassic: boolean) => {
    if (!latestPost) return null;
    const inner = (
      <>
        <div className="flex items-center gap-[8px] font-mono text-[11px] text-muted-foreground">
          <span className="h-[6px] w-[6px] rounded-full bg-ring/75" />
          Latest
        </div>
        <div className="min-w-0">
          <h2 className="mt-[6px] font-heading text-[22px] font-semibold leading-tight tracking-[-0.02em] text-foreground md:mt-0 md:text-[26px]">
            {latestPost.title}
          </h2>
          <p className="mt-[8px] line-clamp-2 text-[14px] leading-[1.7] text-muted-foreground">{latestPost.excerpt}</p>
        </div>
        <span className="mt-[14px] inline-flex min-h-[36px] items-center gap-[6px] text-[13px] text-muted-foreground transition-colors group-hover:text-foreground md:mt-0">
          继续阅读 <Icon name="external-link" className="h-[14px] w-[14px]" />
        </span>
      </>
    );
    const cls = cn(
      "group glass-surface grid rounded-md border p-[18px] transition-all duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:grid-cols-[112px_minmax(0,1fr)_auto] md:items-center md:gap-[22px]",
      isClassic
        ? "mt-[28px] border-border/75 bg-card/70 hover:-translate-y-[2px] hover:border-border hover:bg-card/85"
        : isSoft
          ? "h-full border-border/28 bg-card/42 hover:border-border/55 hover:bg-card/65"
          : "h-full border-border/90 bg-card/82 hover:border-ring/65",
    );
    if (editing) {
      return <div className={cls}>{inner}</div>;
    }
    return <Link href={`/posts/${latestPost.slug}`} className={cls}>{inner}</Link>;
  };

  /* ── 100% 经典原版快路径（已部署站点零冲击） ── */
  if (isUntouchedClassic) {
    return (
      <div className="flex flex-col">
        <SeoHead
          siteName={siteTitle}
          description={siteDescription}
          image={settings.site_og_image || undefined}
          url="/"
        />
        <Hero
          title={siteTitle}
          kicker={settings.hero_kicker || undefined}
          subtitle={settings.hero_subtitle || settings.site_tagline || undefined}
          description={heroDescription}
          actions={heroActions}
          topics={heroTopics}
        />
        {kpiCardsNode}
        {!loading && posts.length > 0 && (
          <PublishingCadence posts={posts} dateSettings={dateSettings} variant="compact" />
        )}
        {latestPost && <AnimateIn>{renderLatestBanner(true)}</AnimateIn>}
        <div className="grid grid-cols-1 gap-[32px] py-[36px] lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-[44px]">
          <section>
            <AnimateIn>
              <div id="latest-posts" className="mb-[24px] flex flex-col gap-[8px] border-l border-border/75 pl-[14px] sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Latest Posts</p>
                  <h2 className="mt-[4px] text-[24px] font-semibold tracking-[-0.02em] text-foreground">最新文章</h2>
                </div>
                {!loading && (
                  <span className="text-[13px] text-muted-foreground">{posts.length} 篇可读内容</span>
                )}
              </div>
            </AnimateIn>
            {loading ? (
              <div className="flex flex-col gap-[16px]">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-[180px] animate-pulse rounded-lg bg-card/20" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 items-stretch gap-[16px] sm:grid-cols-6 md:grid-cols-12">
                {posts.length > 0 ? (
                  posts.map((post, i) => (
                    <AnimateIn
                      key={post.slug}
                      delay={`delay-${Math.min(i, 6)}`}
                      className={getArticleCardGridClass(clampCardWidth(post.cardWidth))}
                    >
                      <ArticleCard post={post} priority={i < 2} />
                    </AnimateIn>
                  ))
                ) : (
                  <div className="col-span-full rounded-md border border-dashed border-border/60 bg-card/45 px-[20px] py-[52px] text-center">
                    <p className="text-[15px] font-medium text-foreground/80">还没有发布文章</p>
                    <p className="mx-auto mt-[8px] max-w-[360px] text-[13px] leading-[1.7] text-muted-foreground">
                      本地数据库初始化后，最新文章会直接出现在这里。
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>

          <aside id="content-index" className="block scroll-mt-[80px]">
            <div className="grid gap-[16px] sm:grid-cols-2 lg:sticky lg:top-[72px] lg:mt-[58px] lg:flex lg:flex-col lg:gap-[18px]">
              <AnimateIn animation="animate-fade-in" delay="delay-2">{authorCardNode}</AnimateIn>
              {sortedTags.length > 0 && (
                <AnimateIn animation="animate-fade-in" delay="delay-3">
                  <TagCloud tags={sortedTags} maxCount={maxTagCount} />
                </AnimateIn>
              )}
              {categories.length > 0 && (
                <AnimateIn animation="animate-fade-in" delay="delay-3">
                  <CategoryList categories={categories} />
                </AnimateIn>
              )}
              <AnimateIn animation="animate-fade-in" delay="delay-4">{trafficCardNode}</AnimateIn>
              <AnimateIn animation="animate-fade-in" delay="delay-5">{stackCardNode}</AnimateIn>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  /* ── 自适应 12 列 DIY Bento 模式（含去框感预设与实时编辑态） ── */
  const visibleBlocks = activeLayout.blocks.filter((block) => block.visible);

  const renderBlockContent = (blockId: HomeBlockId) => {
    switch (blockId) {
      case "hero":
        return (
          <Hero
            title={siteTitle}
            kicker={settings.hero_kicker || undefined}
            subtitle={settings.hero_subtitle || settings.site_tagline || undefined}
            description={heroDescription}
            actions={heroActions}
            topics={heroTopics}
            showTopics={false}
            compact
            soft={isSoft}
          />
        );
      case "threads":
        return <HeroThreads topics={heroTopics} soft={isSoft} className="h-full" />;
      case "kpi":
        return kpiCardsNode;
      case "cadence":
        if (loading || posts.length === 0) {
          return editing ? (
            <div className="rounded-md border border-dashed border-border/55 px-[16px] py-[20px] text-[12px] text-muted-foreground">
              CADENCE 节奏（暂无文章数据时自动隐藏）
            </div>
          ) : null;
        }
        return (
          <PublishingCadence
            posts={posts}
            dateSettings={dateSettings}
            variant="compact"
            className={cn(
              "mt-0 h-full",
              isSoft && "cadence-soft border-border/28 bg-card/40",
            )}
          />
        );
      case "latest":
        return renderLatestBanner(false) || (editing ? (
          <div className="rounded-md border border-dashed border-border/55 px-[16px] py-[20px] text-[12px] text-muted-foreground">
            Latest 导读（发布首篇文章后显示）
          </div>
        ) : null);
      case "posts":
        return (
          <section id="latest-posts" className="scroll-mt-[80px]">
            <div className={cn(
              "mb-[18px] flex flex-col gap-[6px] pl-[14px] sm:flex-row sm:items-end sm:justify-between",
              isSoft ? "border-l-2 border-ring/70" : "border-l border-border/75",
            )}>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Latest Posts · Adaptive Cards</p>
                <h2 className="mt-[2px] text-[22px] font-semibold tracking-[-0.02em] text-foreground">最新文章</h2>
              </div>
              {!loading && (
                <span className="text-[12px] text-muted-foreground">{orderedPosts.length} 篇可读内容</span>
              )}
            </div>
            {loading ? (
              <div className="flex flex-col gap-[16px]">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-[180px] animate-pulse rounded-lg bg-card/20" />
                ))}
              </div>
            ) : (
              <div ref={postsGridRef} className="grid grid-cols-1 items-stretch gap-[16px] sm:grid-cols-6 md:grid-cols-12">
                {orderedPosts.length > 0 ? orderedPosts.map((post, index) => {
                  const ov = activeLayout.articleOverrides[post.slug];
                  const colSpan = (ov?.colSpan ?? articleWidthToColSpan(clampCardWidth(post.cardWidth))) as 4 | 6 | 8 | 12;
                  const height = clampCardHeight(ov?.height ?? post.cardHeight);
                  const isSelected = editing && selectedArticleSlug === post.slug;
                  const isDrop = editing && dropTargetArticleSlug === post.slug && draggingArticleSlug !== post.slug;
                  const isDragging = editing && draggingArticleSlug === post.slug;
                  return (
                    <div
                      key={post.slug}
                      data-home-article={post.slug}
                      onClick={() => {
                        if (editing) {
                          setSelectedArticleSlug(post.slug);
                          setSelectedBlockId("posts");
                        }
                      }}
                      className={cn(
                        "relative min-w-0",
                        getResponsiveArticleSpanClass(colSpan),
                        editing && "flex flex-col rounded-md transition-[box-shadow,opacity,transform] duration-150",
                        isSelected && "ring-2 ring-ring/70",
                        isDrop && "ring-2 ring-dashed ring-ring",
                        isDragging && "opacity-70",
                      )}
                    >
                      {editing && (
                        <div className="mb-[4px] flex shrink-0 flex-wrap items-center gap-[4px] rounded-t-md border border-b-0 border-border/55 bg-popover/90 px-[8px] py-[4px] text-[10px]">
                          <button
                            type="button"
                            onPointerDown={(event) => handleArticleDragStart(event, post.slug, orderedSlugs)}
                            className="home-diy-handle inline-flex min-h-[34px] cursor-grab items-center gap-[3px] rounded px-[6px] text-muted-foreground hover:bg-accent/50 hover:text-foreground active:cursor-grabbing sm:min-h-[24px] sm:px-[4px]"
                            aria-label={`拖拽排序文章 ${post.title}`}
                            title="拖拽排序"
                          >
                            <Icon name="grip" className="h-[12px] w-[12px]" />
                            <span className="hidden font-mono sm:inline">{colSpan}/12</span>
                            <span className="text-[11px] sm:hidden">#{index + 1}</span>
                          </button>
                          <button
                            type="button"
                            disabled={index === 0}
                            aria-label={`前移文章 ${post.title}`}
                            title="前移"
                            onClick={(event) => {
                              event.stopPropagation();
                              if (index === 0) return;
                              const prevSlug = orderedSlugs[index - 1];
                              applyDraft((prev) => moveArticle(prev, orderedSlugs, post.slug, prevSlug));
                            }}
                            className="inline-flex min-h-[34px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/45 hover:text-foreground disabled:opacity-35 sm:min-h-[22px] sm:min-w-[20px]"
                          >
                            <Icon name="chevron-up" className="h-[13px] w-[13px] sm:h-[12px] sm:w-[12px]" />
                          </button>
                          <button
                            type="button"
                            disabled={index === orderedSlugs.length - 1}
                            aria-label={`后移文章 ${post.title}`}
                            title="后移"
                            onClick={(event) => {
                              event.stopPropagation();
                              if (index >= orderedSlugs.length - 1) return;
                              const nextSlug = orderedSlugs[index + 1];
                              applyDraft((prev) => moveArticle(prev, orderedSlugs, post.slug, nextSlug));
                            }}
                            className="inline-flex min-h-[34px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/45 hover:text-foreground disabled:opacity-35 sm:min-h-[22px] sm:min-w-[20px]"
                          >
                            <Icon name="chevron-down" className="h-[13px] w-[13px] sm:h-[12px] sm:w-[12px]" />
                          </button>
                          <button
                            type="button"
                            disabled={height <= 156}
                            aria-label={`降低文章 ${post.title} 高度`}
                            title="降低高度"
                            onClick={(event) => {
                              event.stopPropagation();
                              applyDraft((prev) => setArticleHeight(prev, post.slug, Math.max(156, height - 32)));
                            }}
                            className="inline-flex min-h-[34px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/45 hover:text-foreground disabled:opacity-35 sm:min-h-[22px] sm:min-w-[20px]"
                          >
                            <Icon name="minus" className="h-[12px] w-[12px] sm:h-[11px] sm:w-[11px]" />
                          </button>
                          <button
                            type="button"
                            disabled={height >= 420}
                            aria-label={`增加文章 ${post.title} 高度`}
                            title="增加高度"
                            onClick={(event) => {
                              event.stopPropagation();
                              applyDraft((prev) => setArticleHeight(prev, post.slug, Math.min(420, height + 32)));
                            }}
                            className="inline-flex min-h-[34px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/45 hover:text-foreground disabled:opacity-35 sm:min-h-[22px] sm:min-w-[20px]"
                          >
                            <Icon name="plus" className="h-[12px] w-[12px] sm:h-[11px] sm:w-[11px]" />
                          </button>
                          <div className="ml-auto hidden items-center gap-[2px] sm:flex">
                            {([4, 6, 8, 12] as const).map((stop) => (
                              <button
                                key={stop}
                                type="button"
                                aria-label={`将 ${post.title} 设为 ${stop}/12 宽`}
                                aria-pressed={colSpan === stop}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  applyDraft((prev) => setArticleColSpan(prev, post.slug, stop));
                                }}
                                className={cn(
                                  "min-h-[22px] rounded px-[5px] font-mono transition-colors",
                                  colSpan === stop
                                    ? "bg-ring/18 font-medium text-foreground"
                                    : "text-muted-foreground hover:bg-accent/45 hover:text-foreground",
                                )}
                              >
                                {stop === 12 ? "整" : stop}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <ArticleCard
                        post={post}
                        priority={index < 2}
                        overrideWidth={colSpanToArticleWidth(colSpan)}
                        overrideHeight={height}
                        disableGridClass
                        surfaceStyle={surfaceStyle}
                        disableNavigation={editing}
                      />
                      {editing && (
                        <button
                          type="button"
                          onPointerDown={(event) => handleArticleResizeStart(event, post.slug, colSpan, height)}
                          aria-label={`拖拽调整 ${post.title} 尺寸`}
                          title="拖拽右下角调整宽度与高度"
                          className="home-diy-resize-grip hidden lg:block"
                        />
                      )}
                    </div>
                  );
                }) : (
                  <div className="col-span-full rounded-md border border-dashed border-border/60 bg-card/45 px-[20px] py-[52px] text-center">
                    <p className="text-[15px] font-medium text-foreground/80">还没有发布文章</p>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      case "author":
        return authorCardNode;
      case "tags":
        if (sortedTags.length === 0) {
          return editing ? (
            <div className="rounded-md border border-dashed border-border/55 px-[16px] py-[20px] text-[12px] text-muted-foreground">
              标签云（暂无标签）
            </div>
          ) : null;
        }
        return <TagCloud tags={sortedTags} maxCount={maxTagCount} surfaceStyle={surfaceStyle} />;
      case "categories":
        if (categories.length === 0) {
          return editing ? (
            <div className="rounded-md border border-dashed border-border/55 px-[16px] py-[20px] text-[12px] text-muted-foreground">
              分类列表（暂无分类）
            </div>
          ) : null;
        }
        return <CategoryList categories={categories} surfaceStyle={surfaceStyle} />;
      case "traffic":
        return trafficCardNode;
      case "stack":
        return stackCardNode;
    }
  };

  return (
    <div className={cn("flex flex-col py-[18px] pb-[44px]", isSoft && "home-surface-soft")} data-home-preset={activeLayout.preset}>
      <SeoHead
        siteName={siteTitle}
        description={siteDescription}
        image={settings.site_og_image || undefined}
        url="/"
      />

      {editing && (
        <HomeDiyToolbar
          layout={history.present}
          scope={scope}
          isAdmin={isAdmin}
          visitorDiyEnabled={visitorDiyEnabled}
          source={effective.source}
          dirty={dirty}
          saving={saving}
          saveMessage={saveMessage}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onScopeChange={handleScopeChange}
          onSelectPreset={(presetId: HomeLayoutPresetId) => applyDraft(() => getPresetHomeLayout(presetId))}
          onSurfaceChange={(style) => applyDraft((prev) => setSurfaceStyle(prev, style))}
          onToggleBlock={(id) => applyDraft((prev) => toggleBlockVisibility(prev, id))}
          onMoveBlockOffset={(id, delta) => applyDraft((prev) => moveBlockByOffset(prev, id, delta))}
          onApplyImportedLayout={(next) => applyDraft(() => next)}
          onUndo={() => setHistory((prev) => undoLayoutHistory(prev))}
          onRedo={() => setHistory((prev) => redoLayoutHistory(prev))}
          onReset={handleReset}
          onSave={handleSave}
          onClose={() => setEditing(false)}
        />
      )}

      <div className="relative">
        {editing && (
          <div className="home-diy-grid-overlay pointer-events-none absolute inset-0 hidden lg:grid lg:grid-cols-12 lg:gap-[18px]" aria-hidden="true">
            {Array.from({ length: 12 }, (_, idx) => (
              <div key={idx} className="home-diy-grid-col flex justify-center pt-[2px]">
                <span className="font-mono text-[10px] text-muted-foreground">{idx + 1}</span>
              </div>
            ))}
          </div>
        )}

        <div
          ref={gridRef}
          className={cn(
            "relative grid grid-cols-1 gap-[16px] sm:grid-cols-2 lg:grid-cols-12 lg:items-start lg:gap-[18px]",
            editing && "pt-[20px]",
          )}
        >
          {(() => {
            const renderedEntries = visibleBlocks
              .map((block) => ({ block, content: renderBlockContent(block.id) }))
              .filter((entry) => entry.content !== null);
            const renderedBlocks = renderedEntries.map((entry) => entry.block);

            const isTabletFull = (b: (typeof renderedBlocks)[number]) =>
              b.colSpan >= 6 || b.id === "kpi" || b.id === "cadence";
            const smSpanMap = new Map<HomeBlockId, "sm:col-span-1" | "sm:col-span-2">();
            let run: HomeBlockId[] = [];
            const flushRun = () => {
              if (run.length === 1) {
                smSpanMap.set(run[0], "sm:col-span-2");
              } else {
                for (let i = 0; i < run.length; i += 1) {
                  const isLastOdd = run.length % 2 === 1 && i === run.length - 1;
                  smSpanMap.set(run[i], isLastOdd ? "sm:col-span-2" : "sm:col-span-1");
                }
              }
              run = [];
            };
            for (const b of renderedBlocks) {
              if (isTabletFull(b)) {
                flushRun();
                smSpanMap.set(b.id, "sm:col-span-2");
              } else {
                run.push(b.id);
              }
            }
            flushRun();

            return renderedEntries.map(({ block, content }, index) => {
            const meta = HOME_BLOCK_META[block.id];
            const rowSpan = computeBlockRowSpan(renderedBlocks, index);
            const isSelected = editing && selectedBlockId === block.id;
            const isDragging = editing && draggingBlockId === block.id;
            const isDropTarget = editing && dropTargetBlockId === block.id && draggingBlockId !== block.id;
            const smSpanClass = smSpanMap.get(block.id) || "sm:col-span-2";
            const stretchRow = block.id === "hero" || block.id === "threads" || block.id === "kpi" || block.id === "cadence" || block.id === "latest" || block.id === "author";

            return (
              <div
                key={block.id}
                data-home-block={block.id}
                onClick={() => {
                  if (editing) setSelectedBlockId(block.id);
                }}
                style={{
                  "--home-col-span": block.colSpan,
                  "--home-row-span": rowSpan,
                } as CSSProperties}
                className={cn(
                  "home-diy-block relative min-w-0",
                  smSpanClass,
                  stretchRow && "lg:self-stretch",
                  editing && "rounded-md border border-dashed border-border/55 bg-background/20 p-[6px] transition-[border-color,box-shadow,opacity] duration-150",
                  isSelected && "border-solid border-ring/75 ring-1 ring-ring/45",
                  isDropTarget && "border-solid border-ring ring-2 ring-ring/55",
                  isDragging && "opacity-65",
                )}
              >
                {editing && (
                  <div className="mb-[6px] flex flex-wrap items-center gap-[4px] rounded-[4px] bg-popover/85 px-[6px] py-[3px] text-[11px]">
                    <button
                      type="button"
                      onPointerDown={(event) => handleBlockDragStart(event, block.id)}
                      className="home-diy-handle inline-flex min-h-[26px] cursor-grab items-center gap-[4px] rounded px-[4px] font-medium text-foreground/90 hover:bg-accent/55 active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                      aria-label={`拖拽移动模块 ${meta.label}`}
                      title="按住拖拽换位"
                    >
                      <Icon name="grip" className="h-[13px] w-[13px] text-muted-foreground" />
                      <span>{meta.label}</span>
                    </button>
                    <span className="hidden rounded bg-foreground/[0.06] px-[5px] py-[1px] font-mono text-[10px] text-muted-foreground sm:inline">
                      {block.colSpan}/12
                    </span>
                    <div className="ml-auto flex items-center gap-[2px]">
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label={`上移模块 ${meta.label}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          applyDraft((prev) => moveBlockByOffset(prev, block.id, -1));
                        }}
                        className="inline-flex min-h-[36px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/55 hover:text-foreground disabled:opacity-35 sm:hidden"
                      >
                        <Icon name="chevron-up" className="h-[14px] w-[14px]" />
                      </button>
                      <button
                        type="button"
                        disabled={index === renderedEntries.length - 1}
                        aria-label={`下移模块 ${meta.label}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          applyDraft((prev) => moveBlockByOffset(prev, block.id, 1));
                        }}
                        className="inline-flex min-h-[36px] min-w-[32px] items-center justify-center rounded text-muted-foreground hover:bg-accent/55 hover:text-foreground disabled:opacity-35 sm:hidden"
                      >
                        <Icon name="chevron-down" className="h-[14px] w-[14px]" />
                      </button>
                      {([
                        { label: "1/3", span: 4 },
                        { label: "1/2", span: 6 },
                        { label: "2/3", span: 8 },
                        { label: "整行", span: 12 },
                      ] as const)
                        .filter((opt) => opt.span >= meta.minColSpan && opt.span <= meta.maxColSpan)
                        .map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            aria-pressed={block.colSpan === opt.span}
                            onClick={(event) => {
                              event.stopPropagation();
                              applyDraft((prev) => setBlockColSpan(prev, block.id, opt.span));
                            }}
                            className={cn(
                              "hidden min-h-[24px] rounded px-[5px] text-[10px] transition-colors sm:inline-flex sm:items-center",
                              block.colSpan === opt.span
                                ? "bg-ring/18 font-medium text-foreground"
                                : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          applyDraft((prev) => toggleBlockVisibility(prev, block.id));
                        }}
                        aria-label={`隐藏模块 ${meta.label}`}
                        title="隐藏此模块（可在模块库恢复）"
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-muted-foreground hover:bg-accent/55 hover:text-foreground sm:min-h-[26px] sm:min-w-[26px]"
                      >
                        <Icon name="eye-off" className="h-[13px] w-[13px]" />
                      </button>
                    </div>
                  </div>
                )}

                {content}

                {editing && (
                  <button
                    type="button"
                    onPointerDown={(event) => handleBlockResizeStart(event, block.id, block.colSpan)}
                    aria-label={`拖拽缩放模块 ${meta.label} 宽度`}
                    title="拖拽右下角调整宽度（吸附 12 列）"
                    className="home-diy-resize-grip hidden lg:block"
                  />
                )}
              </div>
            );
          });
          })()}
        </div>

        {editing && resizingLabel && (
          <div className="pointer-events-none fixed bottom-[max(20px,env(safe-area-inset-bottom))] right-[max(20px,env(safe-area-inset-right))] z-50 rounded-md border border-ring/60 bg-popover px-[12px] py-[6px] font-mono text-[12px] text-foreground shadow-md">
            吸附尺寸：{resizingLabel}
          </div>
        )}
      </div>
    </div>
  );
}
