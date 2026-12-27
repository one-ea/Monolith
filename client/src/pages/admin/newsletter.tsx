import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { LoadErrorNotice, StatusBanner } from "@/components/status-notice";
import {
  deleteAdminSubscriber,
  fetchAdminNewsletter,
  sendAdminNewsletter,
  updateAdminNewsletterSettings,
  type AdminNewsletterPayload,
  type SubscriberStatus,
} from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

type StatusFilter = "all" | SubscriberStatus;

const STATUS_BADGE: Record<SubscriberStatus, { label: string; className: string }> = {
  active: {
    label: "已确认",
    className: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  pending: {
    label: "待确认",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  unsubscribed: {
    label: "已退订",
    className: "border-border bg-muted text-muted-foreground",
  },
};

export function AdminNewsletter() {
  const { dateSettings } = useSiteSettings();
  const [data, setData] = useState<AdminNewsletterPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [savingSettings, setSavingSettings] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadNewsletter = useCallback(async (status: StatusFilter, q: string) => {
    setLoading(true);
    setLoadError("");
    try {
      const payload = await fetchAdminNewsletter({ status, q });
      setData(payload);
      setSelectedSlug((prev) => {
        if (prev && payload.eligiblePosts.some((p) => p.slug === prev)) return prev;
        return payload.eligiblePosts.find((p) => !p.dispatchedAt)?.slug || payload.eligiblePosts[0]?.slug || "";
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "邮件订阅数据加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "邮件订阅管理 | Monolith";
    void loadNewsletter(statusFilter, appliedQuery);
  }, [appliedQuery, loadNewsletter, statusFilter]);

  const handleToggleSetting = async (
    key: "newsletter_enabled" | "newsletter_turnstile_enabled",
    nextValue: boolean,
  ) => {
    setSavingSettings(true);
    setNotice(null);
    try {
      await updateAdminNewsletterSettings({ [key]: nextValue });
      setNotice({ text: "订阅配置已保存，全站将在 15 秒内热生效。", tone: "success" });
      await loadNewsletter(statusFilter, appliedQuery);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存配置失败", tone: "error" });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendPost = async () => {
    if (!selectedSlug || !data) return;
    const post = data.eligiblePosts.find((item) => item.slug === selectedSlug);
    if (!post) return;
    const force = Boolean(post.dispatchedAt);
    const activeCount = data.stats.active;
    const confirmMsg = force
      ? `文章《${post.title}》曾推送过，确定向当前 ${activeCount} 位已确认订阅者重新发送吗？`
      : `确定向当前 ${activeCount} 位已确认订阅者发送《${post.title}》吗？`;
    if (!window.confirm(confirmMsg)) return;

    setSending(true);
    setNotice(null);
    try {
      const result = await sendAdminNewsletter(selectedSlug, force);
      setNotice({
        text: result.message || `推送完成：成功 ${result.sentCount} 封，失败 ${result.failedCount} 封。`,
        tone: result.failedCount > 0 && result.sentCount === 0 ? "error" : "success",
      });
      await loadNewsletter(statusFilter, appliedQuery);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "发送订阅推送失败", tone: "error" });
    } finally {
      setSending(false);
    }
  };

  const handleDeleteSubscriber = async (id: number, email: string) => {
    if (!window.confirm(`确定彻底删除订阅记录 ${email} 吗？该操作不可恢复（GDPR 删除）。`)) return;
    setDeletingId(id);
    setNotice(null);
    try {
      await deleteAdminSubscriber(id);
      setNotice({ text: `已彻底删除 ${email}`, tone: "success" });
      await loadNewsletter(statusFilter, appliedQuery);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "删除失败", tone: "error" });
    } finally {
      setDeletingId(null);
    }
  };

  const stats = data?.stats;
  const config = data?.config;
  const selectedPost = data?.eligiblePosts.find((item) => item.slug === selectedSlug) ?? null;

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-6 px-4 pt-6 pb-12 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name="mail" className="h-5 w-5 text-foreground" />
            <h1 className="font-heading text-[24px] font-semibold tracking-[-0.02em] text-foreground">
              邮件订阅
            </h1>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            管理双确认（Double Opt-In）订阅者、Resend 批次推送与 GDPR 彻底删除。仅允许推送公开无锁文章。
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void loadNewsletter(statusFilter, appliedQuery)}
          disabled={loading}
          className="min-h-[44px] gap-2 sm:min-h-[38px]"
        >
          <Icon name="refresh" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          刷新数据
        </Button>
      </div>

      {notice && <StatusBanner tone={notice.tone}>{notice.text}</StatusBanner>}
      {loadError && <LoadErrorNotice message={loadError} onRetry={() => void loadNewsletter(statusFilter, appliedQuery)} />}

      {config && !config.resendConfigured && (
        <StatusBanner tone="error">
          尚未完成 Resend 发信配置：请在 Cloudflare Workers 设置 <code className="font-mono">RESEND_API_KEY</code>，并在「站点配置」中填写已验证域名的发件人地址（<code className="font-mono">resend_from</code>）。
        </StatusBanner>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>已确认订阅</span>
            <Icon name="check-circle" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.active : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>待确认</span>
            <Icon name="mail" className="h-4 w-4 text-amber-800 dark:text-amber-300" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.pending : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>已退订</span>
            <Icon name="users" className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.unsubscribed : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>累计推送</span>
            <Icon name="send" className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 font-heading text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {stats ? stats.dispatchCount : "—"}
          </p>
        </Card>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Icon name="shield" className="h-4 w-4 text-foreground" />
          <h2 className="text-[15px] font-semibold text-foreground">功能开关与防护</h2>
        </div>

        <div className="mt-4 divide-y divide-border">
          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-foreground">开启全站邮件订阅</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                开启后，文章底部与页脚将展示双确认订阅表单（关闭时前端自动隐藏）。
              </p>
            </div>
            <Button
              type="button"
              variant={config?.newsletterEnabled ? "primary" : "outline"}
              disabled={savingSettings || !config}
              onClick={() => void handleToggleSetting("newsletter_enabled", !config?.newsletterEnabled)}
              className="min-h-[40px] shrink-0 px-4 text-[13px]"
            >
              {config?.newsletterEnabled ? "已开启" : "已关闭"}
            </Button>
          </div>

          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-foreground">订阅表单启用 Turnstile 人机验证</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                复用站点配置中的 Turnstile Site Key 与 <code className="font-mono">TURNSTILE_SECRET</code>。
                {config && !config.turnstileSitekeyConfigured ? "（当前未填写 Site Key）" : ""}
              </p>
            </div>
            <Button
              type="button"
              variant={config?.turnstileEnabled ? "primary" : "outline"}
              disabled={savingSettings || !config}
              onClick={() => void handleToggleSetting("newsletter_turnstile_enabled", !config?.turnstileEnabled)}
              className="min-h-[40px] shrink-0 px-4 text-[13px]"
            >
              {config?.turnstileEnabled ? "已开启" : "已关闭"}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon name="send" className="h-4 w-4 text-foreground" />
            <h2 className="text-[15px] font-semibold text-foreground">推送公开文章</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <Icon name="lock-keyhole" className="h-3.5 w-3.5" />
            已自动排除草稿、未列出及任意访问锁文章
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="选择要推送的公开文章"
            value={selectedSlug}
            onChange={(event) => setSelectedSlug(event.target.value)}
            disabled={!data || data.eligiblePosts.length === 0}
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[40px]"
          >
            {(!data || data.eligiblePosts.length === 0) ? (
              <option value="">暂无可推送的公开无锁文章</option>
            ) : (
              data.eligiblePosts.map((post) => (
                <option key={post.id} value={post.slug}>
                  {post.title}（{post.dispatchedAt ? `已推送 ${post.sentCount} 封` : "未推送"}）
                </option>
              ))
            )}
          </select>
          <Button
            type="button"
            disabled={sending || !selectedPost || !config?.resendConfigured}
            onClick={() => void handleSendPost()}
            className="min-h-[44px] shrink-0 gap-1.5 px-5 sm:min-h-[40px]"
          >
            <Icon name="send" className="h-4 w-4" />
            {sending ? "发送中…" : selectedPost?.dispatchedAt ? "重新推送" : "发送订阅推送"}
          </Button>
        </div>

        {data && data.dispatches.length > 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="text-[12px] font-semibold text-muted-foreground">最近推送记录</h3>
            <div className="mt-2 divide-y divide-border">
              {data.dispatches.map((item) => (
                <div key={item.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link
                      href={`/posts/${encodeURIComponent(item.postSlug)}`}
                      className="text-[13px] font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      {item.postTitle || item.postSlug}
                    </Link>
                    <p className="text-[12px] text-muted-foreground">
                      {formatSiteDate(item.sentAt, dateSettings)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <Badge variant="outline" className="border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                      成功 {item.sentCount}
                    </Badge>
                    {item.failedCount > 0 && (
                      <Badge variant="outline" className="border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300">
                        失败 {item.failedCount}
                      </Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "all", label: `全部 (${stats?.total ?? 0})` },
                { key: "active", label: `已确认 (${stats?.active ?? 0})` },
                { key: "pending", label: `待确认 (${stats?.pending ?? 0})` },
                { key: "unsubscribed", label: `已退订 (${stats?.unsubscribed ?? 0})` },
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

          <form
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedQuery(searchInput.trim());
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1 sm:w-[220px]">
              <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="按邮箱筛选…"
                aria-label="按邮箱筛选订阅者"
                className="min-h-[38px] pl-8 pr-8 text-[13px]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setAppliedQuery("");
                  }}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button type="submit" variant="outline" size="sm" className="min-h-[38px]">
              筛选
            </Button>
          </form>
        </div>

        {loading ? (
          <div className="py-12 text-center text-[13px] text-muted-foreground">正在加载订阅列表…</div>
        ) : !data || data.subscribers.length === 0 ? (
          <div className="py-12 text-center">
            <Icon name="mail" className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-3 text-[14px] font-medium text-foreground">暂无匹配的订阅记录</p>
            <p className="mt-1 text-[12px] text-muted-foreground">开启邮件订阅后，访客完成双确认即可出现在此处。</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {data.subscribers.map((sub) => {
              const badge = STATUS_BADGE[sub.status];
              return (
                <div
                  key={sub.id}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={badge.className}>
                        {badge.label}
                      </Badge>
                      <span className="break-all font-mono text-[13px] text-foreground">{sub.email}</span>
                    </div>
                    <p className="text-[12px] text-muted-foreground">
                      订阅于 {formatSiteDate(sub.createdAt, dateSettings)}
                      {sub.confirmedAt ? ` · 确认于 ${formatSiteDate(sub.confirmedAt, dateSettings)}` : ""}
                      {sub.unsubscribedAt ? ` · 退订于 ${formatSiteDate(sub.unsubscribedAt, dateSettings)}` : ""}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={deletingId === sub.id}
                    onClick={() => void handleDeleteSubscriber(sub.id, sub.email)}
                    className="min-h-[38px] shrink-0 gap-1.5 self-start text-[12px] text-red-700 hover:bg-red-500/10 dark:text-red-300 sm:self-auto"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                    彻底删除
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
