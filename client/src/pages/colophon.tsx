import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { SeoHead } from "@/components/seo-head";
import { Separator } from "@/components/ui/separator";
import { Icon, type IconName } from "@/components/ui/icon";
import { PublishingCadence } from "@/components/publishing-cadence";
import { fetchPosts, type PostMeta } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";

interface EdgeProbe {
  colo: string;
  ms: number;
}

interface PublicTraffic {
  totalViews?: number;
  chart?: { date: string; views: number }[];
}

interface StackEntry {
  icon: IconName;
  layer: string;
  detail: string;
}

const ARCHITECTURE_STACK: StackEntry[] = [
  { icon: "globe", layer: "前端与边缘函数", detail: "React 19 · Vite 8 · Tailwind CSS v4 · Cloudflare Pages Functions（预渲染与同源代理）" },
  { icon: "code", layer: "API 与鉴权", detail: "Hono 5 · Cloudflare Workers · PBKDF2 访问锁 · 恒时口令比较" },
  { icon: "database", layer: "数据层", detail: "Cloudflare D1（主）· Turso / PostgreSQL 对等适配 · Drizzle 参数化 ORM" },
  { icon: "harddrive", layer: "对象存储", detail: "Cloudflare R2 · S3 兼容 · imgbed 图床多后端抽象" },
  { icon: "shield-check", layer: "共享核心", detail: "@monolith/seo-core 零依赖纯函数库（SEO / GEO / 正文净化 / 段落 Diff）" },
];

const PUBLIC_FEEDS = [
  { href: "/rss.xml", label: "全文 RSS 源", icon: "rss" as IconName, desc: "含 <content:encoded> 正文的订阅源" },
  { href: "/sitemap.xml", label: "站点地图", icon: "list" as IconName, desc: "公开文章与归档索引" },
  { href: "/llms.txt", label: "llms.txt", icon: "file-text" as IconName, desc: "面向 AI 抓取器的站点摘要" },
  { href: "/privacy", label: "隐私声明", icon: "shield" as IconName, desc: "零第三方头像外链与 Cookie 控制" },
];

