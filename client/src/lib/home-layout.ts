export const HOME_LAYOUT_SCHEMA_VERSION = 1 as const;
export const HOME_LAYOUT_STORAGE_KEY = "monolith_home_layout_v1";
export const HOME_LAYOUT_SHARE_PREFIX = "mlayout1:";
export const HOME_LAYOUT_MAX_BYTES = 16_384;
export const HOME_LAYOUT_MAX_ARTICLE_OVERRIDES = 60;
export const HOME_LAYOUT_EDIT_EVENT = "monolith:home-layout-edit";
export const HOME_LAYOUT_STATE_EVENT = "monolith:home-layout-state";

export const HOME_LAYOUT_PRESET_IDS = ["classic", "bento", "editorial", "minimal"] as const;
export type HomeLayoutPresetId = (typeof HOME_LAYOUT_PRESET_IDS)[number];

export const HOME_SURFACE_STYLES = ["classic", "soft", "bordered"] as const;
export type HomeSurfaceStyle = (typeof HOME_SURFACE_STYLES)[number];

export const HOME_BLOCK_IDS = [
  "hero",
  "threads",
  "kpi",
  "cadence",
  "latest",
  "posts",
  "author",
  "tags",
  "categories",
  "traffic",
  "stack",
] as const;
export type HomeBlockId = (typeof HOME_BLOCK_IDS)[number];

export interface HomeBlockConfig {
  id: HomeBlockId;
  visible: boolean;
  colSpan: number; // 3..12 on 12-col desktop grid
  rowSpan: number; // 1..6 (used mainly by posts block alongside rail blocks)
}

export interface HomeArticleOverride {
  colSpan?: number; // 4 | 6 | 8 | 12
  height?: number;  // 156..420 px
  order?: number;   // 0..999
}

export interface HomeLayoutConfig {
  version: typeof HOME_LAYOUT_SCHEMA_VERSION;
  preset: HomeLayoutPresetId;
  surfaceStyle: HomeSurfaceStyle;
  blocks: HomeBlockConfig[];
  articleOverrides: Record<string, HomeArticleOverride>;
}

export interface HomeBlockMeta {
  id: HomeBlockId;
  label: string;
  description: string;
  minColSpan: number;
  maxColSpan: number;
}

export const HOME_BLOCK_META: Record<HomeBlockId, HomeBlockMeta> = {
  hero: {
    id: "hero",
    label: "Hero 概览",
    description: "站点眉标、主标题、简介与快捷入口",
    minColSpan: 4,
    maxColSpan: 12,
  },
  threads: {
    id: "threads",
    label: "CURRENT THREADS",
    description: "三条长期写作主线",
    minColSpan: 3,
    maxColSpan: 12,
  },
  kpi: {
    id: "kpi",
    label: "核心统计",
    description: "文章数、标签数与累计浏览",
    minColSpan: 3,
    maxColSpan: 12,
  },
  cadence: {
    id: "cadence",
    label: "CADENCE 节奏",
    description: "近 12 个月发布密度条",
    minColSpan: 4,
    maxColSpan: 12,
  },
  latest: {
    id: "latest",
    label: "Latest 导读",
    description: "最新一篇文章的醒目入口",
    minColSpan: 4,
    maxColSpan: 12,
  },
  posts: {
    id: "posts",
    label: "最新文章",
    description: "支持单卡拖拽排序与拉角改大小的文章网格",
    minColSpan: 6,
    maxColSpan: 12,
  },
  author: {
    id: "author",
    label: "博主名片",
    description: "头像、简介与社交链接",
    minColSpan: 3,
    maxColSpan: 12,
  },
  tags: {
    id: "tags",
    label: "标签云",
    description: "按频次归一化的热门标签",
    minColSpan: 3,
    maxColSpan: 12,
  },
  categories: {
    id: "categories",
    label: "分类列表",
    description: "文章分类与计数",
    minColSpan: 3,
    maxColSpan: 12,
  },
  traffic: {
    id: "traffic",
    label: "访问趋势",
    description: "近 14 日访问折线图",
    minColSpan: 3,
    maxColSpan: 12,
  },
  stack: {
    id: "stack",
    label: "技术栈",
    description: "站点前端与边缘基础设施概览",
    minColSpan: 3,
    maxColSpan: 12,
  },
};

