import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { LoadErrorNotice, StatusBanner } from "@/components/status-notice";
import {
  fetchAdminAudit,
  rebuildLinkGraphIndex,
  runAdminAudit,
  saveAuditDigestConfig,
  saveAuditIgnoreDomains,
  sendTestAuditDigest,
  setAuditIssueIgnored,
  type AuditDigestConfig,
  type AuditIssue,
  type AuditIssueType,
  type AuditRun,
} from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

type FilterGroup = "all" | "broken" | "review" | "quality";

interface AuditSummaryMeta {
  truncatedUrls?: number;
  ignoredDomainCount?: number;
  staleDays?: number;
  durationMs?: number;
  uniqueUrlsDiscovered?: number;
  totalSafeUrls?: number;
}

const ISSUE_META: Record<AuditIssueType, { label: string; group: Exclude<FilterGroup, "all">; className: string }> = {
  broken_link: {
    label: "死链",
    group: "broken",
    className: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  },
  broken_image: {
    label: "坏图",
    group: "broken",
    className: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  },
  broken_wikilink: {
    label: "断双链",
    group: "broken",
    className: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  },
  review_link: {
    label: "待复核",
    group: "review",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  stale_post: {
    label: "旧文",
    group: "quality",
    className: "border-border bg-muted text-foreground",
  },
  missing_excerpt: {
    label: "缺摘要",
    group: "quality",
    className: "border-border bg-muted text-foreground",
  },
  missing_image_alt: {
    label: "缺 alt",
    group: "quality",
    className: "border-border bg-muted text-foreground",
  },
};

function parseSummary(raw: string): AuditSummaryMeta {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as AuditSummaryMeta) : {};
  } catch {
    return {};
  }
}

