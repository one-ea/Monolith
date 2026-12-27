import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { LoadErrorNotice, StatusBanner } from "@/components/status-notice";
import {
  approveAdminWebmention,
  deleteAdminWebmention,
  fetchAdminWebmentions,
  rejectAdminWebmention,
  sendAdminWebmentions,
  updateAdminWebmentionSettings,
  type AdminWebmentionsPayload,
  type WebmentionOutboxStatus,
  type WebmentionStatus,
} from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

type StatusFilter = "all" | WebmentionStatus;

const STATUS_META: Record<WebmentionStatus, { label: string; className: string }> = {
  pending: {
    label: "待审核",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  approved: {
    label: "已展示",
    className: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  rejected: {
    label: "已拒绝",
    className: "border-border bg-muted text-muted-foreground",
  },
};

const OUTBOX_META: Record<WebmentionOutboxStatus, { label: string; className: string }> = {
  sent: {
    label: "已发送",
    className: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  no_endpoint: {
    label: "无端点",
    className: "border-border bg-muted text-muted-foreground",
  },
  failed: {
    label: "失败",
    className: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  },
};

export function AdminWebmentions() {
  const { dateSettings } = useSiteSettings();
  const [data, setData] = useState<AdminWebmentionsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [savingSettings, setSavingSettings] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadData = useCallback(async (status: StatusFilter) => {
    setLoading(true);
    setLoadError("");
    try {
      const payload = await fetchAdminWebmentions(status);
      setData(payload);
      setSelectedSlug((prev) => {
        if (prev && payload.eligiblePosts.some((p) => p.slug === prev)) return prev;
        return payload.eligiblePosts[0]?.slug || "";
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "加载 Webmention 数据失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "Webmention 管理 | Monolith";
    void loadData(statusFilter);
  }, [loadData, statusFilter]);

  const handleToggle = async (
    key: "webmention_enabled" | "webmention_outbound_enabled",
    nextValue: boolean,
  ) => {
    setSavingSettings(true);
    setNotice(null);
    try {
      await updateAdminWebmentionSettings({ [key]: nextValue });
      setNotice({ text: "Webmention 配置已保存。", tone: "success" });
      await loadData(statusFilter);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存配置失败", tone: "error" });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSend = async () => {
    if (!selectedSlug) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await sendAdminWebmentions(selectedSlug);
      setNotice({
        text: `扫描 ${res.scanned} 个外链：发送成功 ${res.sent}，无端点 ${res.noEndpoint}，失败 ${res.failed}。`,
        tone: res.failed > 0 && res.sent === 0 ? "error" : "success",
      });
      await loadData(statusFilter);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "发送失败", tone: "error" });
    } finally {
      setSending(false);
    }
  };

  const handleAction = async (id: number, action: "approve" | "reject" | "delete") => {
    if (action === "delete" && !window.confirm("确定删除这条 Webmention 记录吗？")) return;
    setBusyId(id);
    setNotice(null);
    try {
      if (action === "approve") await approveAdminWebmention(id);
      else if (action === "reject") await rejectAdminWebmention(id);
      else await deleteAdminWebmention(id);
      setNotice({
        text: action === "approve" ? "已通过并公开展示。" : action === "reject" ? "已标记为拒绝。" : "已删除记录。",
        tone: "success",
      });
      await loadData(statusFilter);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "操作失败", tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const stats = data?.stats;
  const config = data?.config;

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-6 px-4 pt-6 pb-12 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name="globe" className="h-5 w-5 text-foreground" />
            <h1 className="font-heading text-[24px] font-semibold tracking-[-0.02em] text-foreground">
              Webmention
            </h1>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            基于 W3C Webmention 标准接收并审核外部引用，并可安全扫描公开无锁文章外链主动推送通知。
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={loading}
          onClick={() => void loadData(statusFilter)}
          className="min-h-[44px] gap-2 sm:min-h-[38px]"
        >
          <Icon name="refresh" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          刷新队列
        </Button>
      </div>

      {notice && <StatusBanner tone={notice.tone}>{notice.text}</StatusBanner>}
      {loadError && <LoadErrorNotice message={loadError} onRetry={() => void loadData(statusFilter)} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>待审核</span>
            <Icon name="alert-triangle" className="h-4 w-4 text-amber-800 dark:text-amber-300" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.pending : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>已展示</span>
            <Icon name="check-circle" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.approved : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>已拒绝</span>
            <Icon name="x" className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.rejected : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>外发成功</span>
            <Icon name="send" className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.outboxSent : "—"}
          </p>
        </Card>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Icon name="shield" className="h-4 w-4 text-foreground" />
          <h2 className="text-[15px] font-semibold text-foreground">功能开关</h2>
        </div>

        <div className="mt-4 divide-y divide-border">
          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-foreground">接收 Webmention</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                开启后开放 <code className="font-mono">POST /api/webmentions</code>，审核通过的提及会展示在对应文章底部。
              </p>
            </div>
            <Button
              type="button"
              variant={config?.webmentionEnabled ? "primary" : "outline"}
              disabled={savingSettings || !config}
              onClick={() => void handleToggle("webmention_enabled", !config?.webmentionEnabled)}
              className="min-h-[40px] shrink-0 px-4 text-[13px]"
            >
              {config?.webmentionEnabled ? "已开启" : "已关闭"}
            </Button>
          </div>

          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-foreground">发布公开文章时自动发送</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                异步扫描前 10 个安全外链并发现 <code className="font-mono">rel=&quot;webmention&quot;</code> 端点（跳过受锁文章）。
              </p>
            </div>
            <Button
              type="button"
              variant={config?.outboundEnabled ? "primary" : "outline"}
              disabled={savingSettings || !config}
              onClick={() => void handleToggle("webmention_outbound_enabled", !config?.outboundEnabled)}
              className="min-h-[40px] shrink-0 px-4 text-[13px]"
            >
              {config?.outboundEnabled ? "已开启" : "已关闭"}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon name="send" className="h-4 w-4 text-foreground" />
            <h2 className="text-[15px] font-semibold text-foreground">手动发送 Webmention</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <Icon name="lock-keyhole" className="h-3.5 w-3.5" />
            仅公开无锁文章可选
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="选择要扫描外链的公开文章"
            value={selectedSlug}
            onChange={(event) => setSelectedSlug(event.target.value)}
            disabled={!data || data.eligiblePosts.length === 0}
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[40px]"
          >
            {(!data || data.eligiblePosts.length === 0) ? (
              <option value="">暂无可用文章</option>
            ) : (
              data.eligiblePosts.map((post) => (
                <option key={post.slug} value={post.slug}>
                  {post.title}
                </option>
              ))
            )}
          </select>
          <Button
            type="button"
            disabled={sending || !selectedSlug}
            onClick={() => void handleSend()}
            className="min-h-[44px] shrink-0 gap-1.5 px-5 sm:min-h-[40px]"
          >
            <Icon name="send" className="h-4 w-4" />
            {sending ? "发送中…" : "扫描外链并发送"}
          </Button>
        </div>

        {data && data.outbox.length > 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="text-[12px] font-semibold text-muted-foreground">最近外发记录</h3>
            <div className="mt-2 divide-y divide-border">
              {data.outbox.slice(0, 12).map((row) => {
                const meta = OUTBOX_META[row.status];
                return (
                  <div key={row.id} className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={meta.className}>
                          {meta.label}
                        </Badge>
                        <span className="font-mono text-[12px] text-muted-foreground">{row.postSlug}</span>
                      </div>
                      <p className="mt-1 break-all font-mono text-[12px] text-foreground">{row.targetUrl}</p>
                      <p className="text-[12px] text-muted-foreground">{row.detail}</p>
                    </div>
                    <span className="shrink-0 text-[12px] text-muted-foreground">
                      {formatSiteDate(row.sentAt, dateSettings)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          {(
            [
              { key: "all", label: `全部 (${stats?.total ?? 0})` },
              { key: "pending", label: `待审核 (${stats?.pending ?? 0})` },
              { key: "approved", label: `已展示 (${stats?.approved ?? 0})` },
              { key: "rejected", label: `已拒绝 (${stats?.rejected ?? 0})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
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

        {loading ? (
          <div className="py-12 text-center text-[13px] text-muted-foreground">正在加载审核队列…</div>
        ) : !data || data.items.length === 0 ? (
          <div className="py-12 text-center">
            <Icon name="globe" className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-3 text-[14px] font-medium text-foreground">当前筛选下没有 Webmention</p>
            <p className="mt-1 text-[12px] text-muted-foreground">外部站点通过校验后提交的引用会出现在这里等待审核。</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {data.items.map((item) => {
              const meta = STATUS_META[item.status];
              return (
                <div key={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={meta.className}>
                        {meta.label}
                      </Badge>
                      <span className="text-[13px] font-medium text-foreground">
                        {item.authorName || "未知来源"}
                      </span>
                      <span className="text-[12px] text-muted-foreground">提及</span>
                      <Link
                        href={`/posts/${encodeURIComponent(item.postSlug)}`}
                        className="font-mono text-[12px] text-foreground underline-offset-4 hover:underline"
                      >
                        /posts/{item.postSlug}
                      </Link>
                    </div>

                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer ugc nofollow"
                      className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      <span className="break-all">{item.sourceTitle || item.sourceUrl}</span>
                      <Icon name="external-link" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </a>
                    {item.excerpt && (
                      <p className="text-[12px] leading-[1.6] text-muted-foreground">{item.excerpt}</p>
                    )}
                    <p className="break-all font-mono text-[11px] text-muted-foreground">
                      {item.sourceUrl} · {formatSiteDate(item.createdAt, dateSettings)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {item.status !== "approved" && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleAction(item.id, "approve")}
                        className="min-h-[36px] gap-1 text-[12px]"
                      >
                        <Icon name="check" className="h-3.5 w-3.5" />
                        通过
                      </Button>
                    )}
                    {item.status !== "rejected" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleAction(item.id, "reject")}
                        className="min-h-[36px] gap-1 text-[12px]"
                      >
                        <Icon name="x" className="h-3.5 w-3.5" />
                        拒绝
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => void handleAction(item.id, "delete")}
                      className="min-h-[36px] gap-1 text-[12px] text-red-700 hover:bg-red-500/10 dark:text-red-300"
                    >
                      <Icon name="trash" className="h-3.5 w-3.5" />
                      删除
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
