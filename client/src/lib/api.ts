/// <reference types="vite/client" />
import type { LinkGraphNode, LinkGraphPayload, RevisionDiff } from "@monolith/seo-core";
export type { LinkGraphNode, LinkGraphPayload };
// 当本地开发时，VITE_API_URL 未设，默认利用 vite.config.ts 的 proxy (即 "");
// 线上构建时可通过设置 .env 的 VITE_API_URL 指向真实部署的 worker url 
const API_BASE = import.meta.env.VITE_API_URL || "";

type PublicCacheEntry<T> = {
  expiresAt: number;
  value: T;
};

const publicCache = new Map<string, PublicCacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

async function fetchJsonWithCache<T>(path: string, ttlMs: number): Promise<T> {
  const now = Date.now();
  const cached = publicCache.get(path) as PublicCacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const inflight = inflightRequests.get(path) as Promise<T> | undefined;
  if (inflight) {
    return inflight;
  }

  const request = fetch(`${API_BASE}${path}`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Request failed: ${path}`);
      }
      const value = await res.json() as T;
      publicCache.set(path, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      inflightRequests.delete(path);
    });

  inflightRequests.set(path, request);
  return request;
}

/* ── 类型 ──────────────────────────────────── */
export type PostMeta = {
  id: number;
  slug: string;
  title: string;
  excerpt: string | null;
  coverColor: string | null;
  coverImage: string | null;
  cardWidth: number;
  cardHeight: number;
  createdAt: string;
  tags: string[];
  pinned: boolean;
  publishAt: string | null;
  seriesSlug: string | null;
  category: string;
  hasPassword?: boolean;
};

export type Post = PostMeta & {
  content: string;
  published: boolean;
  listed: boolean;
  updatedAt: string;
  viewCount: number;
  seriesOrder: number;
  /** 后台编辑接口返回：单篇锁之外的标签 / 分类 / 系列锁（仅 kind/key，无哈希） */
  inheritedLocks?: LockInfo[];
};

export type LockInfo = {
  kind: "post" | "tag" | "category" | "series";
  key: string;
};

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class LockedPostError extends ApiError {
  locks: LockInfo[];

  constructor(message: string, details: { locks?: LockInfo[] } | null) {
    super(message, 401, "post_locked", details);
    this.name = "LockedPostError";
    this.locks = Array.isArray(details?.locks) ? details.locks : [];
  }
}

async function toApiError(res: Response, fallback: string): Promise<ApiError> {
  const data = await res.json().catch(() => null) as { error?: string; message?: string; code?: string; locks?: LockInfo[] } | null;
  const message = data?.message || data?.error || fallback;
  if (res.status === 401 && data?.code === "post_locked") {
    return new LockedPostError(message, data);
  }
  return new ApiError(message, res.status, data?.code, data);
}

export type FriendLinkStatus = "pending" | "approved" | "rejected";
export type FriendLinkSource = "manual" | "submission" | "imported";

export type FriendLink = {
  id: number;
  name: string;
  url: string;
  description: string;
  avatarUrl: string;
  ownerName?: string;
  ownerEmail?: string;
  status?: FriendLinkStatus;
  source?: FriendLinkSource;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
  reviewedAt?: string | null;
  feedUrl?: string;
  feedEnabled?: boolean;
  feedLastFetchedAt?: string | null;
  feedLastError?: string;
};

export type FriendFeedItem = {
  id: number;
  friendId: number;
  friendName: string;
  friendUrl: string;
  friendAvatarUrl: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
};

export type FriendLinkInput = {
  name: string;
  url: string;
  description?: string;
  avatarUrl?: string;
  ownerName?: string;
  ownerEmail?: string;
  status?: FriendLinkStatus;
  sortOrder?: number;
  feedUrl?: string;
  feedEnabled?: boolean;
};

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json() as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

/* ── 公开 API ──────────────────────────────── */
export async function fetchPosts(): Promise<PostMeta[]> {
  return fetchJsonWithCache<PostMeta[]>("/api/posts", 60_000);
}

export async function fetchLinkGraph(): Promise<LinkGraphPayload> {
  return fetchJsonWithCache<LinkGraphPayload>("/api/graph", 60_000);
}

/* ── 碎碎念（/notes · /now） ───────────────── */
export type NoteItem = {
  id: number;
  content: string;
  mediaUrls: string[];
  linkUrl: string;
  linkTitle: string;
  tags: string[];
  pinned: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

export type NotesListResponse = {
  items: NoteItem[];
  hasMore: boolean;
  nextBeforeId: number | null;
};

export type NoteMutationInput = {
  content?: string;
  mediaUrls?: string[];
  linkUrl?: string;
  linkTitle?: string;
  tags?: string[];
  pinned?: boolean;
  published?: boolean;
};

export async function fetchNotes(limit = 20, beforeId?: number): Promise<NotesListResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (beforeId !== undefined) params.set("before", String(beforeId));
  const res = await fetch(`${API_BASE}/api/notes?${params.toString()}`);
  if (!res.ok) throw await toApiError(res, "碎碎念加载失败");
  return (await res.json()) as NotesListResponse;
}

export async function fetchAdminNotes(limit = 50, beforeId?: number): Promise<NotesListResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (beforeId !== undefined) params.set("before", String(beforeId));
  const res = await fetch(`${API_BASE}/api/admin/notes?${params.toString()}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "碎碎念加载失败");
  return (await res.json()) as NotesListResponse;
}

