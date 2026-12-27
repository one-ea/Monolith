import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { fetchLinkGraph, type LinkGraphPayload } from "@/lib/api";
import { Icon } from "@/components/ui/icon";

interface PostBacklinksProps {
  currentSlug: string;
}

/**
 * 文章双向链接区块（引用与反向链接）。
 * 复用带 60s 缓存的 /api/graph，仅展示公开且未加锁的文章关系；无任何关联时隐藏。
 */
export function PostBacklinks({ currentSlug }: PostBacklinksProps) {
  const [graph, setGraph] = useState<LinkGraphPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLinkGraph()
      .then((data) => {
        if (!cancelled) setGraph(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const { outgoing, incoming } = useMemo(() => {
    if (!graph) return { outgoing: [], incoming: [] };
    const nodeMap = new Map(graph.nodes.map((node) => [node.slug, node]));
    const outNodes = graph.edges
      .filter((edge) => edge.source === currentSlug)
      .map((edge) => nodeMap.get(edge.target))
      .filter((node): node is NonNullable<typeof node> => Boolean(node));
    const inNodes = graph.edges
      .filter((edge) => edge.target === currentSlug)
      .map((edge) => nodeMap.get(edge.source))
      .filter((node): node is NonNullable<typeof node> => Boolean(node));
    return { outgoing: outNodes, incoming: inNodes };
  }, [currentSlug, graph]);

  if (outgoing.length === 0 && incoming.length === 0) return null;

  return (
    <section
      aria-label="引用与反向链接"
      className="mt-[32px] rounded-md border border-border/20 bg-card/12 p-[16px] sm:p-[20px]"
    >
      <div className="mb-[14px] flex items-center gap-[8px] font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
        <Icon name="link2" className="h-[13px] w-[13px]" />
        <span>Linked Notes · 双向链接</span>
      </div>

      <div className="grid gap-[16px] sm:grid-cols-2">
        {incoming.length > 0 && (
          <div>
            <h3 className="mb-[8px] text-[12px] font-medium text-muted-foreground">
              被以下文章引用 ({incoming.length})
            </h3>
            <ul className="space-y-[6px]">
              {incoming.map((node) => (
                <li key={node.slug}>
                  <Link
                    href={`/posts/${node.slug}`}
                    className="group flex min-h-[40px] items-center justify-between gap-[8px] rounded-md border border-border/18 bg-background/40 px-[10px] py-[8px] text-[13px] text-foreground transition-colors hover:border-border/45 hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 truncate">{node.title}</span>
                    <Icon name="arrow-left" className="h-[12px] w-[12px] shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-[2px]" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {outgoing.length > 0 && (
          <div>
            <h3 className="mb-[8px] text-[12px] font-medium text-muted-foreground">
              本文引用 ({outgoing.length})
            </h3>
            <ul className="space-y-[6px]">
              {outgoing.map((node) => (
                <li key={node.slug}>
                  <Link
                    href={`/posts/${node.slug}`}
                    className="group flex min-h-[40px] items-center justify-between gap-[8px] rounded-md border border-border/18 bg-background/40 px-[10px] py-[8px] text-[13px] text-foreground transition-colors hover:border-border/45 hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 truncate">{node.title}</span>
                    <Icon name="arrow-right" className="h-[12px] w-[12px] shrink-0 text-muted-foreground transition-transform group-hover:translate-x-[2px]" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
