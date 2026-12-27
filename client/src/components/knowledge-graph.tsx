import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { fetchLinkGraph, type LinkGraphNode, type LinkGraphPayload } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { LoadErrorNotice } from "@/components/status-notice";

interface PositionedNode extends LinkGraphNode {
  x: number;
  y: number;
  radius: number;
}

const VIEW_W = 860;
const VIEW_H = 440;

/** 确定性斥力/引力简化布局：无需 D3 依赖，无随机抖动 */
function layoutGraph(graph: LinkGraphPayload): PositionedNode[] {
  const count = graph.nodes.length;
  if (count === 0) return [];
  const cx = VIEW_W / 2;
  const cy = VIEW_H / 2;
  const rx = Math.min(310, Math.max(150, count * 18));
  const ry = Math.min(155, Math.max(95, count * 10));

  const positions = graph.nodes.map((node, index) => {
    const degree = node.inDegree + node.outDegree;
    const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
    const ringScale = degree > 0 ? 0.65 + (index % 2) * 0.22 : 0.96;
    return {
      ...node,
      x: cx + Math.cos(angle) * rx * ringScale,
      y: cy + Math.sin(angle) * ry * ringScale,
      radius: Math.min(15, 6 + degree * 2),
    };
  });

  const indexMap = new Map(positions.map((node, idx) => [node.slug, idx]));
  // 轻量 45 步确定性松弛，将有边节点拉近、重叠节点推开
  for (let iter = 0; iter < 45; iter++) {
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const dx = positions[j].x - positions[i].x;
        const dy = positions[j].y - positions[i].y;
        const dist = Math.hypot(dx, dy) || 1;
        const minDist = 66;
        if (dist < minDist) {
          const push = ((minDist - dist) / dist) * 0.28;
          positions[i].x -= dx * push;
          positions[i].y -= dy * push;
          positions[j].x += dx * push;
          positions[j].y += dy * push;
        }
      }
    }
    for (const edge of graph.edges) {
      const a = indexMap.get(edge.source);
      const b = indexMap.get(edge.target);
      if (a === undefined || b === undefined) continue;
      const dx = positions[b].x - positions[a].x;
      const dy = positions[b].y - positions[a].y;
      const dist = Math.hypot(dx, dy) || 1;
      const target = 128;
      const pull = ((dist - target) / dist) * 0.06;
      positions[a].x += dx * pull;
      positions[a].y += dy * pull;
      positions[b].x -= dx * pull;
      positions[b].y -= dy * pull;
    }
    for (const node of positions) {
      node.x += (cx - node.x) * 0.015;
      node.y += (cy - node.y) * 0.015;
      node.x = Math.min(VIEW_W - 72, Math.max(72, node.x));
      node.y = Math.min(VIEW_H - 44, Math.max(44, node.y));
    }
  }

  return positions;
}

interface KnowledgeGraphProps {
  selectedTag?: string;
}