export const HOME_LAYOUT_PRESET_META: Record<HomeLayoutPresetId, { label: string; description: string }> = {
  classic: {
    label: "经典原版",
    description: "与现有 Monolith 默认首页一致，老站点零冲击",
  },
  bento: {
    label: "去框感 Bento",
    description: "开放 Hero + 轻边框 12 列模块化自适应布局",
  },
  editorial: {
    label: "杂志均衡",
    description: "突出 Latest 导读与宽幅阅读流",
  },
  minimal: {
    label: "极简阅读",
    description: "收起低频边栏卡片，专注索引与长文",
  },
};

const FORBIDDEN_SLUGS = new Set(["__proto__", "constructor", "prototype"]);

export function isSafeHomeLayoutSlug(slug: string): boolean {
  if (!slug || slug.length > 128) return false;
  if (FORBIDDEN_SLUGS.has(slug)) return false;
  if (slug.trim() !== slug || slug === "." || slug === ".." || slug.includes("..")) return false;
  for (let i = 0; i < slug.length; i += 1) {
    const code = slug.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
    const ch = slug[i];
    if (ch === "/" || ch === "\\" || ch === "#" || ch === "?") return false;
  }
  return true;
}

const VALID_PRESET_SET = new Set<string>(HOME_LAYOUT_PRESET_IDS);
const VALID_SURFACE_SET = new Set<string>(HOME_SURFACE_STYLES);
const VALID_BLOCK_SET = new Set<string>(HOME_BLOCK_IDS);

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function cloneHomeLayout(layout: HomeLayoutConfig): HomeLayoutConfig {
  const overrides: Record<string, HomeArticleOverride> = {};
  for (const [slug, item] of Object.entries(layout.articleOverrides)) {
    overrides[slug] = { ...item };
  }
  return {
    version: HOME_LAYOUT_SCHEMA_VERSION,
    preset: layout.preset,
    surfaceStyle: layout.surfaceStyle,
    blocks: layout.blocks.map((block) => ({ ...block })),
    articleOverrides: overrides,
  };
}

export const HOME_LAYOUT_PRESETS: Record<HomeLayoutPresetId, HomeLayoutConfig> = {
  classic: {
    version: 1,
    preset: "classic",
    surfaceStyle: "classic",
    blocks: [
      { id: "hero", visible: true, colSpan: 8, rowSpan: 1 },
      { id: "threads", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "kpi", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "cadence", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "latest", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "posts", visible: true, colSpan: 9, rowSpan: 5 },
      { id: "author", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "tags", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "categories", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "traffic", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "stack", visible: true, colSpan: 3, rowSpan: 1 },
    ],
    articleOverrides: {},
  },
  bento: {
    version: 1,
    preset: "bento",
    surfaceStyle: "soft",
    blocks: [
      { id: "hero", visible: true, colSpan: 8, rowSpan: 1 },
      { id: "threads", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "kpi", visible: true, colSpan: 5, rowSpan: 1 },
      { id: "cadence", visible: true, colSpan: 7, rowSpan: 1 },
      { id: "latest", visible: true, colSpan: 8, rowSpan: 1 },
      { id: "author", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "posts", visible: true, colSpan: 8, rowSpan: 4 },
      { id: "tags", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "categories", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "traffic", visible: true, colSpan: 4, rowSpan: 1 },
      { id: "stack", visible: true, colSpan: 4, rowSpan: 1 },
    ],
    articleOverrides: {},
  },
  editorial: {
    version: 1,
    preset: "editorial",
    surfaceStyle: "soft",
    blocks: [
      { id: "hero", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "latest", visible: true, colSpan: 7, rowSpan: 1 },
      { id: "kpi", visible: true, colSpan: 5, rowSpan: 1 },
      { id: "threads", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "cadence", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "posts", visible: true, colSpan: 9, rowSpan: 4 },
      { id: "author", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "tags", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "categories", visible: false, colSpan: 3, rowSpan: 1 },
      { id: "traffic", visible: true, colSpan: 3, rowSpan: 1 },
      { id: "stack", visible: false, colSpan: 3, rowSpan: 1 },
    ],
    articleOverrides: {},
  },
  minimal: {
    version: 1,
    preset: "minimal",
    surfaceStyle: "soft",
    blocks: [
      { id: "hero", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "kpi", visible: true, colSpan: 6, rowSpan: 1 },
      { id: "threads", visible: true, colSpan: 6, rowSpan: 1 },
      { id: "cadence", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "latest", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "posts", visible: true, colSpan: 12, rowSpan: 1 },
      { id: "author", visible: true, colSpan: 6, rowSpan: 1 },
      { id: "tags", visible: true, colSpan: 6, rowSpan: 1 },
      { id: "categories", visible: false, colSpan: 4, rowSpan: 1 },
      { id: "traffic", visible: false, colSpan: 4, rowSpan: 1 },
      { id: "stack", visible: false, colSpan: 4, rowSpan: 1 },
    ],
    articleOverrides: {},
  },
};

