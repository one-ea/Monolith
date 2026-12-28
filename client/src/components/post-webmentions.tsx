import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { fetchPostWebmentions, type PublicWebmention } from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

export function PostWebmentions({ slug }: { slug: string }) {
  const { settings, dateSettings } = useSiteSettings();
  const [items, setItems] = useState<PublicWebmention[]>([]);

  const enabled = settings.webmention_enabled === "true";

  useEffect(() => {
    if (!enabled || !slug) {
      setItems([]);
      return;
    }
    let cancelled = false;
    fetchPostWebmentions(slug)
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, slug]);

  if (!enabled || items.length === 0) return null;

  return (
    <section
      aria-label="外部提及与引用"
      className="rounded-md border border-border bg-card p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="globe" className="h-4 w-4 text-foreground" />
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-foreground">
            外部提及与引用
          </h2>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          WEBMENTION · {items.length}
        </span>
      </div>

      <ul className="mt-4 divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              <span className="font-medium text-foreground">
                {item.authorName || extractDomain(item.sourceUrl)}
              </span>
              <span>·</span>
              <span className="font-mono">{extractDomain(item.sourceUrl)}</span>
              <span>·</span>
              <time dateTime={item.createdAt}>{formatSiteDate(item.createdAt, dateSettings)}</time>
            </div>
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer ugc nofollow"
              className="inline-flex max-w-full items-center gap-1.5 text-[14px] font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="truncate">{item.sourceTitle || item.sourceUrl}</span>
              <Icon name="external-link" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </a>
            {item.excerpt && (
              <p className="text-[13px] leading-[1.6] text-muted-foreground">{item.excerpt}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
