import { useEffect, useState } from "react";
import { Link } from "wouter";
import { AnimateIn } from "@/hooks/use-animate";
import { Icon } from "@/components/ui/icon";
import { fetchNavPages, type NavPage } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";
import { NewsletterBox } from "@/components/newsletter-box";

/** S1 边缘印记响应：/api/edge（no-store，节点随访客位置变化） */
type EdgeInfo = { colo: string | null; ms: number };

/** 测量一次 /api/edge 往返并返回 PoP 信息；失败返回 null（徽章不渲染） */
async function measureEdge(): Promise<EdgeInfo | null> {
  try {
    const start = performance.now();
    const res = await fetch("/api/edge");
    if (!res.ok) return null;
    const data = (await res.json()) as { colo?: string | null };
    if (!data.colo) return null;
    return { colo: data.colo, ms: Math.max(1, Math.round(performance.now() - start)) };
  } catch {
    return null;
  }
}

function EdgeBadge() {
  const [edge, setEdge] = useState<EdgeInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    void measureEdge().then((info) => {
      if (!cancelled && info) setEdge(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!edge) return null;
  return (
    <Link
      href="/colophon"
      className="inline-flex min-h-[32px] items-center rounded-sm px-[6px] font-mono text-[11px] tracking-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      title="查看站点探针与运行架构"
    >
      Served from {edge.colo} · edge {edge.ms}ms
    </Link>
  );
}

const STATIC_FOOTER_LINKS = [
  { href: "/archive", label: "归档" },
  { href: "/notes", label: "碎碎念" },
  { href: "/about", label: "关于" },
  { href: "/privacy", label: "隐私政策" },
];

export function Footer() {
  const currentYear = new Date().getFullYear();
  const [navPages, setNavPages] = useState<NavPage[]>([]);
  const { settings } = useSiteSettings();

  useEffect(() => {
    fetchNavPages().then(setNavPages).catch(() => {});
  }, []);

  const displayText = settings.footer_text || `© ${currentYear} Monolith. 使用 Hono + Vite 构建，部署于 Cloudflare 边缘。`;
  const rssEnabled = settings.rss_enabled !== "false";

  return (
    <footer className="app-footer mt-auto border-t border-border/40">
      <AnimateIn animation="animate-fade-in" className="mx-auto flex max-w-[1440px] flex-col items-center gap-[12px] pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pt-[28px] pb-[max(28px,env(safe-area-inset-bottom))] lg:pl-[max(40px,env(safe-area-inset-left))] lg:pr-[max(40px,env(safe-area-inset-right))]">
        <nav aria-label="页脚导航" className="flex flex-wrap items-center justify-center gap-x-[16px] gap-y-[6px]">
          {STATIC_FOOTER_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-[36px] items-center text-[13px] text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {item.label}
            </Link>
          ))}
          {rssEnabled && (
            <a
              href="/rss.xml"
              className="inline-flex min-h-[36px] items-center gap-[5px] text-[13px] text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              title="订阅 RSS 全文源"
            >
              <Icon name="rss" className="h-[13px] w-[13px]" />
              <span>RSS 订阅</span>
            </a>
          )}
          {navPages.map((p) => (
            <Link
              key={p.slug}
              href={`/page/${p.slug}`}
              className="inline-flex min-h-[36px] items-center text-[13px] text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {p.title}
            </Link>
          ))}
        </nav>
        <NewsletterBox variant="footer" />
        <p className="text-center text-[12px] text-muted-foreground">{displayText}</p>
        <EdgeBadge />
      </AnimateIn>
    </footer>
  );
}