export async function createAdminNote(input: NoteMutationInput & { content: string }): Promise<NoteItem> {
  const res = await fetch(`${API_BASE}/api/admin/notes`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await toApiError(res, "发布碎碎念失败");
  return (await res.json()) as NoteItem;
}

export async function updateAdminNote(id: number, input: NoteMutationInput): Promise<NoteItem> {
  const res = await fetch(`${API_BASE}/api/admin/notes/${id}`, {
    method: "PUT",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await toApiError(res, "更新碎碎念失败");
  return (await res.json()) as NoteItem;
}

export async function deleteAdminNote(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/notes/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "删除碎碎念失败");
}

export async function fetchPost(slug: string, options?: { unlockToken?: string }): Promise<Post> {
  const headers: HeadersInit = {};
  if (options?.unlockToken) headers.Authorization = `Bearer ${options.unlockToken}`;

  const res = await fetch(`${API_BASE}/api/posts/${slug}`, {
    headers,
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!res.ok) throw await toApiError(res, "文章未找到");
  return res.json();
}

/* ── 修订历史（公开）── 列表不含旧正文；选定某版后才取它与当前正文的段落对比 ── */

export type RevisionSummary = {
  id: number;
  createdAt: string;
  title: string;
  chars: number;
  /** 相对更早一份快照的净增删字数；最早一份为 null */
  delta: number | null;
};

export type RevisionList = {
  current: { updatedAt: string; chars: number };
  /** 当前正文相对最新一份快照的净增删 */
  currentDelta: number | null;
  /** 当前正文是否与最新一份快照逐字相同。净字数为 0 不代表一致（等长改写） */
  currentMatchesLatest: boolean;
  versions: RevisionSummary[];
};

export type RevisionDetail = {
  id: number;
  createdAt: string;
  title: string;
  diff: RevisionDiff;
};

export async function fetchPostRevisions(slug: string): Promise<RevisionList> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/revisions`, {
    credentials: "same-origin",
  });
  if (!res.ok) throw await toApiError(res, "获取修订历史失败");
  return res.json();
}

export async function fetchPostRevisionDiff(slug: string, revisionId: number): Promise<RevisionDetail> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/revisions/${revisionId}`, {
    credentials: "same-origin",
  });
  if (!res.ok) throw await toApiError(res, "获取修订内容失败");
  return res.json();
}

export type UnlockResult = {
  ok: boolean;  fullyUnlocked: boolean;
  remaining: number;
  expiresAt: string;
};

/** 提交访问密码；成功后后端写入 HttpOnly cookie，后续 fetch 自动携带。 */
export async function unlockPost(slug: string, password: string): Promise<UnlockResult> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/unlock`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw await toApiError(res, "密码错误");
  return res.json();
}

export type ContentLockKind = "post" | "tag" | "category" | "series";

export type ContentLock = {
  kind: ContentLockKind;
  name: string;
  createdAt: string;
  updatedAt: string;
  hasPassword: boolean;
};

export async function fetchContentLocks(): Promise<ContentLock[]> {
  const res = await fetch(`${API_BASE}/api/admin/locks`, { headers: authHeaders() });
  if (!res.ok) throw await toApiError(res, "获取访问控制列表失败");
  return res.json();
}

export async function setContentLock(
  kind: ContentLockKind,
  name: string,
  password: string | null
): Promise<{ success: boolean; locked: boolean }> {
  const res = await fetch(`${API_BASE}/api/admin/locks`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ kind, name, password }),
  });
  if (!res.ok) throw await toApiError(res, "保存访问控制失败");
  return res.json();
}

export async function fetchTags(): Promise<{ id: number; name: string }[]> {
  const res = await fetch(`${API_BASE}/api/tags`);
  if (!res.ok) throw new Error("获取标签失败");
  return res.json();
}

export async function fetchFriends(): Promise<FriendLink[]> {
  return fetchJsonWithCache<FriendLink[]>("/api/friends", 60_000);
}

export async function fetchFriendFeed(): Promise<{ items: FriendFeedItem[] }> {
  return fetchJsonWithCache<{ items: FriendFeedItem[] }>("/api/friends/feed", 60_000);
}

export async function applyFriendLink(data: FriendLinkInput): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/api/friends/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(await readError(res, "提交失败"));
  return res.json();
}

export type CategoryInfo = { name: string; count: number };

export async function fetchCategories(): Promise<CategoryInfo[]> {
  try {
    return await fetchJsonWithCache<CategoryInfo[]>("/api/categories", 60_000);
  } catch {
    return [];
  }
}

export type SeriesPost = { slug: string; title: string; seriesOrder: number };

export async function fetchSeriesPosts(seriesSlug: string): Promise<SeriesPost[]> {
  const res = await fetch(`${API_BASE}/api/series/${seriesSlug}`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!res.ok) throw await toApiError(res, "获取系列失败");
  return res.json();
}

export async function unlockSeries(seriesSlug: string, password: string): Promise<UnlockResult> {
  const res = await fetch(`${API_BASE}/api/series/${seriesSlug}/unlock`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw await toApiError(res, "密码错误");
  return res.json();
}

export async function fetchReactions(slug: string): Promise<Record<string, number>> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/reactions`);
  if (!res.ok) return {};
  return res.json();
}

