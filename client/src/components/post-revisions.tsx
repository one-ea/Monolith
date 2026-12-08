import { useCallback, useEffect, useState } from "react";
import { History, ChevronDown, ChevronRight } from "lucide-react";
import {
  fetchPostRevisionDiff,
  fetchPostRevisions,
  type RevisionDetail,
  type RevisionList,
  type RevisionSummary,
} from "@/lib/api";
import { renderMarkdown } from "@/lib/markdown";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";
import type { RevisionChange } from "@monolith/seo-core";

/**
 * 文章修订历史（S2）。
 * 列表只拿时间与字数；选定某版后才请求它与「当前正文」的逐段对比。
 * 对比方向固定为「那一版 → 现在」：读者关心的是这篇文章后来补了什么、删了什么。
 * 未改动的段落默认折叠，避免长文对比时把真正的改动淹没。
 */
export function PostRevisions({ slug }: { slug: string }) {
  const { dateSettings } = useSiteSettings();
  const [list, setList] = useState<RevisionList | null>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<RevisionSummary | null>(null);
  const [detail, setDetail] = useState<RevisionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showUnchanged, setShowUnchanged] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPostRevisions(slug)
      .then((data) => {
        if (!cancelled) setList(data);
      })
      .catch(() => {
        // 没有快照、文章受保护或请求失败：不展示入口，不打扰阅读
        if (!cancelled) setList(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const pick = useCallback(async (revision: RevisionSummary) => {
    setSelected(revision);
    setDetail(null);
    setError("");
    setLoading(true);
    try {
      const data = await fetchPostRevisionDiff(slug, revision.id);
      setDetail(data);
    } catch {
      setError("没能载入这一版的改动，请稍后再试。");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  // 没有任何快照，或接口不可用：整块不渲染
  if (!list || list.versions.length === 0) return null;

  const latest = list.versions[0];
  const lastSaved = formatSiteDate(latest.createdAt, dateSettings);

  return (
    <section className="mt-[40px] rounded-md border border-border/25 bg-card/20" aria-label="修订历史">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-[10px] px-[16px] py-[12px] text-left transition-colors hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <History className="h-[15px] w-[15px] shrink-0 text-muted-foreground" />
        <span className="text-[13px] font-medium text-foreground">修订历史</span>
        <span className="text-[12px] text-muted-foreground">
          {list.versions.length} 版 · 最近存档 {lastSaved}
        </span>
        <ChevronDown className={`ml-auto h-[14px] w-[14px] text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="border-t border-border/20 px-[16px] py-[14px]">
          <ul className="flex flex-col">
            {list.versions.map((revision, index) => {
              const isSelected = selected?.id === revision.id;
              const isCurrent = index === 0 && list.currentDelta === 0;
              return (
                <li key={revision.id}>
                  <button
                    type="button"
                    onClick={() => pick(revision)}
                    aria-pressed={isSelected}
                    className={`flex min-h-[44px] w-full items-center gap-[12px] rounded-md px-[10px] py-[8px] text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                      isSelected ? "bg-accent/50" : "hover:bg-accent/25"
                    }`}
                  >
                    <ChevronRight className={`h-[14px] w-[14px] shrink-0 text-muted-foreground transition-transform ${isSelected ? "rotate-90" : ""}`} />
                    <span className="shrink-0 font-mono text-[12px] tabular-nums text-foreground">
                      {formatSiteDate(revision.createdAt, dateSettings)}
                    </span>
                    <DeltaBadge delta={revision.delta} />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{revision.title}</span>
                    {isCurrent && (
                      <span className="shrink-0 rounded-sm bg-muted/60 px-[6px] py-[1px] font-mono text-[10px] text-muted-foreground">
                        与当前一致
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {selected && (
            <div className="mt-[12px] rounded-md border border-border/20 bg-background/40 p-[14px]" aria-live="polite">
              {loading && <p className="text-[12px] text-muted-foreground">正在载入改动…</p>}
              {error && <p className="text-[13px] text-destructive">{error}</p>}
              {detail && <RevisionDiffView detail={detail} showUnchanged={showUnchanged} onToggleUnchanged={() => setShowUnchanged((value) => !value)} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** 净增删字数：正数是扩写，负数是精简，0 是改了措辞但篇幅没变 */
function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) return <span className="shrink-0 text-[11px] text-muted-foreground">初版存档</span>;
  const label = delta === 0 ? "篇幅未变" : delta > 0 ? `+${delta} 字` : `${delta} 字`;
  return (
    <span
      className={`shrink-0 rounded-sm px-[6px] py-[1px] font-mono text-[10px] tabular-nums ${
        delta === 0 ? "bg-muted/60 text-muted-foreground" : delta > 0 ? "bg-success-container text-success" : "bg-warning-container text-warning"
      }`}
    >
      {label}
    </span>
  );
}

function RevisionDiffView({
  detail,
  showUnchanged,
  onToggleUnchanged,
}: {
  detail: RevisionDetail;
  showUnchanged: boolean;
  onToggleUnchanged: () => void;
}) {
  const unchanged = detail.diff.changes.filter((change) => change.kind === "unchanged").length;

  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <p className="text-[12px] text-muted-foreground">
          从这一版到现在：新增 <span className="text-foreground">{detail.diff.added}</span> 段，删除{" "}
          <span className="text-foreground">{detail.diff.removed}</span> 段
        </p>
        {unchanged > 0 && (
          <button
            type="button"
            onClick={onToggleUnchanged}
            aria-expanded={showUnchanged}
            className="min-h-[32px] rounded-md px-[8px] text-[12px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {showUnchanged ? "折叠未改动的段落" : `显示 ${unchanged} 段未改动内容`}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-[8px]">
        {detail.diff.changes
          .filter((change) => change.kind !== "unchanged" || showUnchanged)
          .map((change, index) => <ChangeBlock key={`${change.kind}-${change.oldIndex ?? change.newIndex}-${index}`} change={change} />)}
      </div>
    </div>
  );
}

/** 单个段落的呈现。走与正文相同的 Markdown 渲染器（含 DOMPurify 净化），排版保持一致；
    增删只用左侧色条与底色区分，删除的段落整体变淡——不给代码块和标题加删除线。 */
function ChangeBlock({ change }: { change: RevisionChange }) {
  const tone =
    change.kind === "added"
      ? "border-l-success bg-success-container/40"
      : change.kind === "removed"
        ? "border-l-destructive bg-destructive/10 opacity-70"
        : "border-l-border bg-background/30";
  const label = change.kind === "added" ? "新增" : change.kind === "removed" ? "删除" : "未改动";
  const html = renderMarkdown(change.text);

  return (
    <div className={`rounded-md border border-border/20 border-l-[3px] px-[14px] py-[10px] ${tone}`}>
      <span
        className={`mb-[6px] inline-block rounded-sm px-[5px] py-[1px] font-mono text-[10px] ${
          change.kind === "added" ? "bg-success-container text-success" : change.kind === "removed" ? "bg-destructive/15 text-destructive" : "bg-muted/60 text-muted-foreground"
        }`}
      >
        {label}
      </span>
      <div className="prose-monolith text-[14px]" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
