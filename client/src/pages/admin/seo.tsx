import { useState, useEffect, useMemo } from "react";
import { Link } from "wouter";
import { fetchAdminPosts, fetchContentLocks, fetchOgAutoUploadStatus, updatePost, uploadImage, getToken, type ContentLock, type Post } from "@/lib/api";
import { generateSteleOgFile } from "@/lib/og-render";
import { Icon } from "@/components/ui/icon";
import { buildOverview, extractKeywords, stripMarkdown, type PostSeoReport, type SeoCheckResult, type SeoOverview, type SiteInfraSignal } from "@/lib/seo-analyzer";
import { buildPageDocument, runAudit, summarizeAudit, type SiteContext } from "@monolith/seo-core";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";

type FilterTab = "all" | "warn" | "poor" | "drafts";

type SeoSettings = {
  site_title: string;
  site_description: string;
  site_tagline: string;
  site_og_image: string;
  rss_enabled: string;
  custom_header: string;
  custom_footer: string;
  robots_extra_rules: string;
  robots_default_block: string;
  sitemap_include_archive: string;
  sitemap_extra_urls: string;
  author_name: string;
  author_avatar: string;
};

type QuickDraft = {
  title: string;
  slug: string;
  excerpt: string;
  tags: string;
  coverImage: string;
};

const defaultSeoSettings: SeoSettings = {
  site_title: "Monolith",
  site_description: "",
  site_tagline: "",
  site_og_image: "",
  rss_enabled: "true",
  custom_header: "",
  custom_footer: "",
  robots_extra_rules: "",
  robots_default_block: "true",
  sitemap_include_archive: "true",
  sitemap_extra_urls: "",
  author_name: "Monolith",
  author_avatar: "",
};

function scoreTone(score: number) {
  if (score >= 90) return "text-foreground bg-foreground/10 border-border/30";
  if (score >= 75) return "text-foreground/78 bg-foreground/[0.06] border-border/20";
  if (score >= 60) return "text-amber-800 bg-amber-500/12 border-amber-600/30 dark:text-amber-300 dark:bg-amber-400/10 dark:border-amber-400/25";
  return "text-red-700 bg-red-500/12 border-red-600/30 dark:text-red-400 dark:bg-red-400/10 dark:border-red-400/25";
}

// GEO 审计维度中文名（seo-core rules.ts 的 dimension 字段）
const GEO_DIMENSION_LABELS: Record<string, string> = {
  structure: "结构",
  citability: "可引用性",
  trust: "可信度",
  freshness: "新鲜度",
  accessibility: "可达性",
};

