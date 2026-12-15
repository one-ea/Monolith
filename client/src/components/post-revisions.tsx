import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import {
  fetchPostRevisionDiff,
  fetchPostRevisions,
  type RevisionDetail,
  type RevisionList,
  type RevisionSummary,
} from "@/lib/api";
import { renderMarkdown, renderMarkdownAsync, hasMathFormula, isKatexLoaded } from "@/lib/markdown";
import { handleCopyCodeClick } from "@/lib/copy-code";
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
  // 请求归属：连续点选两个版本时，只有最后一次选择的响应可以更新界面。
  // 先发出、后返回的旧响应会被丢弃，否则会出现「选中 B、却显示 A 的改动」。
  const requestSeq = useRef(0);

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
    const seq = ++requestSeq.current;
    setSelected(revision);
    setDetail(null);
    setError("");
    setLoading(true);
    try {
      const data = await fetchPostRevisionDiff(slug, revision.id);
      if (seq !== requestSeq.current) return;
      setDetail(data);
    } catch {
      if (seq !== requestSeq.current) return;
      setError("没能载入这一版的改动，请稍后再试。");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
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
        <Icon name="history" className="h-[15px] w-[15px] shrink-0 text-muted-foreground" />
        <span className="text-[13px] font-medium text-foreground">修订历史</span>
        <span className="text-[12px] text-muted-foreground">
          {list.versions.length} 版 · 最近存档 {lastSaved}
        </span>
        <Icon name="chevron-down" className={`ml-auto h-[14px] w-[14px] text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="border-t border-border/20 px-[16px] py-[14px]">
          <ul className="flex flex-col">
            {list.versions.map((revision, index) => {
              const isSelected = selected?.id === revision.id;
              // 用服务端按内容比较的标志，而不是净字数：等长改写的净字数也是 0，但正文并不一致
              const isCurrent = index === 0 && list.currentMatchesLatest;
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
                    <Icon name="chevron-right" className={`h-[14px] w-[14px] shrink-0 text-muted-foreground transition-transform ${isSelected ? "rotate-90" : ""}`} />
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
            className="inline-flex min-h-[44px] items-center rounded-md px-[8px] text-[12px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[36px]"
          >
            {showUnchanged ? "折叠未改动的段落" : `显示 ${unchanged} 段未改动内容`}
          </button>
        )}
      </div>

      {detail.diff.truncated && (
        <p className="rounded-md border border-border/20 bg-muted/40 px-[12px] py-[8px] text-[12px] text-muted-foreground">
          这一版与当前之间的改动范围很大，没有逐段细分，下面整块列出两边的全部段落。
        </p>
      )}

      {/* 对比块里的代码块同样带「复制」按钮，点击交给与正文相同的处理函数 */}
      <div className="flex flex-col gap-[8px]" onClick={handleCopyCodeClick}>
        {detail.diff.changes
          .filter((change) => change.kind !== "unchanged" || showUnchanged)
          .map((change, index) => <ChangeBlock key={`${change.kind}-${change.oldIndex ?? change.newIndex}-${index}`} change={change} />)}
      </div>
    </div>
  );
}

/** 单个段落的呈现。走与正文相同的 Markdown 渲染器（含 DOMPurify 净化），排版保持一致；
    增删只用左侧色条与底色区分，删除的段落整体变淡——不给代码块和标题加删除线。
    含公式的段落走与正文一致的异步流程：同步渲染先上屏，KaTeX 加载完成后重绘。 */
function ChangeBlock({ change }: { change: RevisionChange }) {
  const tone =
    change.kind === "added"
      ? "border-l-success bg-success-container/40"
      : change.kind === "removed"
        ? "border-l-destructive bg-destructive/10 opacity-70"
        : "border-l-border bg-background/30";
  const label = change.kind === "added" ? "新增" : change.kind === "removed" ? "删除" : "未改动";
  const [html, setHtml] = useState(() => renderMarkdown(change.text));

  useEffect(() => {
    // 同步结果先上屏；旧快照可能含公式而当前正文没有——KaTeX 不因此加载。
    setHtml(renderMarkdown(change.text));
    if (!hasMathFormula(change.text) || isKatexLoaded()) return;
    let cancelled = false;
    void renderMarkdownAsync(change.text)
      .then((rendered) => {
        if (!cancelled) setHtml(rendered);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [change.text]);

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
