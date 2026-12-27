import { FormEvent, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import {
  approveFriend,
  createAdminFriend,
  deleteFriend,
  fetchAdminFriends,
  importSocialFriendLinks,
  refreshAllFriendFeeds,
  refreshFriendFeed,
  rejectFriend,
  updateAdminFriend,
  type FriendLink,
  type FriendLinkStatus,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea, inputVariants } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";

type FilterType = "all" | FriendLinkStatus;
type FormState = {
  id: number | null;
  name: string;
  url: string;
  description: string;
  avatarUrl: string;
  ownerName: string;
  ownerEmail: string;
  status: FriendLinkStatus;
  sortOrder: number;
  feedUrl: string;
  feedEnabled: boolean;
};

const EMPTY_FORM: FormState = {
  id: null,
  name: "",
  url: "",
  description: "",
  avatarUrl: "",
  ownerName: "",
  ownerEmail: "",
  status: "approved",
  sortOrder: 0,
  feedUrl: "",
  feedEnabled: false,
};

const STATUS_META: Record<FriendLinkStatus, { label: string; className: string }> = {
  pending: { label: "待审核", className: "border-amber-600/30 text-amber-800 dark:border-amber-400/25 dark:text-amber-300" },
  approved: { label: "已通过", className: "border-emerald-600/30 text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-400" },
  rejected: { label: "已拒绝", className: "border-red-600/30 text-red-700 dark:border-red-400/25 dark:text-red-400" },
};

function toForm(link: FriendLink): FormState {
  return {
    id: link.id,
    name: link.name,
    url: link.url,
    description: link.description || "",
    avatarUrl: link.avatarUrl || "",
    ownerName: link.ownerName || "",
    ownerEmail: link.ownerEmail || "",
    status: link.status || "pending",
    sortOrder: link.sortOrder || 0,
    feedUrl: link.feedUrl || "",
    feedEnabled: Boolean(link.feedEnabled),
  };
}

export function AdminFriends() {
  const { dateSettings } = useSiteSettings();
  const [links, setLinks] = useState<FriendLink[]>([]);
  const [filter, setFilter] = useState<FilterType>("all");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState<number | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadLinks = async () => {
    setLoading(true);
    try {
      setLinks(await fetchAdminFriends());
      setMessage(null);
    } catch {
      setLinks([]);
      setMessage({ type: "error", text: "友链列表加载失败" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = "友链管理 | Monolith";
    loadLinks();
  }, []);

  const counts = useMemo(() => ({
    all: links.length,
    pending: links.filter((link) => link.status === "pending").length,
    approved: links.filter((link) => link.status === "approved").length,
    rejected: links.filter((link) => link.status === "rejected").length,
  }), [links]);

  const filteredLinks = useMemo(() => {
    const list = filter === "all" ? links : links.filter((link) => link.status === filter);
    return [...list].sort((a, b) => a.sortOrder - b.sortOrder || b.id - a.id);
  }, [filter, links]);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || !form.url.trim()) {
      setMessage({ type: "error", text: "名称和 URL 不能为空" });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name,
        url: form.url,
        description: form.description,
        avatarUrl: form.avatarUrl,
        ownerName: form.ownerName,
        ownerEmail: form.ownerEmail,
        status: form.status,
        sortOrder: form.sortOrder,
        feedUrl: form.feedUrl.trim(),
        feedEnabled: form.feedEnabled && Boolean(form.feedUrl.trim()),
      };
      const saved = form.id
        ? await updateAdminFriend(form.id, payload)
        : await createAdminFriend(payload);
      setLinks((prev) => {
        const exists = prev.some((link) => link.id === saved.id);
        return exists ? prev.map((link) => (link.id === saved.id ? saved : link)) : [saved, ...prev];
      });
      setForm(toForm(saved));
      setMessage({ type: "success", text: form.id ? "友链已更新" : "友链已创建" });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (id: number, action: "approve" | "reject" | "delete") => {
    if (action === "delete" && !confirm("确定删除这条友链？此操作不可撤销。")) return;
    setProcessing(id);
    try {
      if (action === "approve") await approveFriend(id);
      if (action === "reject") await rejectFriend(id);
      if (action === "delete") await deleteFriend(id);
      if (action === "delete") {
        setLinks((prev) => prev.filter((link) => link.id !== id));
        if (form.id === id) resetForm();
      } else {
        setLinks((prev) => prev.map((link) => (
          link.id === id
            ? { ...link, status: action === "approve" ? "approved" : "rejected", reviewedAt: new Date().toISOString() }
            : link
        )));
      }
      setMessage({ type: "success", text: action === "approve" ? "已通过" : action === "reject" ? "已拒绝" : "已删除" });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "操作失败" });
    } finally {
      setProcessing(null);
    }
  };

  const importLegacy = async () => {
    setSaving(true);
    try {
      const result = await importSocialFriendLinks();
      await loadLinks();
      setMessage({ type: "success", text: `已导入 ${result.imported} 条旧社交链接` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "导入失败" });
    } finally {
      setSaving(false);
    }
  };

  const filterButtons: { key: FilterType; label: string; icon: IconName }[] = [
    { key: "all", label: "全部", icon: "link2" },
    { key: "pending", label: "待审核", icon: "time" },
    { key: "approved", label: "已通过", icon: "check" },
    { key: "rejected", label: "已拒绝", icon: "x" },
  ];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-[16px] py-[28px] sm:px-[20px] sm:py-[32px]">
      <div className="mb-[24px] flex flex-col gap-[12px] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">友链管理</h1>
          <p className="mt-[4px] text-[13px] text-muted-foreground">审核申请、维护排序，并兼容旧社交链接</p>
        </div>
        <div className="flex flex-wrap items-center gap-[8px]">
          {message && (
            <span className={`rounded-md px-[10px] py-[6px] text-[12px] ${message.type === "success" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-red-500/10 text-red-700 dark:text-red-400"}`}>
              {message.text}
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              setSaving(true);
              try {
                const res = await refreshAllFriendFeeds();
                await loadLinks();
                setMessage({ type: "success", text: `已同步 ${res.results.length} 个订阅源` });
              } catch (err) {
                setMessage({ type: "error", text: err instanceof Error ? err.message : "刷新失败" });
              } finally {
                setSaving(false);
              }
            }}
            disabled={saving}
            className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[36px]"
          >
            <Icon name="refresh" className="size-3.5" />
            刷新朋友圈
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={importLegacy}
            disabled={saving}
            className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[36px]"
          >
            <Icon name="download" className="size-3.5" />
            导入旧链接
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={resetForm}
            className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[36px]"
          >
            <Icon name="plus" className="size-3.5" />
            新建
          </Button>
        </div>
      </div>

      <div className="mb-[18px] grid grid-cols-2 gap-[8px] md:grid-cols-4">
        {filterButtons.map((item) => {
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`rounded-xl border p-[14px] text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${active ? "border-foreground/25 bg-card/55" : "border-border/25 bg-card/20 hover:bg-card/35"}`}
            >
              <div className="flex items-center gap-[8px]">
                <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md bg-foreground/[0.06]">
                  <Icon name={item.icon} className="h-[13px] w-[13px] text-muted-foreground" />
                </span>
                <span>
                  <span className="block text-[18px] font-semibold leading-none">{counts[item.key]}</span>
                  <span className="mt-[2px] block text-[11px] text-muted-foreground">{item.label}</span>
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid gap-[16px] lg:grid-cols-[1fr_360px]">
        <Card className="overflow-hidden bg-card/20 shadow-none">
          <div className="flex items-center justify-between border-b border-border/15 px-[14px] py-[10px]">
            <h2 className="text-[12px] font-medium text-muted-foreground">友链列表</h2>
            <span className="text-[11px] text-muted-foreground">{filteredLinks.length} 条</span>
          </div>
          {loading ? (
            <div className="space-y-[6px] p-[14px]">
              {[1, 2, 3].map((item) => <div key={item} className="h-[74px] animate-pulse rounded-md bg-card/15" />)}
            </div>
          ) : filteredLinks.length === 0 ? (
            <div className="py-[52px] text-center">
              <Icon name="link2" className="mx-auto mb-[10px] h-[20px] w-[20px] text-muted-foreground/20" />
              <p className="text-[13px] text-muted-foreground">当前筛选下没有友链</p>
            </div>
          ) : (
            <div className="divide-y divide-border/12">
              {filteredLinks.map((link) => {
                const status = link.status || "pending";
                return (
                  <article key={link.id} className="group px-[14px] py-[12px] transition-colors hover:bg-card/20">
                    <div className="flex flex-col gap-[10px] md:flex-row md:items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-[8px]">
                          <h3 className="max-w-[260px] truncate text-[14px] font-medium text-foreground">{link.name}</h3>
                          <Badge variant="outline" className={`h-[18px] rounded-[4px] px-[6px] text-[10px] font-normal ${STATUS_META[status].className}`}>
                            {STATUS_META[status].label}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">{link.source === "submission" ? "申请" : link.source === "imported" ? "导入" : "手动"}</span>
                        </div>
                        <p className="mt-[6px] line-clamp-2 text-[12px] leading-[1.6] text-muted-foreground">{link.description || "无简介"}</p>
                        <div className="mt-[8px] flex flex-wrap items-center gap-x-[10px] gap-y-[4px] text-[11px] text-muted-foreground">
                          <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-[260px] items-center gap-[4px] truncate hover:text-foreground/70">
                            <Icon name="external-link" className="h-[10px] w-[10px] shrink-0" />
                            {link.url}
                          </a>
                          <span>排序 {link.sortOrder}</span>
                          <span>{link.createdAt ? formatSiteDate(link.createdAt, dateSettings) : "未记录"}</span>
                          {link.feedUrl && (
                            <span className={link.feedLastError ? "text-red-700 dark:text-red-400" : ""}>
                              {link.feedEnabled ? "RSS 已启用" : "RSS 已暂停"}
                              {link.feedLastError ? ` · 错误: ${link.feedLastError}` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-[2px] md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        {link.feedUrl && link.feedEnabled && status === "approved" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={async () => {
                              setProcessing(link.id);
                              try {
                                const res = await refreshFriendFeed(link.id);
                                await loadLinks();
                                setMessage({
                                  type: res.status === "error" ? "error" : "success",
                                  text: res.status === "error" ? `抓取失败：${res.error || "未知错误"}` : `已刷新（${res.status === "not_modified" ? "无更新" : `同步 ${res.added} 条`}）`,
                                });
                              } catch (err) {
                                setMessage({ type: "error", text: err instanceof Error ? err.message : "刷新失败" });
                              } finally {
                                setProcessing(null);
                              }
                            }}
                            disabled={processing === link.id}
                            title="抓取该站 RSS"
                            aria-label={`抓取 ${link.name} RSS`}
                            className="h-[44px] w-[44px] text-muted-foreground hover:text-foreground md:h-[34px] md:w-[34px]"
                          >
                            <Icon name="rss" className="size-3.5" />
                          </Button>
                        )}
                        {status !== "approved" && (
                          <Button type="button" variant="ghost" size="icon" onClick={() => runAction(link.id, "approve")} disabled={processing === link.id} title="通过" aria-label={`通过 ${link.name}`} className="h-[44px] w-[44px] text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-400 md:h-[34px] md:w-[34px]">
                            <Icon name="check" className="size-3.5" />
                          </Button>
                        )}
                        {status !== "rejected" && (
                          <Button type="button" variant="ghost" size="icon" onClick={() => runAction(link.id, "reject")} disabled={processing === link.id} title="拒绝" aria-label={`拒绝 ${link.name}`} className="h-[44px] w-[44px] text-muted-foreground hover:bg-amber-500/10 hover:text-amber-800 dark:hover:text-amber-300 md:h-[34px] md:w-[34px]">
                            <Icon name="x" className="size-3.5" />
                          </Button>
                        )}
                        <Button type="button" variant="ghost" size="icon" onClick={() => setForm(toForm(link))} title="编辑" aria-label={`编辑 ${link.name}`} className="h-[44px] w-[44px] text-muted-foreground hover:text-foreground md:h-[34px] md:w-[34px]">
                          <Icon name="edit-3" className="size-3.5" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" onClick={() => runAction(link.id, "delete")} disabled={processing === link.id} title="删除" aria-label={`删除 ${link.name}`} className="h-[44px] w-[44px] text-muted-foreground hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-400 md:h-[34px] md:w-[34px]">
                          <Icon name="trash" className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="h-fit overflow-hidden bg-card/30 shadow-none">
          <div className="flex items-center justify-between border-b border-border/15 px-[14px] py-[10px]">
            <h2 className="text-[13px] font-medium">{form.id ? "编辑友链" : "新建友链"}</h2>
            {form.id && (
              <Button type="button" variant="ghost" size="icon-sm" onClick={resetForm} title="清空" aria-label="清空表单">
                <Icon name="x" className="size-3.5" />
              </Button>
            )}
          </div>
          <form className="space-y-[10px] p-[14px]" onSubmit={submit}>
            <Input value={form.name} onChange={(e) => updateField("name", e.target.value)} placeholder="站点名称" aria-label="站点名称" className="text-[13px]" />
            <Input value={form.url} onChange={(e) => updateField("url", e.target.value)} placeholder="https://example.com" aria-label="站点地址" className="text-[13px]" />
            <Textarea
              value={form.description}
              onChange={(e) => updateField("description", e.target.value)}
              rows={4}
              placeholder="简介"
              aria-label="站点简介"
              className="min-h-[96px] [field-sizing:fixed] resize-y text-[13px] leading-[1.7]"
            />
            <Input value={form.avatarUrl} onChange={(e) => updateField("avatarUrl", e.target.value)} placeholder="头像 URL" aria-label="头像 URL" className="text-[13px]" />
            <div className="grid grid-cols-2 gap-[8px]">
              <Input value={form.ownerName} onChange={(e) => updateField("ownerName", e.target.value)} placeholder="联系人" aria-label="联系人" className="text-[13px]" />
              <Input value={form.ownerEmail} onChange={(e) => updateField("ownerEmail", e.target.value)} placeholder="邮箱" aria-label="联系邮箱" className="text-[13px]" />
            </div>
            <div className="grid grid-cols-[1fr_96px] gap-[8px]">
              <select value={form.status} onChange={(e) => updateField("status", e.target.value as FriendLinkStatus)} aria-label="审核状态" className={cn(inputVariants(), "h-9 text-[13px]")}>
                <option value="pending">待审核</option>
                <option value="approved">已通过</option>
                <option value="rejected">已拒绝</option>
              </select>
              <Input type="number" value={form.sortOrder} onChange={(e) => updateField("sortOrder", Number(e.target.value) || 0)} placeholder="排序" aria-label="排序值" className="text-[13px]" />
            </div>
            <Input
              value={form.feedUrl}
              onChange={(e) => updateField("feedUrl", e.target.value)}
              placeholder="RSS / Atom 订阅源（仅 HTTPS，可选）"
              aria-label="RSS 订阅源地址"
              className="text-[13px]"
            />
            <label className="flex cursor-pointer items-center gap-[8px] text-[12px] text-muted-foreground">
              <input
                type="checkbox"
                checked={form.feedEnabled}
                onChange={(e) => updateField("feedEnabled", e.target.checked)}
                className="h-[15px] w-[15px] accent-primary"
              />
              <span>启用朋友圈 RSS 自动聚合（每 6 小时）</span>
            </label>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              className="min-h-[44px] w-full text-[13px] sm:min-h-[38px]"
            >
              {!saving && <Icon name="save" className="size-3.5" />}
              {saving ? "保存中..." : "保存"}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