export async function toggleReaction(slug: string, type: string): Promise<{ action: string; reactions: Record<string, number> }> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/reactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type }),
  });
  return res.json();
}

/* ── 独立页面导航 ────────────────────────────── */
export type NavPage = {
  slug: string;
  title: string;
  showInNav: boolean;
  sortOrder: number;
};

export async function fetchNavPages(): Promise<NavPage[]> {
  try {
    const all = await fetchJsonWithCache<NavPage[]>("/api/pages", 60_000);
    return all.filter((p) => p.showInNav);
  } catch {
    return [];
  }
}

/* ── 认证 ──────────────────────────────────── */
export function getToken(): string | null {
  return localStorage.getItem("monolith_token");
}

export function setToken(token: string) {
  localStorage.setItem("monolith_token", token);
}

export function clearToken() {
  localStorage.removeItem("monolith_token");
}

function authHeaders(): HeadersInit {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchPublicSettings(): Promise<Record<string, string>> {
  const res = await fetch(`${API_BASE}/api/settings/public`, { cache: "no-store" });
  if (!res.ok) throw new Error("设置加载失败");
  return res.json();
}

export async function login(password: string, turnstileToken?: string): Promise<string> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(turnstileToken ? { password, turnstile_token: turnstileToken } : { password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null) as { error?: string; code?: string } | null;
    const error = new Error(data?.error || "密码错误，请重试") as Error & { code?: string };
    error.code = data?.code;
    throw error;
  }
  const data = await res.json();
  setToken(data.token);
  return data.token;
}

export async function checkAuth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      cache: "no-store",
      headers: authHeaders(),
    });
    const data = await res.json();
    return data.authenticated;
  } catch {
    return false;
  }
}

/* ── 管理 API ──────────────────────────────── */
export async function fetchAdminPosts(): Promise<Post[]> {
  const res = await fetch(`${API_BASE}/api/admin/posts`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取文章列表失败");
  return res.json();
}

export async function fetchAdminPost(slug: string): Promise<Post> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!res.ok) throw await toApiError(res, "文章未找到");
  return res.json();
}

export async function createPost(data: {
  slug: string;
  title: string;
  content: string;
  excerpt?: string;
  coverColor?: string;
  coverImage?: string;
  cardWidth?: number;
  cardHeight?: number;
  published?: boolean;
  listed?: boolean;
  tags?: string[];
  pinned?: boolean;
  publishAt?: string | null;
  seriesSlug?: string | null;
  seriesOrder?: number;
  category?: string;
  password?: string | null;
}): Promise<Post> {
  const res = await fetch(`${API_BASE}/api/admin/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw await toApiError(res, "创建文章失败");
  return res.json();
}

export async function updatePost(
  slug: string,
  data: Partial<Post & { tags: string[]; saveVersion?: boolean; password?: string | null }>
): Promise<Post> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw await toApiError(res, "更新文章失败");
  return res.json();
}

export async function deletePost(slug: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("删除失败");
}

export async function batchOperatePosts(slugs: string[], action: "publish" | "unpublish" | "delete"): Promise<{ count: number }> {
  const res = await fetch(`${API_BASE}/api/admin/posts/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ slugs, action }),
  });
  if (!res.ok) throw new Error("批量操作失败");
  return res.json();
}

export type PostVersion = {
  id: number;
  postId: number;
  title: string;
  content: string;
  excerpt: string | null;
  createdAt: string;
};