export function KnowledgeGraph({ selectedTag = "" }: KnowledgeGraphProps) {
  const [, setLocation] = useLocation();
  const [graph, setGraph] = useState<LinkGraphPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeSlug, setActiveSlug] = useState<string>("");

  const loadGraph = () => {
    setLoading(true);
    setError("");
    fetchLinkGraph()
      .then((data) => setGraph(data))
      .catch(() => setError("知识图谱加载失败，请稍后重试。"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadGraph();
  }, []);

  const nodes = useMemo(() => (graph ? layoutGraph(graph) : []), [graph]);
  const nodeMap = useMemo(() => new Map(nodes.map((node) => [node.slug, node])), [nodes]);
  const activeNode = activeSlug ? nodeMap.get(activeSlug) ?? null : null;

  const connectedSlugs = useMemo(() => {
    if (!activeSlug || !graph) return new Set<string>();
    const set = new Set<string>([activeSlug]);
    for (const edge of graph.edges) {
      if (edge.source === activeSlug) set.add(edge.target);
      if (edge.target === activeSlug) set.add(edge.source);
    }
    return set;
  }, [activeSlug, graph]);

  if (loading) {
    return <div className="h-[320px] animate-pulse rounded-md border border-border/20 bg-card/20" />;
  }
  if (error) {
    return <LoadErrorNotice message={error} onRetry={loadGraph} />;
  }
  if (!graph || graph.nodes.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border/25 bg-background/20 px-[20px] py-[48px] text-center text-[13px] text-muted-foreground">
        暂无可用于构建关系图的公开文章。
      </div>
    );
  }

  return (
    <div className="space-y-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px] text-[12px] text-muted-foreground">
        <span>
          共 {graph.nodes.length} 个公开节点 · {graph.edges.length} 条双向引用边
        </span>
        <span>
          在文章正文中使用 <code className="rounded bg-card px-[4px] py-[1px] font-mono text-[11px] text-foreground">[[文章-slug]]</code> 即可建立连接
        </span>
      </div>

      {/* 桌面/平板：交互式 SVG 图谱 */}
      <div className="hidden overflow-hidden rounded-md border border-border/25 bg-card/20 sm:block">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="block h-auto w-full"
          role="img"
          aria-label="文章双向链接关系图谱"
        >
          {graph.edges.map((edge) => {
            const source = nodeMap.get(edge.source);
            const target = nodeMap.get(edge.target);
            if (!source || !target) return null;
            const highlighted = activeSlug
              ? edge.source === activeSlug || edge.target === activeSlug
              : false;
            const dimmed = Boolean(activeSlug) && !highlighted;
            return (
              <line
                key={`${edge.source}->${edge.target}`}
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={highlighted ? "var(--primary)" : "var(--border)"}
                strokeWidth={highlighted ? 2.2 : 1.2}
                strokeOpacity={dimmed ? 0.18 : highlighted ? 0.92 : 0.6}
              />
            );
          })}

          {nodes.map((node) => {
            const tagMatched = !selectedTag || node.tags.includes(selectedTag);
            const isHighlighted = activeSlug ? connectedSlugs.has(node.slug) : tagMatched;
            const fill =
              node.slug === activeSlug
                ? "var(--primary)"
                : node.inDegree + node.outDegree > 0
                  ? "var(--foreground)"
                  : "var(--muted-foreground)";
            const label = node.title.length > 14 ? `${node.title.slice(0, 13)}…` : node.title;
            return (
              <g
                key={node.slug}
                transform={`translate(${node.x}, ${node.y})`}
                className="cursor-pointer"
                style={{ opacity: isHighlighted ? 1 : 0.28 }}
                tabIndex={0}
                role="link"
                aria-label={`${node.title}（${node.inDegree} 入链 / ${node.outDegree} 出链）`}
                onMouseEnter={() => setActiveSlug(node.slug)}
                onMouseLeave={() => setActiveSlug("")}
                onFocus={() => setActiveSlug(node.slug)}
                onBlur={() => setActiveSlug("")}
                onClick={() => setLocation(`/posts/${node.slug}`)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setLocation(`/posts/${node.slug}`);
                  }
                }}
              >
                <circle r={node.radius + 6} fill="transparent" />
                <circle
                  r={node.radius}
                  fill={fill}
                  stroke="var(--background)"
                  strokeWidth={2}
                />
                <text
                  y={node.radius + 15}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--foreground)"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 悬停节点详情条 */}
      {activeNode && (
        <div className="hidden items-center justify-between gap-[12px] rounded-md border border-border/30 bg-background/60 px-[14px] py-[10px] text-[13px] sm:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-foreground">{activeNode.title}</p>
            {activeNode.excerpt && (
              <p className="mt-[2px] truncate text-[12px] text-muted-foreground">{activeNode.excerpt}</p>
            )}
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            入 {activeNode.inDegree} · 出 {activeNode.outDegree}
          </span>
        </div>
      )}

      {/* 移动端：克制的连接度数列表 */}
      <div className="space-y-[8px] sm:hidden">
        {[...nodes]
          .sort((a, b) => (b.inDegree + b.outDegree) - (a.inDegree + a.outDegree))
          .map((node) => (
            <Link
              key={node.slug}
              href={`/posts/${node.slug}`}
              className="flex min-h-[48px] items-center justify-between gap-[10px] rounded-md border border-border/20 bg-card/20 px-[12px] py-[8px] text-[13px] text-foreground transition-colors hover:bg-accent/25"
            >
              <span className="min-w-0 truncate">{node.title}</span>
              <span className="inline-flex shrink-0 items-center gap-[4px] font-mono text-[11px] tabular-nums text-muted-foreground">
                <Icon name="link2" className="h-[11px] w-[11px]" />
                {node.inDegree + node.outDegree}
              </span>
            </Link>
          ))}
      </div>
    </div>
  );
}