export function getPresetHomeLayout(preset: HomeLayoutPresetId = "classic"): HomeLayoutConfig {
  return cloneHomeLayout(HOME_LAYOUT_PRESETS[preset] || HOME_LAYOUT_PRESETS.classic);
}

function getUtf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).length;
  }
  return value.length * 3;
}

export type HomeLayoutValidationResult =
  | { ok: true; layout: HomeLayoutConfig; warnings: string[] }
  | { ok: false; error: string };

export function validateHomeLayoutJson(raw: string): HomeLayoutValidationResult {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    return { ok: false, error: "布局配置为空" };
  }
  if (getUtf8ByteLength(trimmed) > HOME_LAYOUT_MAX_BYTES) {
    return { ok: false, error: `布局配置超出 ${HOME_LAYOUT_MAX_BYTES} 字节上限` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "不是合法的 JSON 格式" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "根节点必须是 JSON 对象" };
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== HOME_LAYOUT_SCHEMA_VERSION) {
    return { ok: false, error: `仅支持 Schema v${HOME_LAYOUT_SCHEMA_VERSION}` };
  }

  const warnings: string[] = [];
  const rawPreset = typeof record.preset === "string" ? record.preset : "bento";
  const preset: HomeLayoutPresetId = VALID_PRESET_SET.has(rawPreset)
    ? (rawPreset as HomeLayoutPresetId)
    : "bento";
  if (rawPreset && !VALID_PRESET_SET.has(rawPreset)) {
    warnings.push(`未知预设 "${rawPreset}"，已回退为 bento`);
  }

  const rawSurface = typeof record.surfaceStyle === "string" ? record.surfaceStyle : HOME_LAYOUT_PRESETS[preset].surfaceStyle;
  const surfaceStyle: HomeSurfaceStyle = VALID_SURFACE_SET.has(rawSurface)
    ? (rawSurface as HomeSurfaceStyle)
    : HOME_LAYOUT_PRESETS[preset].surfaceStyle;

  if (!Array.isArray(record.blocks)) {
    return { ok: false, error: "blocks 字段必须是数组" };
  }

  const baseMap = new Map(HOME_LAYOUT_PRESETS[preset].blocks.map((block) => [block.id, block]));
  const seen = new Set<HomeBlockId>();
  const blocks: HomeBlockConfig[] = [];

  for (const item of record.blocks) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id : "";
    if (!VALID_BLOCK_SET.has(id)) {
      warnings.push(`已忽略未知模块 "${id || "(empty)"}"`);
      continue;
    }
    const blockId = id as HomeBlockId;
    if (seen.has(blockId)) continue;
    seen.add(blockId);
    const meta = HOME_BLOCK_META[blockId];
    const fallback = baseMap.get(blockId) || { id: blockId, visible: true, colSpan: 6, rowSpan: 1 };
    blocks.push({
      id: blockId,
      visible: typeof entry.visible === "boolean" ? entry.visible : fallback.visible,
      colSpan: clampInt(entry.colSpan, meta.minColSpan, meta.maxColSpan, fallback.colSpan),
      rowSpan: clampInt(entry.rowSpan, 1, 6, fallback.rowSpan),
    });
  }

  for (const fallbackBlock of HOME_LAYOUT_PRESETS[preset].blocks) {
    if (!seen.has(fallbackBlock.id)) {
      blocks.push({ ...fallbackBlock });
      warnings.push(`已补全缺失模块 "${fallbackBlock.id}"`);
    }
  }

  const articleOverrides: Record<string, HomeArticleOverride> = {};
  if (record.articleOverrides && typeof record.articleOverrides === "object" && !Array.isArray(record.articleOverrides)) {
    let count = 0;
    for (const [slug, value] of Object.entries(record.articleOverrides as Record<string, unknown>)) {
      if (count >= HOME_LAYOUT_MAX_ARTICLE_OVERRIDES) {
        warnings.push(`文章覆盖超出 ${HOME_LAYOUT_MAX_ARTICLE_OVERRIDES} 条上限，已截断`);
        break;
      }
      if (!isSafeHomeLayoutSlug(slug)) {
        warnings.push(`已忽略非法文章 slug "${slug}"`);
        continue;
      }
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const ov = value as Record<string, unknown>;
      const normalized: HomeArticleOverride = {};
      if (ov.colSpan !== undefined) {
        normalized.colSpan = clampInt(ov.colSpan, 4, 12, 6);
      }
      if (ov.height !== undefined) {
        normalized.height = clampInt(ov.height, 156, 420, 220);
      }
      if (ov.order !== undefined) {
        normalized.order = clampInt(ov.order, 0, 999, 0);
      }
      if (Object.keys(normalized).length > 0) {
        articleOverrides[slug] = normalized;
        count += 1;
      }
    }
  }

  return {
    ok: true,
    layout: {
      version: HOME_LAYOUT_SCHEMA_VERSION,
      preset,
      surfaceStyle,
      blocks,
      articleOverrides,
    },
    warnings,
  };
}