export async function fetchPostVersions(slug: string): Promise<PostVersion[]> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}/versions`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取版本失败");
  return res.json();
}

export async function restorePostVersion(slug: string, versionId: number): Promise<{ success: boolean; post: Post }> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}/versions/${versionId}/restore`, { 
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || "恢复版本失败");
  }
  return res.json();
}

export async function uploadImage(
  file: File,
  options?: { folder?: "og"; slug?: string },
): Promise<{ url: string; key?: string }> {
  const formData = new FormData();
  formData.append("file", file);
  if (options?.folder) formData.append("folder", options.folder);
  if (options?.slug) formData.append("slug", options.slug);
  const res = await fetch(`${API_BASE}/api/admin/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) throw new Error("上传失败");
  return res.json();
}

export async function fetchOgAutoUploadStatus(): Promise<{ autoUploadSupported: boolean }> {
  const res = await fetch(`${API_BASE}/api/admin/og/status`, {
    headers: authHeaders(),
  });
  if (!res.ok) return { autoUploadSupported: false };
  return res.json();
}

export async function rebuildLinkGraphIndex(): Promise<{ indexedPosts: number; totalEdges: number }> {
  const res = await fetch(`${API_BASE}/api/admin/graph/rebuild`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "重建双向链接索引失败");
  return res.json();
}

/* ── 阅读统计 ──────────────────────────────── */
export type ViewStats = {
  totalViews: number;
  topPosts: { slug: string; title: string; viewCount: number }[];
};

export async function fetchViewStats(): Promise<ViewStats> {
  const res = await fetch(`${API_BASE}/api/admin/stats`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取统计数据失败");
  return res.json();
}

export type AnalyticsTone = "good" | "warning" | "danger" | "neutral";

export type AnalyticsInsight = {
  id: string;
  tone: AnalyticsTone;
  title: string;
  description: string;
  action: string;
  metric?: string;
  path?: string;
};

export type AnalyticsKpi = {
  key: string;
  label: string;
  value: number;
  unit?: string;
  change: number;
  changePercent: number | null;
  interpretation: string;
};

export type AnalyticsTrendPoint = {
  date: string;
  count: number;
  previousCount: number;
  change: number;
  isPeak: boolean;
  isAnomaly: boolean;
};

export type AnalyticsShareItem = {
  name: string;
  count: number;
  share: number;
  meaning: string;
};

export type ContentSuggestion = {
  id: string;
  priority: "high" | "medium" | "low";
  title: string;
  reason: string;
  action: string;
  path?: string;
  metric?: string;
};

export type AnalyticsPageFilter = {
  key: "all" | "posts" | "pages" | "search" | "other";
  label: string;
  count: number;
  share: number;
  description: string;
};

export type ContentLifecycleItem = {
  path: string;
  title: string;
  count: number;
  ageDays: number | null;
  change?: number;
  stage: "new" | "growing" | "evergreen" | "declining";
  action: string;
};

export type SearchAnalytics = {
  status: "tracked" | "not_configured" | "empty";
  totalSearches: number;
  zeroResultRate: number;
  topQueries: { query: string; count: number; avgResults: number }[];
  zeroResultQueries: { query: string; count: number }[];
  suggestions: ContentSuggestion[];
};

export type OperationalReport = {
  title: string;
  summary: string;
  highlights: string[];
  nextActions: string[];
  markdown: string;
};

export type AnalyticsDerived = {
  period: {
    days: number;
    total: number;
    previousTotal: number;
    change: number;
    changePercent: number | null;
    average: number;
    previousAverage: number;
  };
  kpis: AnalyticsKpi[];
  trend: AnalyticsTrendPoint[];
  anomalies: AnalyticsInsight[];
  topRisingPages: { path: string; count: number; previousCount: number; change: number; changePercent: number | null }[];
  concentration: {
    topPageShare: number;
    topRefererShare: number;
    topDeviceShare: number;
    label: "healthy" | "watch" | "concentrated";
    explanation: string;
  };
  shares: {
    devices: AnalyticsShareItem[];
    referers: AnalyticsShareItem[];
    countries: AnalyticsShareItem[];
  };
  quality: {
    score: number;
    label: string;
    avgDuration?: number;
    bounceRate?: number;
    pagesPerVisitor?: number;
  };
  pageFilters: AnalyticsPageFilter[];
  contentLifecycle: {
    newPosts: ContentLifecycleItem[];
    growing: ContentLifecycleItem[];
    evergreen: ContentLifecycleItem[];
    declining: ContentLifecycleItem[];
  };
  search: SearchAnalytics;
  report: OperationalReport;
  insights: AnalyticsInsight[];
  contentSuggestions: ContentSuggestion[];
};

export type AnalyticsData = {
  visitsByDay: { date: string; count: number }[];
  topCountries: { country: string; count: number }[];
  topReferers: { referer: string; count: number }[];
  deviceBreakdown: { device: string; count: number }[];
  topPages: { path: string; count: number }[];
  derived: AnalyticsDerived;
};

export async function fetchAnalytics(days = 7): Promise<AnalyticsData> {
  const res = await fetch(`${API_BASE}/api/admin/analytics?days=${days}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取分析数据失败");
  return res.json();
}

/* ── AE 增强分析（CF 专属，仅在 D1 后端可用） ────────── */
export type AEAnalyticsData = {
  visitsByDay: { date: string; count: number; uv: number }[];
  topCountries: { country: string; count: number }[];
  topReferers: { referer: string; count: number }[];
  deviceBreakdown: { device: string; count: number }[];
  browserBreakdown: { browser: string; count: number }[];
  osBreakdown: { os: string; count: number }[];
  topPages: { path: string; count: number }[];
  topScreens: { screen: string; count: number }[];
  topLanguages: { language: string; count: number }[];
  totalVisits: number;
  uniqueVisitors: number;
  avgDuration: number;
  hourlyHeatmap: { dow: number; hour: number; count: number }[];
  durationBuckets: { bucket: string; count: number }[];
  entryPages: { path: string; count: number }[];
  exitPages: { path: string; count: number }[];
  visitorTypes: { type: "new" | "returning"; count: number }[];
  bounceRate: number;
  pagesPerVisitor: number;
  topReferersFull: { referer: string; count: number }[];
  derived: AnalyticsDerived;
};

export type AEAnalyticsError = {
  /** 501 = 非 CF 部署；503 = 缺 token；502 = AE SQL 失败 */
  status: number;
  message: string;
};

export async function fetchAEAnalytics(days = 7): Promise<AEAnalyticsData> {
  const res = await fetch(`${API_BASE}/api/admin/analytics/ae?days=${days}`, {
    headers: authHeaders(),
  });
  if (!res.ok) {
    let message = `AE 分析数据加载失败 (${res.status})`;
    try {
      const body = await res.json() as { error?: string };
      if (body.error) message = body.error;
    } catch { /* ignore */ }
    const err: AEAnalyticsError = { status: res.status, message };
    throw err;
  }
  return res.json();
}

/* ── 评论 ──────────────────────────────────── */
export type CommentData = {
  id: number;
  postId: number;
  authorName: string;
  content: string;
  approved: boolean;
  parentId: number | null;
  isAdmin?: boolean;
  createdAt: string;
};

export type AdminComment = CommentData & {
  authorEmail: string;
  postSlug: string;
  postTitle: string;
};

export type GuestbookMessage = {
  id: number;
  authorName: string;
  authorEmail?: string;
  content: string;
  approved: boolean;
  createdAt: string;
};

export type GuestbookPage = {
  items: GuestbookMessage[];
  nextCursor: number | null;
};

export async function fetchComments(slug: string): Promise<CommentData[]> {
  const res = await fetch(`${API_BASE}/api/posts/${slug}/comments`);
  if (!res.ok) throw new Error("获取评论失败");
  return res.json();
}

export async function submitComment(slug: string, data: {
  authorName: string;
  authorEmail?: string;
  content: string;
  parentId?: number;
  _hp?: string;
}): Promise<{ success: boolean; message?: string; error?: string; comment?: CommentData }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/api/posts/${slug}/comments`, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function fetchGuestbookMessages(before?: number): Promise<GuestbookPage> {
  const query = before ? `?before=${before}` : "";
  return fetchJsonWithCache<GuestbookPage>(`/api/guestbook${query}`, 60_000);
}

export async function submitGuestbookMessage(data: {
  authorName: string;
  authorEmail?: string;
  content: string;
  _hp?: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  const res = await fetch(`${API_BASE}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function fetchAdminComments(): Promise<AdminComment[]> {
  const res = await fetch(`${API_BASE}/api/admin/comments`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取评论失败");
  return res.json();
}

export async function fetchAdminGuestbookMessages(before?: number): Promise<GuestbookPage> {
  const query = before ? `?before=${before}` : "";
  const res = await fetch(`${API_BASE}/api/admin/guestbook${query}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取留言失败");
  return res.json();
}

export async function fetchAdminFriends(): Promise<FriendLink[]> {
  const res = await fetch(`${API_BASE}/api/admin/friends`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "获取友链失败"));
  return res.json();
}

export async function createAdminFriend(data: FriendLinkInput): Promise<FriendLink> {
  const res = await fetch(`${API_BASE}/api/admin/friends`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(await readError(res, "创建友链失败"));
  return res.json();
}

export async function updateAdminFriend(id: number, data: Partial<FriendLinkInput>): Promise<FriendLink> {
  const res = await fetch(`${API_BASE}/api/admin/friends/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(await readError(res, "更新友链失败"));
  return res.json();
}

export async function approveFriend(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/friends/${id}/approve`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "审核失败"));
}

export async function refreshFriendFeed(id: number): Promise<{ status: string; added: number; error?: string }> {
  const res = await fetch(`${API_BASE}/api/admin/friends/${id}/refresh-feed`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "刷新订阅源失败"));
  return res.json();
}

export async function refreshAllFriendFeeds(): Promise<{ results: Array<{ friendId: number; name: string; status: string; added: number; error?: string }> }> {
  const res = await fetch(`${API_BASE}/api/admin/friends/refresh-feeds`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "批量刷新订阅源失败"));
  return res.json();
}

export async function rejectFriend(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/friends/${id}/reject`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "拒绝失败"));
}

export async function deleteFriend(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/friends/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "删除失败"));
}