async function runEdgeProbe(): Promise<EdgeProbe | null> {
  try {
    const start = performance.now();
    const res = await fetch("/api/edge", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { colo?: string | null };
    if (!data.colo) return null;
    return { colo: data.colo, ms: Math.max(1, Math.round(performance.now() - start)) };
  } catch {
    return null;
  }
}

export function ColophonPage() {
  const { settings, dateSettings } = useSiteSettings();
  const [edge, setEdge] = useState<EdgeProbe | null>(null);
  const [probeState, setProbeState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [posts, setPosts] = useState<PostMeta[]>([]);
  const [traffic, setTraffic] = useState<PublicTraffic | null>(null);
  const [themeLabel, setThemeLabel] = useState("classic · dark");

  const siteTitle = settings.site_title?.trim() || "Monolith";

  const refreshProbe = useCallback(async () => {
    setProbeState("loading");
    const result = await runEdgeProbe();
    if (result) {
      setEdge(result);
      setProbeState("ready");
    } else {
      setEdge(null);
      setProbeState("unavailable");
    }
  }, []);

  useEffect(() => {
    const readTheme = () => {
      const root = document.documentElement;
      const design = root.getAttribute("data-theme") || "classic";
      const mode = root.getAttribute("data-mode") || "dark";
      setThemeLabel(`${design} · ${mode}`);
    };
    readTheme();
    window.addEventListener("monolith:theme-change", readTheme);
    const observer = new MutationObserver(readTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-mode"],
    });
    return () => {
      observer.disconnect();
      window.removeEventListener("monolith:theme-change", readTheme);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void refreshProbe();

    fetchPosts()
      .then((list) => {
        if (!cancelled) setPosts(list);
      })
      .catch(() => {});

    fetch("/api/stats/traffic")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicTraffic | null) => {
        if (!cancelled && data && typeof data === "object") setTraffic(data);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [refreshProbe]);

  const recentViews14d = Array.isArray(traffic?.chart)
    ? traffic.chart.reduce((sum, item) => sum + (Number(item?.views) || 0), 0)
    : null;

  return (
    <div className="mx-auto w-full max-w-[880px] px-[16px] py-[32px] lg:px-0 lg:py-[56px]">
      <SeoHead
        title="站点探针 · Colophon"
        description={`查看 ${siteTitle} 的实时边缘交付节点、技术栈分层、发文节律与隐私承诺。`}
        url="/colophon"
      />

      <header className="mb-[28px]">
        <div className="mb-[12px] flex items-center gap-[8px] font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
          <Icon name="activity" className="h-[13px] w-[13px]" />
          <span>Colophon · Edge Status</span>
        </div>
        <h1 className="font-heading text-[28px] font-semibold tracking-[-0.025em] text-foreground sm:text-[36px]">
          关于本站如何运行
        </h1>
        <p className="mt-[10px] max-w-[680px] text-[15px] leading-[1.8] text-muted-foreground">
          公开展示当前请求的边缘交付节点、架构分层、近 12 个月发文节律与脱敏访问概况。不含任何账户标识或后台内部配置。
        </p>
      </header>

      {/* 实时边缘探针 */}
      <section aria-label="实时边缘探针" className="grid gap-[12px] sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-border/30 bg-card/35 p-[16px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="font-mono text-[11px] uppercase text-muted-foreground">Edge PoP</span>
            <button
              type="button"
              onClick={() => void refreshProbe()}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[32px] sm:min-w-[32px]"
              aria-label="重新探测边缘节点"
              title="重新探测"
            >
              <Icon name="refresh" className={`h-[13px] w-[13px] ${probeState === "loading" ? "animate-spin" : ""}`} />
            </button>
          </div>
          <p className="mt-[6px] font-heading text-[24px] font-semibold tabular-nums tracking-[-0.02em] text-foreground">
            {probeState === "ready" && edge ? edge.colo : probeState === "loading" ? "…" : "N/A"}
          </p>
          <p className="mt-[4px] text-[12px] text-muted-foreground">
            {probeState === "ready" && edge
              ? `往返约 ${edge.ms} ms`
              : probeState === "loading"
                ? "正在探测 /api/edge"
                : "本地预览或节点未返回"}
          </p>
        </div>

        <div className="rounded-md border border-border/30 bg-card/35 p-[16px]">
          <span className="font-mono text-[11px] uppercase text-muted-foreground">Public Posts</span>
          <p className="mt-[10px] font-heading text-[24px] font-semibold tabular-nums tracking-[-0.02em] text-foreground">
            {posts.length.toLocaleString()}
          </p>
          <p className="mt-[4px] text-[12px] text-muted-foreground">已公开且未加锁文章</p>
        </div>

        <div className="rounded-md border border-border/30 bg-card/35 p-[16px]">
          <span className="font-mono text-[11px] uppercase text-muted-foreground">14d Views</span>
          <p className="mt-[10px] font-heading text-[24px] font-semibold tabular-nums tracking-[-0.02em] text-foreground">
            {recentViews14d !== null ? recentViews14d.toLocaleString() : "—"}
          </p>
          <p className="mt-[4px] text-[12px] text-muted-foreground">
            {typeof traffic?.totalViews === "number"
              ? `累计 ${traffic.totalViews.toLocaleString()} 次阅读`
              : "脱敏汇总统计"}
          </p>
        </div>

        <div className="rounded-md border border-border/30 bg-card/35 p-[16px]">
          <span className="font-mono text-[11px] uppercase text-muted-foreground">Active Theme</span>
          <p className="mt-[10px] font-mono text-[15px] font-semibold text-foreground">
            {themeLabel}
          </p>
          <p className="mt-[6px] text-[12px] text-muted-foreground">开源协议 GPL-3.0-only</p>
        </div>
      </section>

      {/* 公开发文节律 */}
      <div className="mt-[24px]">
        <PublishingCadence posts={posts} dateSettings={dateSettings} variant="full" />
      </div>

      <Separator className="my-[28px] bg-border/30" />

      {/* 架构分层 */}
      <section aria-label="架构分层">
        <h2 className="font-heading text-[20px] font-semibold tracking-[-0.015em] text-foreground">
          技术与边缘架构
        </h2>
        <div className="mt-[16px] grid gap-[10px]">
          {ARCHITECTURE_STACK.map((item) => (
            <div
              key={item.layer}
              className="flex items-start gap-[12px] rounded-md border border-border/25 bg-card/25 p-[14px]"
            >
              <div className="mt-[2px] flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-md border border-border/25 bg-background/60 text-muted-foreground">
                <Icon name={item.icon} className="h-[14px] w-[14px]" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[14px] font-semibold text-foreground">{item.layer}</h3>
                <p className="mt-[2px] text-[13px] leading-[1.6] text-muted-foreground">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <Separator className="my-[28px] bg-border/30" />

      {/* 开放标准与入口 */}
      <section aria-label="开放标准与协议入口">
        <h2 className="font-heading text-[20px] font-semibold tracking-[-0.015em] text-foreground">
          订阅、发现与透明入口
        </h2>
        <div className="mt-[16px] grid gap-[10px] sm:grid-cols-2">
          {PUBLIC_FEEDS.map((entry) => {
            const isInternalRoute = entry.href === "/privacy";
            const content = (
              <>
                <Icon name={entry.icon} className="h-[15px] w-[15px] shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-foreground">{entry.label}</p>
                  <p className="mt-[2px] text-[12px] text-muted-foreground">{entry.desc}</p>
                </div>
                <Icon name="arrow-right" className="h-[14px] w-[14px] shrink-0 text-muted-foreground transition-transform group-hover:translate-x-[2px] group-hover:text-foreground" />
              </>
            );
            const cls =
              "group flex min-h-[56px] items-center gap-[12px] rounded-md border border-border/25 bg-card/25 p-[14px] transition-colors hover:border-border/50 hover:bg-card/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
            return isInternalRoute ? (
              <Link key={entry.href} href={entry.href} className={cls}>
                {content}
              </Link>
            ) : (
              <a key={entry.href} href={entry.href} className={cls}>
                {content}
              </a>
            );
          })}
        </div>

        <div className="mt-[20px] flex flex-wrap items-center justify-between gap-[12px] rounded-md border border-border/20 bg-background/35 px-[16px] py-[14px] text-[13px] text-muted-foreground">
          <span>Monolith 基于 GNU GPL-3.0 开源发布，支持自托管与无锁定迁移。</span>
          <a
            href="https://github.com/one-ea/Monolith"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-[6px] font-medium text-foreground transition-colors hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Icon name="external-link" className="h-[13px] w-[13px]" />
            <span>查看源码仓库</span>
          </a>
        </div>
      </section>
    </div>
  );
}
