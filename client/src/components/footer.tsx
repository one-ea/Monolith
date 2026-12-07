import { useEffect, useState } from "react";
import { Link } from "wouter";
import { AnimateIn } from "@/hooks/use-animate";
import { fetchNavPages, type NavPage } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";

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
    <p
      className="font-mono text-[11px] tracking-normal text-foreground-tertiary"
      title="本页由 Cloudflare 边缘节点实时交付，节点代码与往返时延因你的位置而异"
    >
      Served from {edge.colo} · edge {edge.ms}ms
    </p>
  );
}

export function Footer() {
  const currentYear = new Date().getFullYear();
  const [navPages, setNavPages] = useState<NavPage[]>([]);
  const { settings } = useSiteSettings();

  useEffect(() => {
    fetchNavPages().then(setNavPages);
  }, []);

  const displayText = settings.footer_text || `© ${currentYear} Monolith. 使用 Hono + Vite 构建，部署于 Cloudflare 边缘。`;

  return (
    <footer className="app-footer mt-auto border-t border-border/40">
      <AnimateIn animation="animate-fade-in" className="mx-auto flex max-w-[1440px] flex-col items-center gap-[12px] px-[20px] py-[28px] lg:px-[40px]">
        {navPages.length > 0 && (
          <nav className="flex flex-wrap items-center justify-center gap-x-[16px] gap-y-[4px]">
            {navPages.map((p) => (
              <Link
                key={p.slug}
                href={`/page/${p.slug}`}
                className="text-[13px] text-muted-foreground/60 transition-colors duration-200 hover:text-foreground"
              >
                {p.title}
              </Link>
            ))}
          </nav>
        )}
        <p className="text-[12px] text-muted-foreground/50">{displayText}</p>
        <EdgeBadge />
      </AnimateIn>
    </footer>
  );
}