export async function importSocialFriendLinks(): Promise<{ imported: number }> {
  const res = await fetch(`${API_BASE}/api/admin/friends/import-social-links`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "导入失败"));
  return res.json();
}

export async function approveComment(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/comments/${id}/approve`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("审核失败");
}

export async function replyToComment(id: number, data: { authorName?: string; content: string }): Promise<CommentData> {
  const res = await fetch(`${API_BASE}/api/admin/comments/${id}/replies`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(data) });
  if (!res.ok) throw new Error(await readError(res, "回复失败"));
  return res.json();
}

export async function deleteComment(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/comments/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("删除失败");
}

export async function approveGuestbookMessage(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/guestbook/${id}/approve`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "审核失败"));
}

export async function deleteGuestbookMessage(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/guestbook/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await readError(res, "删除失败"));
}

/* ── 媒体管理 ──────────────────────────────── */
export type MediaItem = {
  key: string;
  name: string;
  url: string;
  size: number;
  uploaded: string;
};

export async function fetchMedia(): Promise<MediaItem[]> {
  const res = await fetch(`${API_BASE}/api/admin/media`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("获取媒体列表失败");
  return res.json();
}

export async function deleteMedia(key: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/media/${key}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("删除失败");
}

/* ── 外链图片转本地 ────────────────────────── */
export type LocalizeResult = {
  replaced: number;
  failed: number;
  total: number;
  errors?: string[];
  message?: string;
};

export type LocalizeAllResult = {
  totalReplaced: number;
  totalFailed: number;
  posts: { slug: string; title: string; replaced: number; failed: number }[];
};

export async function localizePostImages(slug: string): Promise<LocalizeResult> {
  const res = await fetch(`${API_BASE}/api/admin/posts/${slug}/localize-images`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("外链转本地失败");
  return res.json();
}

export async function localizeAllImages(): Promise<LocalizeAllResult> {
  const res = await fetch(`${API_BASE}/api/admin/localize-all-images`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("批量外链转本地失败");
  return res.json();
}

/* ── 转存图床（imgbed）───────────────────────── */

export type ImgbedTransferTypes = {
  /** 转存图片（默认 true） */
  image?: boolean;
  /** 转存视频（默认 false，需显式勾选） */
  video?: boolean;
};

export type ImgbedTransferResult = {
  totalTransferred: number;
  totalFailed: number;
  posts: { slug: string; title: string; transferred: number; failed: number }[];
  errors?: string[];
};

async function postImgbedTransfer(path: string, body: unknown): Promise<ImgbedTransferResult> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res, "转存图床失败"));
  return res.json();
}