function ScoreRing({ score, size = 136, stroke = 10, label }: { score: number; size?: number; stroke?: number; label: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (score / 100) * c;
  const strokeColor = score >= 75 ? "stroke-foreground/78" : score >= 60 ? "stroke-amber-700 dark:stroke-amber-400" : "stroke-red-700 dark:stroke-red-400";
  const textColor = score >= 75 ? "text-foreground" : score >= 60 ? "text-amber-800 dark:text-amber-300" : "text-red-700 dark:text-red-400";
  return (
    <div className="flex flex-col items-center gap-[8px]">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-border/22" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${c}`}
            className={`${strokeColor} transition-all duration-700`}
            style={{ transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`font-heading text-[28px] font-bold leading-none tracking-[-0.03em] ${textColor}`}>{score}</span>
          <span className="mt-[2px] text-[10px] font-medium text-muted-foreground">/ 100</span>
        </div>
      </div>
      <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
    </div>
  );
}

function StatusIcon({ status }: { status: SeoCheckResult["status"] }) {
  if (status === "pass") return <Icon name="check-circle" className="h-[14px] w-[14px] text-foreground/70" />;
  if (status === "warn") return <Icon name="alert-triangle" className="h-[14px] w-[14px] text-amber-700 dark:text-amber-400" />;
  return <Icon name="x-circle" className="h-[14px] w-[14px] text-red-700 dark:text-red-400" />;
}

function normalizeSettings(input: Record<string, string>): SeoSettings {
  return {
    ...defaultSeoSettings,
    ...input,
  };
}

function draftFromPost(post: Post): QuickDraft {
  return {
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt || "",
    tags: post.tags.join(", "),
    coverImage: post.coverImage || "",
  };
}

function buildExcerpt(content: string) {
  return stripMarkdown(content).slice(0, 156);
}

function pickKeywords(post: Post) {
  const keywords = Array.from(extractKeywords(`${post.title} ${post.content}`).entries())
    .filter(([word]) => word.length >= 2 && word.length <= 12)
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word)
    .filter((word) => !post.tags.includes(word));
  return keywords.slice(0, Math.max(0, 3 - post.tags.length));
}

function SettingsField({ label, value, onChange, placeholder, multiline, mono, hint }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  mono?: boolean;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-[6px] block text-[11px] font-medium uppercase tracking-normal text-muted-foreground">{label}</span>
      {multiline ? (
        <Textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={4}
          className={`min-h-[92px] [field-sizing:fixed] resize-y py-[10px] leading-[1.6] ${mono ? "font-mono text-[12px]" : "text-[13px]"}`}
        />
      ) : (
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={`h-[40px] ${mono ? "font-mono text-[12px]" : "text-[13px]"}`}
        />
      )}
      {hint ? <span className="mt-[6px] block text-[11px] leading-[1.5] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function ActionQueue({ reports, onSelect }: { reports: PostSeoReport[]; onSelect: (slug: string) => void }) {
  const actions = reports
    .flatMap((report) => report.checks
      .filter((check) => check.status !== "pass")
      .slice(0, 3)
      .map((check) => ({ report, check })))
    .slice(0, 6);

  return (
    <Card className="bg-card/20 p-[14px] shadow-none">
      <div className="mb-[10px] flex items-center gap-[8px]">
        <Icon name="clipboard-list" className="h-[14px] w-[14px] text-muted-foreground/60" />
        <h2 className="text-[13px] font-semibold">本轮可执行事项</h2>
      </div>
      {actions.length === 0 ? (
        <div className="rounded-md border border-border/14 bg-background/25 px-[12px] py-[18px] text-[12px] text-muted-foreground">
          暂无高优先级修复项。
        </div>
      ) : (
        <div className="grid gap-[8px]">
          {actions.map(({ report, check }) => (
            <button
              key={`${report.slug}-${check.id}`}
              type="button"
              onClick={() => onSelect(report.slug)}
              className="grid gap-[6px] rounded-md border border-border/14 bg-background/25 px-[12px] py-[10px] text-left transition-colors hover:bg-card/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex items-center justify-between gap-[10px]">
                <span className="truncate text-[12px] font-medium text-foreground/85">{report.title}</span>
                <span className={`rounded-md border px-[6px] py-[2px] font-mono text-[10px] ${scoreTone(report.totalScore)}`}>{report.totalScore}</span>
              </div>
              <div className="flex items-center gap-[6px] text-[11px] text-muted-foreground">
                <StatusIcon status={check.status} />
                <span>{check.label}</span>
                <span className="truncate">{check.detail}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

export function AdminSeo() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [settings, setSettings] = useState<SeoSettings>(defaultSeoSettings);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [postSaving, setPostSaving] = useState(false);
  const [message, setMessage] = useState({ text: "", type: "" as "" | "success" | "error" });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [selectedSlug, setSelectedSlug] = useState("");
  const [draft, setDraft] = useState<QuickDraft | null>(null);
  const [sitemapPreview, setSitemapPreview] = useState<{ urls: string[]; raw: string } | null>(null);
  const [robotsPreview, setRobotsPreview] = useState("");
  const [infra, setInfra] = useState<SiteInfraSignal>({});
  const [aiReady, setAiReady] = useState<{ llms: { ok: boolean; error?: string }; llmsFull: { ok: boolean; error?: string }; postMd: { ok: boolean; error?: string; slug: string } }>({ llms: { ok: false, error: "检测中" }, llmsFull: { ok: false, error: "检测中" }, postMd: { ok: false, error: "检测中", slug: "" } });
  const [error, setError] = useState<string | null>(null);
  const [locks, setLocks] = useState<ContentLock[] | null>(null);
  const [ogAutoSupported, setOgAutoSupported] = useState(false);
  const [ogBatchBusy, setOgBatchBusy] = useState(false);
  const [ogBatchProgress, setOgBatchProgress] = useState("");

  const showMsg = (text: string, type: "success" | "error") => {
    setMessage({ text, type });
    window.setTimeout(() => setMessage({ text: "", type: "" }), 3000);
  };

  const loadAll = async () => {
    setRefreshing(true);
    setError(null);
    const [postsResult, settingsResult, smResult, rbResult, rssResult, locksResult, ogStatusResult] = await Promise.allSettled([
      fetchAdminPosts(),
      fetch("/api/admin/settings", { headers: { Authorization: `Bearer ${getToken()}` } }).then((r) => (r.ok ? r.json() as Promise<Record<string, string>> : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetch("/sitemap.xml").then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetch("/robots.txt").then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetch("/rss.xml", { method: "HEAD" }).then((r) => (r.ok ? true : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetchContentLocks(),
      fetchOgAutoUploadStatus(),
    ]);
    setLocks(locksResult.status === "fulfilled" ? locksResult.value : null);
    setOgAutoSupported(ogStatusResult.status === "fulfilled" && Boolean(ogStatusResult.value.autoUploadSupported));

    if (postsResult.status === "fulfilled") {
      setPosts(postsResult.value);
      if (!selectedSlug && postsResult.value.length > 0) {
        const first = postsResult.value[0];
        setSelectedSlug(first.slug);
        setDraft(draftFromPost(first));
      }
    } else {
      setError(postsResult.reason instanceof Error ? postsResult.reason.message : "文章加载失败");
    }

    if (settingsResult.status === "fulfilled") {
      setSettings(normalizeSettings(settingsResult.value));
    }

    const nextInfra: SiteInfraSignal = {};
    if (smResult.status === "fulfilled") {
      const raw = smResult.value;
      const urls = Array.from(raw.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
      setSitemapPreview({ urls, raw });
      nextInfra.sitemap = { ok: true, urlCount: urls.length };
    } else {
      setSitemapPreview({ urls: [], raw: "" });
      nextInfra.sitemap = { ok: false, urlCount: 0, error: smResult.reason instanceof Error ? smResult.reason.message : "抓取失败" };
    }

    if (rbResult.status === "fulfilled") {
      const raw = rbResult.value;
      setRobotsPreview(raw);
      nextInfra.robots = { ok: true, hasSitemapDirective: /^\s*sitemap\s*:/im.test(raw) };
    } else {
      setRobotsPreview("");
      nextInfra.robots = { ok: false, hasSitemapDirective: false, error: rbResult.reason instanceof Error ? rbResult.reason.message : "抓取失败" };
    }

    nextInfra.rss = rssResult.status === "fulfilled"
      ? { ok: true }
      : { ok: false, error: rssResult.reason instanceof Error ? rssResult.reason.message : "抓取失败" };

    setInfra(nextInfra);

    // AI 可读性探测：llms.txt / llms-full.txt / 首篇已发布文章的 .md 输出
    const sampleSlug = postsResult.status === "fulfilled"
      ? (postsResult.value.find((p) => p.published)?.slug || "")
      : "";
    const headProbe = (url: string) => fetch(url, { method: "HEAD" })
      .then((r) => (r.ok ? { ok: true } : Promise.reject(new Error(`HTTP ${r.status}`))));
    const [llmsResult, llmsFullResult, mdResult] = await Promise.allSettled([
      headProbe("/llms.txt"),
      headProbe("/llms-full.txt"),
      sampleSlug ? headProbe(`/posts/${sampleSlug}.md`) : Promise.reject(new Error("无已发布文章")),
    ]);
    setAiReady({
      llms: llmsResult.status === "fulfilled" ? { ok: true } : { ok: false, error: llmsResult.reason instanceof Error ? llmsResult.reason.message : "抓取失败" },
      llmsFull: llmsFullResult.status === "fulfilled" ? { ok: true } : { ok: false, error: llmsFullResult.reason instanceof Error ? llmsFullResult.reason.message : "抓取失败" },
      postMd: mdResult.status === "fulfilled"
        ? { ok: true, slug: sampleSlug }
        : { ok: false, slug: sampleSlug, error: mdResult.reason instanceof Error ? mdResult.reason.message : "抓取失败" },
    });

    setRefreshing(false);
    setLoading(false);
  };

  const eligibleOgPosts = useMemo(() => {
    if (!locks) return [];
    const lockedPosts = new Set<string>();
    const lockedTags = new Set<string>();
    const lockedCategories = new Set<string>();
    const lockedSeries = new Set<string>();
    for (const lock of locks) {
      if (lock.kind === "post") lockedPosts.add(lock.name);
      else if (lock.kind === "tag") lockedTags.add(lock.name);
      else if (lock.kind === "category") lockedCategories.add(lock.name);
      else if (lock.kind === "series") lockedSeries.add(lock.name);
    }
    const now = Date.now();
    return posts.filter((post) => {
      if (!post.published || !post.listed) return false;
      if (post.coverImage?.trim()) return false;
      if (post.hasPassword) return false;
      if (post.publishAt) {
        const publishMs = Date.parse(post.publishAt);
        if (Number.isFinite(publishMs) && publishMs > now) return false;
      }
      if (lockedPosts.has(post.slug)) return false;
      if (post.category && lockedCategories.has(post.category)) return false;
      if (post.seriesSlug && lockedSeries.has(post.seriesSlug)) return false;
      if (post.tags.some((tag) => lockedTags.has(tag))) return false;
      return true;
    });
  }, [locks, posts]);

  const handleBatchGenerateOg = async () => {
    if (!ogAutoSupported || !locks || eligibleOgPosts.length === 0) return;
    setOgBatchBusy(true);
    let done = 0;
    let failed = 0;
    const siteTitle = settings.site_title.trim() || "Monolith";
    const updatedCovers = new Map<string, string>();
    try {
      for (let i = 0; i < eligibleOgPosts.length; i += 1) {
        const post = eligibleOgPosts[i];
        setOgBatchProgress(`${i + 1} / ${eligibleOgPosts.length}`);
        try {
          const ogFile = await generateSteleOgFile({
            siteTitle,
            slug: post.slug,
            title: post.title,
            excerpt: post.excerpt || "",
            content: post.content || "",
            category: post.category || "",
            tags: post.tags,
            dateLabel: (post.updatedAt || post.createdAt || new Date().toISOString()).slice(0, 10),
          });
          const uploaded = await uploadImage(ogFile, { folder: "og", slug: post.slug });
          await updatePost(post.slug, { coverImage: uploaded.url });
          updatedCovers.set(post.slug, uploaded.url);
          done += 1;
        } catch {
          failed += 1;
        }
      }
      if (updatedCovers.size > 0) {
        setPosts((prev) =>
          prev.map((post) => (updatedCovers.has(post.slug) ? { ...post, coverImage: updatedCovers.get(post.slug) ?? post.coverImage } : post)),
        );
      }
      showMsg(
        `批量 OG 生成完成：成功 ${done} 篇${failed > 0 ? `，失败 ${failed} 篇` : ""}`,
        failed > 0 && done === 0 ? "error" : "success",
      );
    } finally {
      setOgBatchBusy(false);
      setOgBatchProgress("");
    }
  };

  useEffect(() => {
    document.title = "搜索优化 | Monolith";
    loadAll();
  }, []);

  const overview: SeoOverview = useMemo(() => {
    return buildOverview(posts.map((p) => ({
      slug: p.slug,
      title: p.title,
      excerpt: p.excerpt,
      content: p.content,
      tags: p.tags,
      coverImage: p.coverImage,
      published: p.published,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })), infra);
  }, [posts, infra]);

  const selectedPost = useMemo(() => posts.find((post) => post.slug === selectedSlug) || null, [posts, selectedSlug]);
  const selectedReport = useMemo(() => overview.postReports.find((report) => report.slug === selectedSlug) || null, [overview.postReports, selectedSlug]);

  // GEO 审计：对已发布文章构建 PageDocument 并跑规则引擎（seo-core，纯确定性规则）
  const geoOverview = useMemo(() => {
    const siteTitle = settings.site_title.trim() || "Monolith";
    const siteContext: SiteContext = {
      origin: window.location.origin,
      title: siteTitle,
      description: settings.site_description,
      author: {
        name: settings.author_name.trim() || siteTitle,
        ...(settings.author_avatar.trim() ? { avatar: settings.author_avatar.trim() } : {}),
      },
      ...(settings.site_og_image.trim() ? { ogImageDefault: settings.site_og_image.trim() } : {}),
      locale: "zh-CN",
    };
    const reports = posts
      .filter((p) => p.published)
      .map((post) => {
        const findings = runAudit(buildPageDocument({
          path: `/posts/${post.slug}`,
          title: post.title,
          type: "article",
          description: post.excerpt || null,
          contentMarkdown: post.content,
          coverImage: post.coverImage || null,
          publishedAt: post.createdAt,
          modifiedAt: post.updatedAt,
          tags: post.tags,
          site: siteContext,
        }));
        return { slug: post.slug, title: post.title, findings, score: summarizeAudit(findings).score };
      });
    return { reports, summary: summarizeAudit(reports.flatMap((r) => r.findings)) };
  }, [posts, settings]);

  const selectedGeoReport = useMemo(() => geoOverview.reports.find((report) => report.slug === selectedSlug) || null, [geoOverview.reports, selectedSlug]);

  // 全站最值得先修的 GEO findings（跨文章聚合，点击定位文章）
  const geoActionItems = useMemo(() => geoOverview.reports
    .flatMap((report) => report.findings
      .filter((f) => f.status !== "pass")
      .map((f) => ({ report, finding: f })))
    .sort((a, b) => (a.finding.status === "fail" ? -1 : 1) - (b.finding.status === "fail" ? -1 : 1))
    .slice(0, 6), [geoOverview.reports]);

  const filteredReports = useMemo(() => {
    let result = overview.postReports;
    if (tab === "drafts") {
      const draftSlugs = new Set(posts.filter((p) => !p.published).map((p) => p.slug));
      result = result.filter((r) => draftSlugs.has(r.slug));
    } else if (tab === "warn" || tab === "poor") {
      const pubSlugs = new Set(posts.filter((p) => p.published).map((p) => p.slug));
      result = result.filter((r) => pubSlugs.has(r.slug));
      if (tab === "warn") result = result.filter((r) => r.totalScore >= 60 && r.totalScore < 90);
      else result = result.filter((r) => r.totalScore < 60);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((r) => r.title.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q));
    }
    return result.sort((a, b) => a.totalScore - b.totalScore);
  }, [overview.postReports, posts, tab, search]);

  const selectPost = (slug: string) => {
    const post = posts.find((item) => item.slug === slug);
    if (!post) return;
    setSelectedSlug(slug);
    setDraft(draftFromPost(post));
  };

  const saveSettings = async () => {
    setSettingsSaving(true);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(settings),
      });
      if (!response.ok) throw new Error("保存失败");
      showMsg("全站 SEO 设置已保存", "success");
      await loadAll();
    } catch {
      showMsg("全站 SEO 设置保存失败", "error");
    } finally {
      setSettingsSaving(false);
    }
  };

  const savePost = async () => {
    if (!selectedPost || !draft) return;
    setPostSaving(true);
    try {
      const tags = draft.tags.split(",").map((item) => item.trim()).filter(Boolean);
      const updated = await updatePost(selectedPost.slug, {
        title: draft.title.trim(),
        slug: draft.slug.trim(),
        excerpt: draft.excerpt.trim(),
        coverImage: draft.coverImage.trim(),
        tags,
      });
      setPosts((prev) => prev.map((post) => post.slug === selectedPost.slug ? updated : post));
      setSelectedSlug(updated.slug);
      setDraft(draftFromPost(updated));
      showMsg("文章 SEO 字段已保存", "success");
    } catch {
      showMsg("文章 SEO 字段保存失败", "error");
    } finally {
      setPostSaving(false);
    }
  };

  const applyAutoFixes = () => {
    if (!selectedPost || !draft) return;
    const next = { ...draft };
    if (!next.excerpt.trim() || next.excerpt.trim().length < 60) next.excerpt = buildExcerpt(selectedPost.content);
    if (!next.coverImage.trim() && settings.site_og_image.trim()) next.coverImage = settings.site_og_image.trim();
    const tags = next.tags.split(",").map((item) => item.trim()).filter(Boolean);
    const additions = pickKeywords({ ...selectedPost, tags });
    next.tags = Array.from(new Set([...tags, ...additions])).slice(0, 5).join(", ");
    setDraft(next);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1200px] px-[16px] py-[28px]">
        <div className="space-y-[16px]">
          <div className="h-[28px] w-[140px] animate-pulse rounded-md bg-card/20" />
          <div className="grid grid-cols-1 gap-[12px] md:grid-cols-3">
            {[...Array(3)].map((_, index) => <div key={index} className="h-[160px] animate-pulse rounded-md bg-card/10" />)}
          </div>
          <div className="h-[360px] animate-pulse rounded-md bg-card/10" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] px-[16px] py-[28px] space-y-[20px]">
      <div className="flex flex-col gap-[14px] lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="flex items-center gap-[8px] text-[22px] font-bold leading-tight tracking-[-0.02em]">
            <Icon name="sparkles" className="h-[20px] w-[20px] text-foreground/72" />
            搜索优化
          </h1>
          <p className="mt-[4px] text-[12px] text-muted-foreground">
            站点搜索健康度、全局 Meta、文章摘要、标签和分享图都可在这里直接修正。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[10px]">
          {message.text ? (
            <span className={`rounded-md border px-[10px] py-[7px] text-[12px] ${message.type === "success" ? "border-border/30 bg-foreground/8 text-foreground" : "border-red-600/30 bg-red-500/10 text-red-700 dark:border-red-500/20 dark:text-red-400"}`}>
              {message.text}
            </span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={loadAll}
            disabled={refreshing}
            className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[38px]"
          >
            <Icon name="refresh" className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            刷新
          </Button>
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-[8px] rounded-md border border-red-600/30 bg-red-500/8 px-[12px] py-[10px] dark:border-red-400/30 dark:bg-red-400/5">
          <Icon name="x-circle" className="mt-[2px] h-[14px] w-[14px] shrink-0 text-red-700 dark:text-red-400" />
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-red-700 dark:text-red-400">数据加载失败</div>
            <div className="mt-[2px] break-all text-[11px] text-muted-foreground">{error}</div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-[16px]">
          <Card className="bg-card/20 p-[16px] shadow-none">
            <div className="grid grid-cols-1 items-center gap-[16px] md:grid-cols-[180px_minmax(0,1fr)]">
              <ScoreRing score={overview.totalScore} size={150} stroke={12} label="综合得分" />
              <div className="grid grid-cols-2 gap-[12px] lg:grid-cols-4">
                <ScoreRing score={overview.dimensionScores.meta} size={96} stroke={8} label="Meta 元信息" />
                <ScoreRing score={overview.dimensionScores.structured} size={96} stroke={8} label="结构化数据" />
                <ScoreRing score={overview.dimensionScores.content} size={96} stroke={8} label="内容质量" />
                <ScoreRing score={overview.dimensionScores.readability} size={96} stroke={8} label="可读性" />
              </div>
            </div>

            <div className="mt-[18px] border-t border-border/12 pt-[14px]">
              <div className="mb-[8px] flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-normal text-muted-foreground">已发布文章评分分布</span>
                <span className="text-[11px] text-muted-foreground">{overview.publishedPosts} 篇 · 草稿 {overview.draftPosts} 篇</span>
              </div>
              <div className="flex h-[10px] overflow-hidden rounded-full bg-card/20">
                {([
                  ["excellent", overview.scoreDistribution.excellent, "bg-foreground/78"],
                  ["good", overview.scoreDistribution.good, "bg-foreground/48"],
                  ["warn", overview.scoreDistribution.warn, "bg-amber-600/80 dark:bg-amber-400/80"],
                  ["poor", overview.scoreDistribution.poor, "bg-red-600/80 dark:bg-red-400/80"],
                ] as const).map(([key, value, color]) => (
                  value > 0 ? <div key={key} className={`${color} transition-all duration-700`} style={{ flex: value }} title={`${value} 篇`} /> : null
                ))}
              </div>
            </div>
          </Card>

          {/* GEO 健康度：seo-core 规则引擎（纯确定性启发式） */}
          <Card className="bg-card/20 p-[16px] shadow-none">
            <div className="grid grid-cols-1 items-center gap-[16px] md:grid-cols-[180px_minmax(0,1fr)]">
              <div className="flex flex-col items-center gap-[6px]">
                <ScoreRing score={geoOverview.summary.score} size={150} stroke={12} label="GEO 健康度" />
                <span className="max-w-[170px] text-center text-[10px] leading-[1.5] text-muted-foreground">Monolith 自定义健康度，非搜索引擎官方评分</span>
              </div>
              <div className="grid grid-cols-2 gap-[12px] lg:grid-cols-4">
                {geoOverview.summary.dimensions.map((dimension) => (
                  <ScoreRing
                    key={dimension.dimension}
                    score={dimension.score}
                    size={96}
                    stroke={8}
                    label={`${GEO_DIMENSION_LABELS[dimension.dimension] || dimension.dimension} ${dimension.pass}/${dimension.pass + dimension.warn + dimension.fail}`}
                  />
                ))}
              </div>
            </div>

            <div className="mt-[18px] border-t border-border/12 pt-[14px]">
              <div className="mb-[8px] flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-normal text-muted-foreground">GEO 待修事项</span>
                <span className="text-[11px] text-muted-foreground">
                  {geoOverview.summary.total.pass + geoOverview.summary.total.warn + geoOverview.summary.total.fail} 项检查 · {geoOverview.reports.length} 篇已发布
                </span>
              </div>
              {geoActionItems.length === 0 ? (
                <div className="rounded-md border border-border/14 bg-background/25 px-[12px] py-[14px] text-[12px] text-muted-foreground">已发布文章的 GEO 检查全部通过。</div>
              ) : (
                <div className="grid gap-[8px] sm:grid-cols-2">
                  {geoActionItems.map(({ report, finding }) => (
                    <button
                      key={`${report.slug}-${finding.id}`}
                      type="button"
                      onClick={() => selectPost(report.slug)}
                      className="flex items-start gap-[8px] rounded-md border border-border/14 bg-background/25 px-[12px] py-[10px] text-left transition-colors hover:bg-card/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      title={finding.recommendation ? `${finding.detail} → ${finding.recommendation}` : finding.detail}
                    >
                      <span className="mt-[2px] shrink-0"><StatusIcon status={finding.status} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-foreground/85">{finding.title}</span>
                        <span className="mt-[2px] block truncate text-[11px] text-muted-foreground">{report.title} · {finding.detail}</span>
                      </span>
                      <span className="shrink-0 rounded-md bg-card/30 px-[5px] py-[1px] text-[10px] text-muted-foreground">{GEO_DIMENSION_LABELS[finding.dimension] || finding.dimension}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-[12px] lg:grid-cols-[0.82fr_1.18fr]">
            <Card className="bg-card/20 p-[14px] shadow-none">
              <h2 className="mb-[12px] flex items-center gap-[6px] text-[13px] font-semibold">
                <Icon name="globe" className="h-[14px] w-[14px] text-muted-foreground/60" />
                站点基础设施
              </h2>
              <div className="grid gap-[8px] sm:grid-cols-2 lg:grid-cols-1">
                {overview.globalChecks.map((check) => (
                  <div key={check.id} className="flex items-start gap-[8px] rounded-md border border-border/12 bg-background/25 p-[10px]">
                    <StatusIcon status={check.status} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium leading-tight">{check.label}</div>
                      <div className="mt-[2px] truncate text-[10px] text-muted-foreground">{check.detail}</div>
                    </div>
                  </div>
                ))}
                {/* AI 可读性：Phase 2 的三个内容接口可用性 */}
                {([
                  ["AI 索引 /llms.txt", aiReady.llms, "可访问，AI 引擎与 Agent 可发现站点内容"],
                  ["AI 全文 /llms-full.txt", aiReady.llmsFull, "可访问，输出最近文章全文"],
                  ["单篇 Markdown /posts/:slug.md", aiReady.postMd, aiReady.postMd.slug ? `样例 /posts/${aiReady.postMd.slug}.md 可访问` : "可访问"],
                ] as const).map(([label, signal, okDetail]) => (
                  <div key={label} className="flex items-start gap-[8px] rounded-md border border-border/12 bg-background/25 p-[10px]">
                    <StatusIcon status={signal.ok ? "pass" : "fail"} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium leading-tight">{label}</div>
                      <div className="mt-[2px] truncate text-[10px] text-muted-foreground">{signal.ok ? okDetail : `不可用：${signal.error}`}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <ActionQueue reports={overview.postReports.filter((report) => posts.find((post) => post.slug === report.slug)?.published)} onSelect={selectPost} />
          </div>

          <Card className="overflow-hidden bg-card/20 shadow-none">
            <div className="flex flex-col gap-[10px] border-b border-border/12 p-[14px] sm:flex-row sm:items-center sm:justify-between">
              <h2 className="flex items-center gap-[6px] text-[13px] font-semibold">
                <Icon name="file-text" className="h-[14px] w-[14px] text-muted-foreground/60" />
                文章 SEO 工作队列
              </h2>
              <div className="flex flex-wrap items-center gap-[8px]">
                <SegmentedControl
                  aria-label="筛选文章队列"
                  size="sm"
                  value={tab}
                  onValueChange={(value) => setTab(value as FilterTab)}
                  className="w-auto"
                  items={[
                    { value: "all", label: "全部" },
                    { value: "warn", label: "待优化" },
                    { value: "poor", label: "待改进" },
                    { value: "drafts", label: "草稿" },
                  ]}
                />
                <div className="relative">
                  <Icon name="search" className="pointer-events-none absolute left-[10px] top-1/2 h-[12px] w-[12px] -translate-y-1/2 text-muted-foreground/50" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索标题/slug"
                    aria-label="搜索标题或 slug"
                    className="h-[34px] w-[190px] pl-[28px] text-[12px]"
                  />
                </div>
              </div>
            </div>
            {filteredReports.length === 0 ? (
              <div className="py-[40px] text-center text-[12px] text-muted-foreground">没有符合条件的文章</div>
            ) : (
              <div className="max-h-[520px] overflow-y-auto overscroll-contain scrollbar-thin">
                <table className="w-full text-[12px]">
                  <thead className="sticky top-0 z-10 bg-card/80 backdrop-blur-sm">
                    <tr className="text-[10px] uppercase tracking-normal text-muted-foreground">
                      <th className="w-[64px] px-[12px] py-[8px] text-left font-medium">分</th>
                      <th className="px-[12px] py-[8px] text-left font-medium">标题</th>
                      <th className="w-[120px] px-[12px] py-[8px] text-left font-medium">通过</th>
                      <th className="w-[96px] px-[12px] py-[8px] text-left font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReports.map((report) => {
                      const failed = report.checks.filter((check) => check.status !== "pass");
                      const active = report.slug === selectedSlug;
                      return (
                        <tr key={report.slug} className={`border-t border-border/10 transition-colors hover:bg-card/10 ${active ? "bg-foreground/[0.04]" : ""}`}>
                          <td className="px-[12px] py-[10px]">
                            <span className={`inline-flex h-[24px] min-w-[36px] items-center justify-center rounded-md border text-[12px] font-bold tabular-nums ${scoreTone(report.totalScore)}`}>{report.totalScore}</span>
                          </td>
                          <td className="px-[12px] py-[10px]">
                            <button type="button" onClick={() => selectPost(report.slug)} className="block max-w-[460px] truncate text-left text-[12px] font-medium text-foreground/88 hover:text-foreground">
                              {report.title}
                            </button>
                            {failed.length > 0 ? (
                              <div className="mt-[5px] flex flex-wrap gap-[4px]">
                                {failed.slice(0, 4).map((check) => (
                                  <span key={check.id} className="inline-flex items-center gap-[3px] rounded-md bg-card/30 px-[5px] py-[1px] text-[10px] text-muted-foreground" title={check.detail}>
                                    <StatusIcon status={check.status} />{check.label}
                                  </span>
                                ))}
                                {failed.length > 4 ? <span className="text-[10px] text-muted-foreground">+{failed.length - 4}</span> : null}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-[12px] py-[10px] tabular-nums text-muted-foreground">{report.passedCount} / {report.totalCount}</td>
                          <td className="px-[12px] py-[10px]">
                            <div className="flex items-center gap-[8px]">
                              <button type="button" onClick={() => selectPost(report.slug)} className="text-muted-foreground transition-colors hover:text-foreground" title="快速修复">
                                <Icon name="wand-2" className="h-[13px] w-[13px]" />
                              </button>
                              <Link href={`/admin/editor/${report.slug}`} className="text-muted-foreground transition-colors hover:text-foreground" title="完整编辑">
                                <Icon name="edit" className="h-[13px] w-[13px]" />
                              </Link>
                              <a href={`/posts/${report.slug}`} target="_blank" rel="noopener noreferrer" className="text-muted-foreground transition-colors hover:text-foreground" title="访问">
                                <Icon name="external-link" className="h-[13px] w-[13px]" />
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {overview.topKeywords.length > 0 ? (
            <Card className="bg-card/20 p-[14px] shadow-none">
              <h2 className="mb-[12px] flex items-center gap-[6px] text-[13px] font-semibold">
                <Icon name="sparkles" className="h-[14px] w-[14px] text-muted-foreground/60" />
                关键词密度云
                <span className="ml-[4px] text-[10px] font-normal text-muted-foreground">基于已发布文章 title + tags + 首段</span>
              </h2>
              <div className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[4px]">
                {overview.topKeywords.map((keyword) => {
                  const fontSize = 11 + Math.round(keyword.weight * 14);
                  const opacity = 0.45 + keyword.weight * 0.55;
                  return (
                    <span key={keyword.word} style={{ fontSize: `${fontSize}px`, opacity }} className="cursor-default font-medium text-foreground" title={`${keyword.count} 次`}>
                      {keyword.word}
                    </span>
                  );
                })}
              </div>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-[16px] xl:sticky xl:top-[72px] xl:self-start">
          <Card className="bg-card/20 p-[14px] shadow-none">
            <div className="mb-[12px] flex items-center justify-between gap-[12px]">
              <div>
                <h2 className="flex items-center gap-[6px] text-[13px] font-semibold">
                  <Icon name="globe" className="h-[14px] w-[14px] text-muted-foreground/60" />
                  全站 SEO 设置
                </h2>
                <p className="mt-[3px] text-[11px] text-muted-foreground">直接写入站点配置，影响首页 SEO、分享卡片和 RSS。</p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={settingsSaving}
                onClick={saveSettings}
                className="min-h-[36px] px-[12px] text-[12px]"
              >
                {!settingsSaving && <Icon name="save" className="size-3.5" />}
                保存
              </Button>
            </div>
            <div className="space-y-[12px]">
              <SettingsField label="站点标题" value={settings.site_title} onChange={(value) => setSettings((prev) => ({ ...prev, site_title: value }))} placeholder="Monolith" />
              <SettingsField label="默认描述" value={settings.site_description} onChange={(value) => setSettings((prev) => ({ ...prev, site_description: value }))} placeholder="建议 80-160 字" multiline hint={`${settings.site_description.length} 字符，首页 description 和分享摘要会读取这里。`} />
              <SettingsField label="分享图 URL" value={settings.site_og_image} onChange={(value) => setSettings((prev) => ({ ...prev, site_og_image: value }))} placeholder="https://example.com/og.png" mono />
              <div className="flex items-center justify-between rounded-md border border-border/14 bg-background/25 px-[12px] py-[10px]">
                <div>
                  <div className="text-[12px] font-medium text-foreground/85">RSS Feed</div>
                  <div className="mt-[2px] text-[11px] text-muted-foreground">{settings.rss_enabled === "false" ? "隐藏订阅入口" : "公开 /rss.xml"}</div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSettings((prev) => ({ ...prev, rss_enabled: prev.rss_enabled === "false" ? "true" : "false" }))}
                  className="min-h-[36px] px-[10px] text-[12px]"
                >
                  {settings.rss_enabled === "false" ? "开启" : "关闭"}
                </Button>
              </div>
              <div className="flex items-center justify-between rounded-md border border-border/14 bg-background/25 px-[12px] py-[10px]">
                <div>
                  <div className="text-[12px] font-medium text-foreground/85">robots 默认屏蔽</div>
                  <div className="mt-[2px] text-[11px] text-muted-foreground">{settings.robots_default_block === "false" ? "未屏蔽后台路径" : "Disallow: /admin 与 /api/admin"}</div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSettings((prev) => ({ ...prev, robots_default_block: prev.robots_default_block === "false" ? "true" : "false" }))}
                  className="min-h-[36px] px-[10px] text-[12px]"
                >
                  {settings.robots_default_block === "false" ? "开启" : "关闭"}
                </Button>
              </div>
              <div className="flex items-center justify-between rounded-md border border-border/14 bg-background/25 px-[12px] py-[10px]">
                <div>
                  <div className="text-[12px] font-medium text-foreground/85">sitemap 收录归档页</div>
                  <div className="mt-[2px] text-[11px] text-muted-foreground">{settings.sitemap_include_archive === "false" ? "已从 /sitemap.xml 移除" : "包含 /archive 条目"}</div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSettings((prev) => ({ ...prev, sitemap_include_archive: prev.sitemap_include_archive === "false" ? "true" : "false" }))}
                  className="min-h-[36px] px-[10px] text-[12px]"
                >
                  {settings.sitemap_include_archive === "false" ? "开启" : "关闭"}
                </Button>
              </div>
              <SettingsField
                label="robots 追加规则"
                value={settings.robots_extra_rules}
                onChange={(value) => setSettings((prev) => ({ ...prev, robots_extra_rules: value }))}
                placeholder={"Disallow: /tag/private\nCrawl-delay: 10"}
                multiline
                mono
                hint="每行一条，支持 Allow / Disallow / User-agent / Crawl-delay / Sitemap；# 开头为注释，其他行会被忽略。"
              />
              <SettingsField
                label="sitemap 额外 URL"
                value={settings.sitemap_extra_urls}
                onChange={(value) => setSettings((prev) => ({ ...prev, sitemap_extra_urls: value }))}
                placeholder={"/friends\nhttps://example.com/landing"}
                multiline
                mono
                hint="每行一个，支持绝对地址或以 / 开头的相对路径；与文章、页面重复的地址会自动去重。"
              />
            </div>
          </Card>

          <Card className="bg-card/20 p-[14px] shadow-none">
            <div className="mb-[12px] flex items-center justify-between gap-[12px]">
              <div>
                <h2 className="flex items-center gap-[6px] text-[13px] font-semibold">
                  <Icon name="wand-2" className="h-[14px] w-[14px] text-muted-foreground/60" />
                  单篇快速修复
                </h2>
                <p className="mt-[3px] text-[11px] text-muted-foreground">{selectedPost ? selectedPost.slug : "从队列中选择一篇文章"}</p>
              </div>
              {selectedReport ? <span className={`rounded-md border px-[7px] py-[3px] font-mono text-[11px] ${scoreTone(selectedReport.totalScore)}`}>{selectedReport.totalScore}</span> : null}
            </div>
            {selectedPost && draft ? (
              <div className="space-y-[12px]">
                <SettingsField label="SEO 标题" value={draft.title} onChange={(value) => setDraft((prev) => prev ? { ...prev, title: value } : prev)} />
                <SettingsField label="URL Slug" value={draft.slug} onChange={(value) => setDraft((prev) => prev ? { ...prev, slug: value } : prev)} mono hint="改 slug 会改变文章访问路径，请保存后检查旧链接来源。" />
                <SettingsField label="Meta 摘要" value={draft.excerpt} onChange={(value) => setDraft((prev) => prev ? { ...prev, excerpt: value } : prev)} multiline hint={`${draft.excerpt.length} 字符，建议 60-160。`} />
                <SettingsField label="标签" value={draft.tags} onChange={(value) => setDraft((prev) => prev ? { ...prev, tags: value } : prev)} placeholder="React, Cloudflare, SEO" />
                <SettingsField label="封面 / OG 图" value={draft.coverImage} onChange={(value) => setDraft((prev) => prev ? { ...prev, coverImage: value } : prev)} mono />
                {selectedReport?.checks.some((check) => check.status !== "pass") ? (
                  <div className="rounded-md border border-border/14 bg-background/25 p-[10px]">
                    <div className="mb-[6px] text-[11px] font-medium text-muted-foreground">当前未通过项</div>
                    <div className="flex flex-wrap gap-[5px]">
                      {selectedReport.checks.filter((check) => check.status !== "pass").map((check) => (
                        <span key={check.id} className="inline-flex items-center gap-[4px] rounded-md bg-card/35 px-[6px] py-[3px] text-[10px] text-muted-foreground" title={check.detail}>
                          <StatusIcon status={check.status} />
                          {check.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {selectedGeoReport && selectedGeoReport.findings.some((finding) => finding.status !== "pass") ? (
                  <div className="rounded-md border border-border/14 bg-background/25 p-[10px]">
                    <div className="mb-[6px] text-[11px] font-medium text-muted-foreground">GEO 待改进（当前 {selectedGeoReport.score} 分）</div>
                    <div className="flex flex-wrap gap-[5px]">
                      {selectedGeoReport.findings.filter((finding) => finding.status !== "pass").map((finding) => (
                        <span
                          key={finding.id}
                          className="inline-flex items-center gap-[4px] rounded-md bg-card/35 px-[6px] py-[3px] text-[10px] text-muted-foreground"
                          title={finding.recommendation ? `${finding.detail} → ${finding.recommendation}` : finding.detail}
                        >
                          <StatusIcon status={finding.status} />
                          {finding.title}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-[8px]">
                  <Button type="button" variant="outline" onClick={applyAutoFixes} className="min-h-[44px] text-[12px] sm:min-h-[40px]">
                    <Icon name="wand-2" className="size-3.5" />
                    自动填补
                  </Button>
                  <Button type="button" variant="primary" loading={postSaving} onClick={savePost} className="min-h-[44px] text-[12px] sm:min-h-[40px]">
                    {!postSaving && <Icon name="save" className="size-3.5" />}
                    保存文章
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-border/14 bg-background/25 px-[12px] py-[24px] text-center text-[12px] text-muted-foreground">
                选择一篇文章后即可直接修标题、摘要、标签和分享图。
              </div>
            )}
          </Card>

          <Card className="bg-card/20 p-[14px] shadow-none">
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="flex items-center gap-[6px] text-[12px] font-semibold">
                <Icon name="sparkles" className="h-[13px] w-[13px] text-muted-foreground" />
                批量补生成石碑 OG
              </h2>
              <span className="font-mono text-[10px] text-muted-foreground">
                {locks ? `${eligibleOgPosts.length} 篇待补` : "锁状态未知"}
              </span>
            </div>
            <p className="mt-[6px] text-[11px] leading-[1.6] text-muted-foreground">
              仅处理已发布、已列出、无访问锁且缺少封面的文章，浏览器本地渲染 1200×630 PNG 后存入{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">uploads/og/</code>。
            </p>
            {!ogAutoSupported && (
              <p className="mt-[6px] text-[11px] text-amber-800 dark:text-amber-300">
                当前存储模式不支持自动 OG 批量写入，已安全跳过（可回到编辑器单篇下载 PNG）。
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={!ogAutoSupported || !locks || eligibleOgPosts.length === 0 || ogBatchBusy}
              loading={ogBatchBusy}
              onClick={() => void handleBatchGenerateOg()}
              className="mt-[10px] min-h-[40px] w-full gap-[6px] text-[12px]"
            >
              {ogBatchBusy ? `生成中 ${ogBatchProgress}` : `补生成 ${eligibleOgPosts.length} 篇 OG 封面`}
            </Button>
          </Card>

          <Card className="overflow-hidden bg-card/20 shadow-none">
            <div className="flex items-center justify-between border-b border-border/12 p-[12px]">
              <h2 className="flex items-center gap-[6px] text-[12px] font-semibold">
                <Icon name="file-text" className="h-[12px] w-[12px] text-muted-foreground/60" />
                Sitemap.xml
                {sitemapPreview ? <span className="text-[10px] font-normal text-muted-foreground">{sitemapPreview.urls.length} URLs</span> : null}
              </h2>
              <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground" title="新窗口打开" aria-label="新窗口打开 Sitemap.xml">
                <Icon name="external-link" className="h-[12px] w-[12px]" />
              </a>
            </div>
            <div className="max-h-[180px] space-y-[2px] overflow-y-auto overscroll-contain p-[10px] scrollbar-thin">
              {sitemapPreview?.urls.length ? (
                sitemapPreview.urls.slice(0, 40).map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block truncate font-mono text-[11px] text-muted-foreground hover:text-foreground/78">
                    {url}
                  </a>
                ))
              ) : (
                <div className="py-[12px] text-center text-[11px] text-muted-foreground">未抓取到 URL</div>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden bg-card/20 shadow-none">
            <div className="flex items-center justify-between border-b border-border/12 p-[12px]">
              <h2 className="flex items-center gap-[6px] text-[12px] font-semibold">
                <Icon name="image" className="h-[12px] w-[12px] text-muted-foreground/60" />
                Robots.txt
              </h2>
              <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground" title="新窗口打开" aria-label="新窗口打开 Robots.txt">
                <Icon name="external-link" className="h-[12px] w-[12px]" />
              </a>
            </div>
            <pre className="max-h-[180px] overflow-y-auto overscroll-contain p-[10px] font-mono text-[11px] leading-[1.6] text-muted-foreground scrollbar-thin whitespace-pre-wrap">
              {robotsPreview || "未拉取到 robots.txt"}
            </pre>
          </Card>
        </aside>
      </div>
    </div>
  );
}