export function serializeHomeLayout(layout: HomeLayoutConfig): string {
  return JSON.stringify(layout);
}

export function getHomeLayoutByteLength(layout: HomeLayoutConfig): number {
  return getUtf8ByteLength(serializeHomeLayout(layout));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLength));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeHomeLayoutShareCode(layout: HomeLayoutConfig): string {
  const json = serializeHomeLayout(layout);
  const bytes = new TextEncoder().encode(json);
  return `${HOME_LAYOUT_SHARE_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function decodeHomeLayoutShareCode(input: string): HomeLayoutValidationResult {
  const trimmed = (input || "").trim();
  if (!trimmed) {
    return { ok: false, error: "请输入分享码或 JSON" };
  }
  if (trimmed.length > HOME_LAYOUT_MAX_BYTES * 2) {
    return { ok: false, error: "分享码长度超出安全上限" };
  }
  if (trimmed.startsWith("{")) {
    return validateHomeLayoutJson(trimmed);
  }
  if (!trimmed.startsWith(HOME_LAYOUT_SHARE_PREFIX)) {
    return { ok: false, error: `分享码必须以 "${HOME_LAYOUT_SHARE_PREFIX}" 开头或为 JSON 对象` };
  }
  try {
    const payload = trimmed.slice(HOME_LAYOUT_SHARE_PREFIX.length);
    const bytes = base64UrlToBytes(payload);
    const json = new TextDecoder().decode(bytes);
    return validateHomeLayoutJson(json);
  } catch {
    return { ok: false, error: "分享码解码失败，请检查是否完整粘贴" };
  }
}

export function readVisitorHomeLayout(): HomeLayoutConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HOME_LAYOUT_STORAGE_KEY);
    if (!raw) return null;
    const checked = validateHomeLayoutJson(raw);
    return checked.ok ? checked.layout : null;
  } catch {
    return null;
  }
}

export function writeVisitorHomeLayout(layout: HomeLayoutConfig): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(HOME_LAYOUT_STORAGE_KEY, serializeHomeLayout(layout));
    return true;
  } catch {
    return false;
  }
}

export function clearVisitorHomeLayout(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(HOME_LAYOUT_STORAGE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export function resolveSiteHomeLayout(siteLayoutJson?: string): HomeLayoutConfig {
  if (siteLayoutJson && siteLayoutJson.trim()) {
    const checked = validateHomeLayoutJson(siteLayoutJson);
    if (checked.ok) return checked.layout;
  }
  return getPresetHomeLayout("classic");
}

export function resolveEffectiveHomeLayout(
  siteLayoutJson: string | undefined,
  visitorLayout: HomeLayoutConfig | null,
  visitorDiyEnabled = true,
): { layout: HomeLayoutConfig; source: "visitor" | "site" | "default" } {
  if (visitorDiyEnabled && visitorLayout) {
    return { layout: cloneHomeLayout(visitorLayout), source: "visitor" };
  }
  if (siteLayoutJson && siteLayoutJson.trim()) {
    const checked = validateHomeLayoutJson(siteLayoutJson);
    if (checked.ok) {
      return { layout: checked.layout, source: "site" };
    }
  }
  return { layout: getPresetHomeLayout("classic"), source: "default" };
}

export function hasCustomLayoutOverrides(layout: HomeLayoutConfig): boolean {
  const preset = HOME_LAYOUT_PRESETS[layout.preset];
  if (!preset) return true;
  return serializeHomeLayout(layout) !== serializeHomeLayout(preset);
}