/** 本地存量媒体（R2/S3）转存图床 */
export function transferLocalToImgbed(payload: {
  scope: "post" | "all";
  slug?: string;
  types?: ImgbedTransferTypes;
}): Promise<ImgbedTransferResult> {
  return postImgbedTransfer("/api/admin/imgbed/transfer-local", payload);
}

/** 非图床外链直传图床（不落 R2/S3） */
export function transferExternalToImgbed(payload: {
  scope: "post" | "all";
  slug?: string;
  types?: ImgbedTransferTypes;
}): Promise<ImgbedTransferResult> {
  return postImgbedTransfer("/api/admin/imgbed/transfer-external", payload);
}

/** 媒体库单（多）文件转存图床：重写引用指定文件的文章 */
export function transferKeysToImgbed(payload: {
  keys: string[];
  types?: ImgbedTransferTypes;
}): Promise<ImgbedTransferResult> {
  return postImgbedTransfer("/api/admin/imgbed/transfer-keys", payload);
}

/* ── Halo 迁移导入 ─────────────────────────── */
export type HaloPreview = {
  success: boolean;
  preview: { postCount: number; tagCount: number; categoryCount: number; commentCount: number };
  postTitles: { title: string; slug: string }[];
  tagNames: string[];
};

export async function previewHaloImport(data: any): Promise<HaloPreview> {
  const res = await fetch(`${API_BASE}/api/admin/import/halo/preview`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Halo 数据解析失败");
  return res.json();
}

export async function importHaloData(data: any, mode: "merge" | "overwrite" = "merge"): Promise<{ success: boolean; imported: any; mode: string }> {
  const res = await fetch(`${API_BASE}/api/admin/import/halo`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ data, mode }),
  });
  if (!res.ok) throw new Error("Halo 数据导入失败");
  return res.json();
}