function extractHostname(target: string): string | null {
  if (!/^https?:\/\//i.test(target)) return null;
  try {
    const host = new URL(target).hostname.toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}

function isExternalUrl(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

export function AdminAudit() {
  const { dateSettings } = useSiteSettings();
  const [runs, setRuns] = useState<AuditRun[]>([]);
  const [currentRun, setCurrentRun] = useState<AuditRun | null>(null);
  const [issues, setIssues] = useState<AuditIssue[]>([]);
  const [ignoreDomains, setIgnoreDomains] = useState<string[]>([]);
  const [domainInput, setDomainInput] = useState("");
  const [digestConfig, setDigestConfig] = useState<AuditDigestConfig>({
    enabled: false,
    email: "",
    resendConfigured: false,
    webhookConfigured: false,
  });
  const [digestEmailInput, setDigestEmailInput] = useState("");
  const [savingDigest, setSavingDigest] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [rebuildingGraph, setRebuildingGraph] = useState(false);

  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [savingDomains, setSavingDomains] = useState(false);
  const [updatingIssueId, setUpdatingIssueId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const [filter, setFilter] = useState<FilterGroup>("all");
  const [showIgnored, setShowIgnored] = useState(false);

  const loadAudit = useCallback(async (runId?: number) => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await fetchAdminAudit(runId);
      setRuns(data.runs);
      setCurrentRun(data.current?.run ?? null);
      setIssues(data.current?.issues ?? []);
      setIgnoreDomains(data.ignoreDomains);
      if (data.digestConfig) {
        setDigestConfig(data.digestConfig);
        setDigestEmailInput(data.digestConfig.email);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "巡检报告加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "石碑风化报告 | Monolith";
    void loadAudit();
  }, [loadAudit]);

  const handleRunAudit = async () => {
    setRunning(true);
    setNotice(null);
    try {
      const data = await runAdminAudit();
      setRuns(data.runs);
      setCurrentRun(data.run);
      setIssues(data.issues);
      setIgnoreDomains(data.ignoreDomains);
      setNotice({
        text: `巡检完成：检测 ${data.run.checkedUrls} 个外链，发现 ${data.run.brokenCount} 项断链、${data.run.reviewCount} 项待复核。`,
        tone: "success",
      });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "巡检执行失败", tone: "error" });
    } finally {
      setRunning(false);
    }
  };

  const handleToggleIgnore = async (issue: AuditIssue) => {
    setUpdatingIssueId(issue.id);
    setNotice(null);
    try {
      const nextIgnored = !issue.ignored;
      const { issue: updated } = await setAuditIssueIgnored(issue.id, nextIgnored);
      setIssues((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setNotice({
        text: nextIgnored ? "已忽略该问题" : "已恢复显示该问题",
        tone: "success",
      });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "更新状态失败", tone: "error" });
    } finally {
      setUpdatingIssueId(null);
    }
  };

  const persistDomains = async (nextList: string[], successMessage: string) => {
    setSavingDomains(true);
    setNotice(null);
    try {
      const data = await saveAuditIgnoreDomains(nextList);
      setIgnoreDomains(data.ignoreDomains);
      setNotice({ text: successMessage, tone: "success" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存忽略域名失败", tone: "error" });
    } finally {
      setSavingDomains(false);
    }
  };

  const handleAddDomain = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = domainInput.trim();
    if (!trimmed) return;
    await persistDomains([...ignoreDomains, trimmed], "已更新忽略域名白名单");
    setDomainInput("");
  };

  const handleRemoveDomain = async (domain: string) => {
    await persistDomains(
      ignoreDomains.filter((item) => item !== domain),
      `已移除域名 ${domain}`,
    );
  };

  const handleIgnoreIssueDomain = async (target: string) => {
    const host = extractHostname(target);
    if (!host) return;
    if (ignoreDomains.includes(host)) {
      setNotice({ text: `${host} 已在忽略域名白名单中`, tone: "success" });
      return;
    }
    await persistDomains([...ignoreDomains, host], `已将 ${host} 加入忽略域名白名单`);
  };

  const handleSaveDigest = async (nextEnabled?: boolean) => {
    setSavingDigest(true);
    setNotice(null);
    try {
      const enabled = nextEnabled ?? digestConfig.enabled;
      const data = await saveAuditDigestConfig({ enabled, email: digestEmailInput.trim() });
      setDigestConfig(data.digestConfig);
      setDigestEmailInput(data.digestConfig.email);
      setNotice({ text: "周报推送配置已保存", tone: "success" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存周报配置失败", tone: "error" });
    } finally {
      setSavingDigest(false);
    }
  };

  const handleTestDigest = async () => {
    setSendingDigest(true);
    setNotice(null);
    try {
      const res = await sendTestAuditDigest();
      if (res.emailSent || res.webhookSent > 0) {
        setNotice({
          text: `测试周报已发送：邮件 ${res.emailSent ? "成功" : "跳过"}，Webhook ${res.webhookSent} 条成功`,
          tone: "success",
        });
      } else {
        setNotice({
          text: "未配置可用投递通道（请确认 RESEND 密钥 + 接收邮箱，或有效的 HTTPS Webhook 地址）",
          tone: "error",
        });
      }
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "发送测试周报失败", tone: "error" });
    } finally {
      setSendingDigest(false);
    }
  };

  const handleRebuildGraph = async () => {
    setRebuildingGraph(true);
    setNotice(null);
    try {
      const res = await rebuildLinkGraphIndex();
      setNotice({
        text: `双向链接索引重建完成：扫描 ${res.indexedPosts} 篇文章，写入 ${res.totalEdges} 条引用边`,
        tone: "success",
      });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "重建索引失败", tone: "error" });
    } finally {
      setRebuildingGraph(false);
    }
  };

  const summaryMeta = useMemo(
    () => (currentRun ? parseSummary(currentRun.summaryJson) : {}),
    [currentRun],
  );

  const visibleIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (!showIgnored && issue.ignored) return false;
      if (filter === "all") return true;
      return ISSUE_META[issue.type]?.group === filter;
    });
  }, [filter, issues, showIgnored]);

  const counts = useMemo(() => {
    let broken = 0;
    let review = 0;
    let quality = 0;
    let ignored = 0;
    for (const issue of issues) {
      if (issue.ignored) {
        ignored += 1;
        continue;
      }
      const group = ISSUE_META[issue.type]?.group;
      if (group === "broken") broken += 1;
      else if (group === "review") review += 1;
      else quality += 1;
    }
    return { broken, review, quality, ignored, active: broken + review + quality };
  }, [issues]);

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-6 px-4 pt-6 pb-12 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name="hourglass" className="h-5 w-5 text-foreground" />
            <h1 className="font-heading text-[24px] font-semibold tracking-[-0.02em] text-foreground">
              石碑风化报告
            </h1>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            每周一 04:00 UTC 自动巡检已发布文章的外链、图片、双链与内容新鲜度，也可随时手动触发。
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {runs.length > 0 && (
            <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <span className="shrink-0">历史记录</span>
              <select
                aria-label="选择历史巡检记录"
                value={currentRun?.id ?? ""}
                onChange={(event) => {
                  const id = Number.parseInt(event.target.value, 10);
                  if (Number.isInteger(id) && id > 0) void loadAudit(id);
                }}
                className="min-h-[44px] rounded-md border border-border bg-card px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[38px]"
              >
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    #{run.id} · {formatSiteDate(run.startedAt, dateSettings)} · {run.trigger === "cron" ? "自动" : "手动"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            type="button"
            onClick={() => void handleRunAudit()}
            disabled={running}
            className="min-h-[44px] gap-2 sm:min-h-[38px]"
          >
            <Icon name="refresh" className={`h-4 w-4 ${running ? "animate-spin" : ""}`} />
            {running ? "巡检中…" : "立即巡检"}
          </Button>
        </div>
      </div>

      {notice && <StatusBanner tone={notice.tone}>{notice.text}</StatusBanner>}
      {loadError && <LoadErrorNotice message={loadError} onRetry={() => void loadAudit(currentRun?.id)} />}

      {summaryMeta.truncatedUrls && summaryMeta.truncatedUrls > 0 ? (
        <StatusBanner tone="error">
          单轮受 Workers 子请求预算限制仅探测前 {currentRun?.checkedUrls ?? 40} 个安全外链，另有{" "}
          {summaryMeta.truncatedUrls} 个外链未纳入本轮检测；可将高频或防爬虫域名加入下方忽略白名单。
        </StatusBanner>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>死链 / 断链</span>
            <Icon name="alert-triangle" className="h-4 w-4 text-red-700 dark:text-red-300" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {currentRun ? counts.broken : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>需人工复核</span>
            <Icon name="shield" className="h-4 w-4 text-amber-800 dark:text-amber-300" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {currentRun ? counts.review : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>内容待修</span>
            <Icon name="clock" className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {currentRun ? counts.quality : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>已检测外链</span>
            <Icon name="link2" className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {currentRun ? currentRun.checkedUrls : "—"}
          </p>
        </Card>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "all", label: `全部 (${counts.active})` },
                { key: "broken", label: `死链/断链 (${counts.broken})` },
                { key: "review", label: `待复核 (${counts.review})` },
                { key: "quality", label: `内容待修 (${counts.quality})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-[36px] rounded-md border px-3 text-[12px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowIgnored((prev) => !prev)}
            className="flex min-h-[36px] items-center gap-1.5 self-start rounded-md border border-border bg-background px-3 text-[12px] text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:self-auto"
          >
            <Icon name={showIgnored ? "eye-off" : "eye"} className="h-3.5 w-3.5" />
            {showIgnored ? "隐藏已忽略" : `显示已忽略 (${counts.ignored})`}
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-[13px] text-muted-foreground">正在加载巡检报告…</div>
        ) : !currentRun ? (
          <div className="py-12 text-center">
            <Icon name="check-circle" className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-3 text-[14px] font-medium text-foreground">还没有巡检记录</p>
            <p className="mt-1 text-[13px] text-muted-foreground">点击右上角「立即巡检」生成第一份石碑风化报告。</p>
          </div>
        ) : visibleIssues.length === 0 ? (
          <div className="py-12 text-center">
            <Icon name="check-circle" className="mx-auto h-7 w-7 text-emerald-700 dark:text-emerald-400" />
            <p className="mt-3 text-[14px] font-medium text-foreground">当前筛选下没有待处理问题</p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              共扫描 {currentRun.totalPosts} 篇已发布文章
              {summaryMeta.durationMs !== undefined ? ` · 耗时 ${summaryMeta.durationMs}ms` : ""}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {visibleIssues.map((issue) => {
              const meta = ISSUE_META[issue.type];
              const host = extractHostname(issue.target);
              return (
                <div
                  key={issue.id}
                  className={`flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between ${
                    issue.ignored ? "bg-muted/25" : ""
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={meta.className}>
                        {meta.label}
                      </Badge>
                      {issue.statusCode !== null && (
                        <Badge variant="outline" className="border-border bg-muted text-foreground">
                          HTTP {issue.statusCode}
                        </Badge>
                      )}
                      {issue.ignored && (
                        <Badge variant="outline" className="border-border bg-background text-muted-foreground">
                          已忽略
                        </Badge>
                      )}
                      <Link
                        href={`/admin/editor/${encodeURIComponent(issue.postSlug)}`}
                        className="text-[13px] font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        {issue.postTitle || issue.postSlug}
                      </Link>
                    </div>

                    <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
                      <span className="break-all font-mono text-foreground">{issue.target}</span>
                      {isExternalUrl(issue.target) && (
                        <a
                          href={issue.target}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="在新标签页打开目标链接"
                          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <Icon name="external-link" className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>

                    <p className="text-[12px] text-muted-foreground">{issue.detail}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <Link
                      href={`/admin/editor/${encodeURIComponent(issue.postSlug)}`}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-[12px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <Icon name="edit-3" className="h-3.5 w-3.5" />
                      编辑
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updatingIssueId === issue.id}
                      onClick={() => void handleToggleIgnore(issue)}
                      className="min-h-[36px] gap-1.5 text-[12px]"
                    >
                      <Icon name={issue.ignored ? "eye" : "eye-off"} className="h-3.5 w-3.5" />
                      {issue.ignored ? "恢复" : "忽略"}
                    </Button>
                    {host && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={savingDomains}
                        onClick={() => void handleIgnoreIssueDomain(issue.target)}
                        className="min-h-[36px] gap-1.5 text-[12px]"
                      >
                        <Icon name="shield" className="h-3.5 w-3.5" />
                        忽略域名
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Icon name="shield" className="h-4 w-4 text-foreground" />
          <h2 className="text-[15px] font-semibold text-foreground">忽略域名白名单</h2>
        </div>
        <p className="mt-1 text-[12px] text-muted-foreground">
          白名单内的域名及子域名会在巡检时直接跳过（例如填写{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">example.com</code>{" "}
          会同时跳过{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">docs.example.com</code>
          ，上限 100 项）。
        </p>

        <form onSubmit={handleAddDomain} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input
            value={domainInput}
            onChange={(event) => setDomainInput(event.target.value)}
            placeholder="例如 github.com 或 *.example.com"
            aria-label="添加忽略域名"
            className="min-h-[44px] flex-1 sm:min-h-[38px]"
          />
          <Button
            type="submit"
            disabled={savingDomains || !domainInput.trim()}
            className="min-h-[44px] gap-1.5 sm:min-h-[38px]"
          >
            <Icon name="plus" className="h-4 w-4" />
            添加域名
          </Button>
        </form>

        {ignoreDomains.length === 0 ? (
          <p className="mt-4 text-[12px] text-muted-foreground">暂未配置忽略域名。</p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {ignoreDomains.map((domain) => (
              <span
                key={domain}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1 text-[12px] text-foreground"
              >
                <span className="font-mono">{domain}</span>
                <button
                  type="button"
                  disabled={savingDomains}
                  onClick={() => void handleRemoveDomain(domain)}
                  aria-label={`移除忽略域名 ${domain}`}
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon name="mail" className="h-4 w-4 text-foreground" />
              <h2 className="text-[15px] font-semibold text-foreground">周报推送（Cron）</h2>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={digestConfig.enabled}
              disabled={savingDigest}
              onClick={() => void handleSaveDigest(!digestConfig.enabled)}
              className={`min-h-[34px] rounded-md border px-3 text-[12px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                digestConfig.enabled
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              {digestConfig.enabled ? "已开启" : "已关闭"}
            </button>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            每周一巡检完成后自动推送聚合摘要（仅含计数与后台链接，绝不含受锁文章路径）。
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-foreground">
              Resend：{digestConfig.resendConfigured ? "已就绪" : "未配置"}
            </span>
            <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-foreground">
              Webhook：{digestConfig.webhookConfigured ? "已就绪" : "未配置"}
            </span>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveDigest();
            }}
            className="mt-4 flex flex-col gap-2 sm:flex-row"
          >
            <Input
              type="email"
              value={digestEmailInput}
              onChange={(event) => setDigestEmailInput(event.target.value)}
              placeholder="接收周报的管理员邮箱（可选）"
              aria-label="周报接收邮箱"
              className="min-h-[44px] flex-1 sm:min-h-[38px]"
            />
            <Button
              type="submit"
              variant="outline"
              disabled={savingDigest}
              className="min-h-[44px] sm:min-h-[38px]"
            >
              保存邮箱
            </Button>
          </form>
          <div className="mt-3">
            <Button
              type="button"
              variant="outline"
              disabled={sendingDigest || !currentRun}
              loading={sendingDigest}
              onClick={() => void handleTestDigest()}
              className="min-h-[40px] gap-1.5 text-[12px]"
            >
              发送测试周报
            </Button>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Icon name="link2" className="h-4 w-4 text-foreground" />
            <h2 className="text-[15px] font-semibold text-foreground">双向链接索引表</h2>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            文章保存、发布或恢复快照时自动同步{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">post_links</code>
            ；存量迁移后可点下方按钮一键回填，减少图谱读取压力。
          </p>
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              disabled={rebuildingGraph}
              loading={rebuildingGraph}
              onClick={() => void handleRebuildGraph()}
              className="min-h-[44px] gap-1.5 sm:min-h-[38px]"
            >
              <Icon name="refresh" className="h-4 w-4" />
              重建双链索引
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