/* ── 石碑风化报告（P3.1 内容巡检）────────────── */

export type AuditIssueType =
  | "broken_link"
  | "broken_image"
  | "review_link"
  | "stale_post"
  | "missing_excerpt"
  | "missing_image_alt"
  | "broken_wikilink";

export type AuditRun = {
  id: number;
  trigger: "cron" | "manual";
  status: "completed" | "failed";
  totalPosts: number;
  checkedUrls: number;
  brokenCount: number;
  reviewCount: number;
  staleCount: number;
  summaryJson: string;
  startedAt: string;
  finishedAt: string | null;
};

export type AuditIssue = {
  id: number;
  runId: number;
  type: AuditIssueType;
  postSlug: string;
  postTitle: string;
  target: string;
  statusCode: number | null;
  detail: string;
  ignored: boolean;
  createdAt: string;
};

export type AuditDigestConfig = {
  enabled: boolean;
  email: string;
  resendConfigured: boolean;
  webhookConfigured: boolean;
};

export type AuditPayload = {
  runs: AuditRun[];
  current: { run: AuditRun; issues: AuditIssue[] } | null;
  ignoreDomains: string[];
  digestConfig?: AuditDigestConfig;
};

export async function saveAuditDigestConfig(payload: {
  enabled?: boolean;
  email?: string;
}): Promise<{ digestConfig: AuditDigestConfig }> {
  const res = await fetch(`${API_BASE}/api/admin/audit/digest`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await toApiError(res, "保存周报配置失败");
  return res.json();
}

export async function sendTestAuditDigest(): Promise<{
  emailSent: boolean;
  webhookSent: number;
  skippedReason?: string;
}> {
  const res = await fetch(`${API_BASE}/api/admin/audit/digest/test`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "发送测试周报失败");
  return res.json();
}

export async function fetchAdminAudit(runId?: number): Promise<AuditPayload> {
  const query = runId ? `?runId=${encodeURIComponent(String(runId))}` : "";
  const res = await fetch(`${API_BASE}/api/admin/audit${query}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "获取巡检报告失败");
  return res.json();
}

export async function runAdminAudit(staleDays?: number): Promise<{
  run: AuditRun;
  issues: AuditIssue[];
  runs: AuditRun[];
  ignoreDomains: string[];
}> {
  const res = await fetch(`${API_BASE}/api/admin/audit/run`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(staleDays ? { staleDays } : {}),
  });
  if (!res.ok) throw await toApiError(res, "执行巡检失败");
  return res.json();
}

export async function setAuditIssueIgnored(id: number, ignored: boolean): Promise<{ issue: AuditIssue }> {
  const res = await fetch(`${API_BASE}/api/admin/audit/issues/${encodeURIComponent(String(id))}/ignore`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ ignored }),
  });
  if (!res.ok) throw await toApiError(res, "更新忽略状态失败");
  return res.json();
}

export async function saveAuditIgnoreDomains(domains: string[]): Promise<{ ignoreDomains: string[] }> {
  const res = await fetch(`${API_BASE}/api/admin/audit/ignore-domains`, {
    method: "PUT",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ domains }),
  });
  if (!res.ok) throw await toApiError(res, "保存忽略域名失败");
  return res.json();
}

/* ── 邮件订阅与推送（P2.4）──────────────────── */

export type SubscriberStatus = "pending" | "active" | "unsubscribed";

export type SubscriberRecord = {
  id: number;
  email: string;
  status: SubscriberStatus;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  createdAt: string;
};

export type NewsletterDispatch = {
  id: number;
  postId: number;
  postSlug: string;
  postTitle: string;
  sentCount: number;
  failedCount: number;
  sentAt: string;
};

export type EligibleNewsletterPost = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  createdAt: string;
  dispatchedAt: string | null;
  sentCount: number;
};

export type AdminNewsletterPayload = {
  stats: {
    active: number;
    pending: number;
    unsubscribed: number;
    total: number;
    dispatchCount: number;
  };
  subscribers: SubscriberRecord[];
  dispatches: NewsletterDispatch[];
  eligiblePosts: EligibleNewsletterPost[];
  config: {
    newsletterEnabled: boolean;
    turnstileEnabled: boolean;
    turnstileSitekeyConfigured: boolean;
    resendConfigured: boolean;
    resendFrom: string;
  };
};

export async function subscribeNewsletter(payload: {
  email: string;
  turnstile_token?: string;
  website?: string;
}): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/api/newsletter/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await toApiError(res, "订阅请求失败");
  return res.json();
}

export async function confirmNewsletter(token: string): Promise<{ success: boolean; status: "active" }> {
  const res = await fetch(`${API_BASE}/api/newsletter/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw await toApiError(res, "确认链接无效或已失效");
  return res.json();
}

export async function unsubscribeNewsletter(token: string): Promise<{ success: boolean; status: "unsubscribed" }> {
  const res = await fetch(`${API_BASE}/api/newsletter/unsubscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw await toApiError(res, "退订链接无效");
  return res.json();
}

export async function fetchAdminNewsletter(options?: {
  status?: "all" | SubscriberStatus;
  q?: string;
}): Promise<AdminNewsletterPayload> {
  const params = new URLSearchParams();
  if (options?.status && options.status !== "all") params.set("status", options.status);
  if (options?.q?.trim()) params.set("q", options.q.trim());
  const qs = params.toString();
  const res = await fetch(`${API_BASE}/api/admin/newsletter${qs ? `?${qs}` : ""}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "加载邮件订阅数据失败");
  return res.json();
}

export async function updateAdminNewsletterSettings(payload: {
  newsletter_enabled?: boolean;
  newsletter_turnstile_enabled?: boolean;
}): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/api/admin/newsletter/settings`, {
    method: "PUT",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await toApiError(res, "保存订阅配置失败");
  return res.json();
}

export async function deleteAdminSubscriber(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/subscribers/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "删除订阅者失败");
}

export async function sendAdminNewsletter(slug: string, force = false): Promise<{
  ok: true;
  sentCount: number;
  failedCount: number;
  dispatch: NewsletterDispatch | null;
  message?: string;
}> {
  const res = await fetch(`${API_BASE}/api/admin/newsletter/send`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ slug, force }),
  });
  if (!res.ok) throw await toApiError(res, "发送订阅推送失败");
  return res.json();
}

/* ── IndieWeb Webmention（P2.5）──────────────── */

export type WebmentionStatus = "pending" | "approved" | "rejected";
export type WebmentionOutboxStatus = "sent" | "no_endpoint" | "failed";

export type PublicWebmention = {
  id: number;
  sourceUrl: string;
  sourceTitle: string;
  authorName: string;
  excerpt: string;
  createdAt: string;
};

export type AdminWebmention = PublicWebmention & {
  postSlug: string;
  targetUrl: string;
  status: WebmentionStatus;
  verifiedAt: string | null;
};

export type WebmentionOutboxItem = {
  id: number;
  postSlug: string;
  targetUrl: string;
  endpointUrl: string;
  status: WebmentionOutboxStatus;
  httpStatus: number | null;
  detail: string;
  sentAt: string;
};

export type AdminWebmentionsPayload = {
  stats: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
    outboxSent: number;
  };
  items: AdminWebmention[];
  outbox: WebmentionOutboxItem[];
  eligiblePosts: { slug: string; title: string; createdAt: string }[];
  config: {
    webmentionEnabled: boolean;
    outboundEnabled: boolean;
  };
};

export async function fetchPostWebmentions(slug: string): Promise<PublicWebmention[]> {
  const res = await fetch(`${API_BASE}/api/posts/${encodeURIComponent(slug)}/webmentions`);
  if (!res.ok) return [];
  return res.json();
}

export async function fetchAdminWebmentions(status: "all" | WebmentionStatus = "all"): Promise<AdminWebmentionsPayload> {
  const qs = status === "all" ? "" : `?status=${encodeURIComponent(status)}`;
  const res = await fetch(`${API_BASE}/api/admin/webmentions${qs}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "加载 Webmention 数据失败");
  return res.json();
}

export async function updateAdminWebmentionSettings(payload: {
  webmention_enabled?: boolean;
  webmention_outbound_enabled?: boolean;
}): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/api/admin/webmentions/settings`, {
    method: "PUT",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await toApiError(res, "保存 Webmention 配置失败");
  return res.json();
}

export async function approveAdminWebmention(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/webmentions/${encodeURIComponent(String(id))}/approve`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "通过审核失败");
}

export async function rejectAdminWebmention(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/webmentions/${encodeURIComponent(String(id))}/reject`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "拒绝失败");
}

export async function deleteAdminWebmention(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/webmentions/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw await toApiError(res, "删除失败");
}

export async function sendAdminWebmentions(slug: string): Promise<{
  ok: true;
  postSlug: string;
  scanned: number;
  sent: number;
  noEndpoint: number;
  failed: number;
}> {
  const res = await fetch(`${API_BASE}/api/admin/webmentions/send`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ slug }),
  });
  if (!res.ok) throw await toApiError(res, "发送 Webmention 失败");
  return res.json();
}
