import { useState, useEffect, useCallback } from "react";
import { getToken } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

type PageItem = {
  id: number; slug: string; title: string; content: string;
  sortOrder: number; published: boolean; showInNav: boolean;
  createdAt: string; updatedAt: string;
};

export function AdminPages() {
  const [pagesList, setPagesList] = useState<PageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PageItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ text: "", type: "" as "" | "success" | "error" });
  const [loadError, setLoadError] = useState("");

  const authHeaders = { Authorization: `Bearer ${getToken()}` };
  const jsonHeaders = { ...authHeaders, "Content-Type": "application/json" };

  useEffect(() => {
    document.title = "页面管理 | Monolith";
    loadPages();
  }, []);

  const showMsg = useCallback((text: string, type: "success" | "error") => {
    setMessage({ text, type });
    setTimeout(() => setMessage({ text: "", type: "" }), 3000);
  }, []);

  const loadPages = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/pages", { headers: authHeaders });
      if (!res.ok) throw new Error("加载页面列表失败");
      const data = await res.json();
      setPagesList(Array.isArray(data) ? data : []);
      setLoadError("");
    } catch {
      setPagesList([]);
      setLoadError("页面列表加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  };

  const startNew = () => {
    setIsNew(true);
    setEditing({
      id: 0, slug: "", title: "", content: "",
      sortOrder: pagesList.length, published: true, showInNav: false,
      createdAt: "", updatedAt: "",
    });
  };

  const startEdit = (page: PageItem) => {
    setIsNew(false);
    setEditing({ ...page });
  };

  const savePage = async () => {
    if (!editing) return;
    if (!editing.slug.trim() || !editing.title.trim()) {
      showMsg("Slug 和标题不能为空", "error"); return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/pages", {
        method: "POST", headers: jsonHeaders,
        body: JSON.stringify({
          slug: editing.slug, title: editing.title, content: editing.content,
          sortOrder: editing.sortOrder, published: editing.published, showInNav: editing.showInNav,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showMsg(data.action === "created" ? "页面已创建" : "页面已更新", "success");
        setEditing(null);
        loadPages();
      } else showMsg("保存失败", "error");
    } catch { showMsg("保存失败", "error"); }
    setSaving(false);
  };

  const deletePage = async (slug: string, title: string) => {
    if (!confirm(`确定删除「${title}」？`)) return;
    try {
      const res = await fetch("/api/admin/pages/delete", {
        method: "POST", headers: jsonHeaders, body: JSON.stringify({ slug }),
      });
      const data = await res.json();
      if (data.success) {
        setPagesList((prev) => prev.filter((p) => p.slug !== slug));
        if (editing?.slug === slug) setEditing(null);
        showMsg("已删除", "success");
      }
    } catch { showMsg("删除失败", "error"); }
  };

  const generateSlug = (title: string) => {
    return title.toLowerCase().replace(/[\s]+/g, "-").replace(/[^\w-]/g, "").slice(0, 50) || "new-page";
  };

  return (
    <div className="mx-auto w-full max-w-[840px] px-[16px] py-[28px] sm:px-[20px] sm:py-[32px]">
      {/* 顶栏 */}
      <div className="mb-[24px] flex flex-wrap items-center justify-between gap-[12px]">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">页面管理</h1>
          <p className="text-[12px] text-muted-foreground mt-[2px]">管理"关于"、"友链"等自定义页面</p>
        </div>
        <div className="flex items-center gap-[8px]">
          {message.text && (
            <span className={`text-[12px] px-[10px] py-[4px] rounded-md animate-fade-in ${message.type === "success" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-red-500/10 text-red-700 dark:text-red-400"}`}>
              {message.type === "success" ? "✓" : "✕"} {message.text}
            </span>
          )}
          <Button type="button" variant="primary" onClick={startNew} className="min-h-[44px] px-[14px] text-[12px] sm:min-h-[36px]">
            <Icon name="plus" className="size-3.5" />新建页面
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="mb-[16px] rounded-lg border border-red-600/25 bg-red-500/10 px-[14px] py-[10px] text-[12px] text-red-700 dark:border-red-500/20 dark:text-red-400">
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-[280px_1fr]">
        {/* 左侧：页面列表 */}
        <Card className="h-fit overflow-hidden bg-card/20 shadow-none">
          <div className="px-[14px] py-[10px] border-b border-border/15 bg-card/30">
            <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              <Icon name="file-text" className="inline h-[11px] w-[11px] mr-[4px]" />所有页面 ({pagesList.length})
            </h3>
          </div>
          {loading ? (
            <div className="p-[16px] space-y-[6px]">{[1, 2].map((i) => <div key={i} className="h-[48px] animate-pulse rounded bg-card/15" />)}</div>
          ) : pagesList.length === 0 ? (
            <div className="py-[32px] text-center">
              <Icon name="file-text" className="mx-auto mb-[8px] h-[18px] w-[18px] text-muted-foreground/15" />
              <p className="text-[11px] text-muted-foreground">还没有自定义页面</p>
            </div>
          ) : (
            pagesList.map((page) => (
              <div key={page.slug}
                className={`flex items-center gap-[10px] px-[14px] py-[10px] border-b border-border/8 last:border-b-0 cursor-pointer transition-colors ${editing?.slug === page.slug ? "bg-card/45" : "hover:bg-card/25"}`}
                onClick={() => startEdit(page)}
              >
                <Icon name="grip" className="h-[12px] w-[12px] text-muted-foreground/25 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-[6px]">
                    <span className="text-[13px] font-medium text-foreground truncate">{page.title}</span>
                    {!page.published && <Badge variant="outline" className="h-[16px] px-[5px] text-[9px] border-amber-600/30 text-amber-800 dark:border-amber-400/25 dark:text-amber-300">草稿</Badge>}
                    {page.showInNav && <Badge variant="outline" className="h-[16px] px-[5px] text-[9px] text-foreground/75 border-foreground/20">导航</Badge>}
                  </div>
                  <span className="text-[10px] text-muted-foreground font-mono">/{page.slug}</span>
                </div>
                <div className="flex items-center gap-[2px] shrink-0">
                  <a href={`/page/${page.slug}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
                    aria-label={`预览 ${page.title}`}
                    title="预览"
                    className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors sm:h-[30px] sm:w-[30px]">
                    <Icon name="eye" className="h-[13px] w-[13px]" />
                  </a>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => { e.stopPropagation(); deletePage(page.slug, page.title); }}
                    aria-label={`删除 ${page.title}`}
                    title="删除"
                    className="h-[36px] w-[36px] text-muted-foreground hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-400 sm:h-[30px] sm:w-[30px]"
                  >
                    <Icon name="trash" className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </Card>

        {/* 右侧：编辑面板 */}
        {editing ? (
          <Card className="overflow-hidden bg-card/30 shadow-none animate-fade-in">
            <div className="px-[16px] py-[12px] border-b border-border/15 flex items-center justify-between gap-[10px]">
              <h3 className="truncate text-[13px] font-medium">{isNew ? "新建页面" : `编辑：${editing.title}`}</h3>
              <Button type="button" variant="primary" size="sm" loading={saving} onClick={savePage} className="min-h-[36px] px-[12px] text-[12px]">
                {!saving && <Icon name="save" className="size-3.5" />}
                {saving ? "保存中..." : "保存"}
              </Button>
            </div>
            <div className="p-[16px] space-y-[12px]">
              {/* 标题 */}
              <div>
                <label className="mb-[4px] block text-[10px] text-muted-foreground uppercase tracking-wider">页面标题</label>
                <Input
                  value={editing.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    setEditing((p) => p ? { ...p, title, slug: isNew && !p.slug ? generateSlug(title) : p.slug } : p);
                  }}
                  placeholder="关于"
                  className="text-[13px]"
                />
              </div>
              {/* Slug */}
              <div>
                <label className="mb-[4px] block text-[10px] text-muted-foreground uppercase tracking-wider">URL Slug</label>
                <div className="flex items-center gap-[8px]">
                  <span className="text-[12px] text-muted-foreground shrink-0">/page/</span>
                  <Input
                    value={editing.slug}
                    onChange={(e) => setEditing((p) => p ? { ...p, slug: e.target.value } : p)}
                    placeholder="about"
                    className="font-mono text-[13px]"
                  />
                </div>
              </div>
              {/* 内容（Markdown） */}
              <div>
                <label className="mb-[4px] block text-[10px] text-muted-foreground uppercase tracking-wider">页面内容（Markdown）</label>
                <Textarea
                  value={editing.content}
                  onChange={(e) => setEditing((p) => p ? { ...p, content: e.target.value } : p)}
                  placeholder="使用 Markdown 编写页面内容..."
                  rows={14}
                  className="min-h-[280px] [field-sizing:fixed] resize-y font-mono text-[13px] leading-[1.7]"
                />
              </div>
              {/* 选项 */}
              <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-3 sm:items-end">
                <div>
                  <label className="mb-[4px] block text-[10px] text-muted-foreground uppercase tracking-wider">排序</label>
                  <Input
                    type="number"
                    value={editing.sortOrder}
                    onChange={(e) => setEditing((p) => p ? { ...p, sortOrder: parseInt(e.target.value) || 0 } : p)}
                    className="text-[13px]"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing((p) => p ? { ...p, published: !p.published } : p)}
                  className={`min-h-[40px] justify-start text-[12px] sm:min-h-[36px] ${editing.published ? "border-emerald-600/30 bg-emerald-500/8 text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-400" : "text-muted-foreground"}`}
                >
                  {editing.published ? <Icon name="eye" className="size-3.5" /> : <Icon name="eye-off" className="size-3.5" />}
                  {editing.published ? "已发布" : "草稿"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing((p) => p ? { ...p, showInNav: !p.showInNav } : p)}
                  className={`min-h-[40px] justify-start text-[12px] sm:min-h-[36px] ${editing.showInNav ? "border-foreground/25 bg-foreground/[0.06] text-foreground" : "text-muted-foreground"}`}
                >
                  <Icon name="navigation" className="size-3.5" />
                  {editing.showInNav ? "显示导航" : "隐藏导航"}
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <Card variant="outline" className="flex flex-col items-center justify-center border-dashed py-[60px]">
            <Icon name="edit" className="h-[20px] w-[20px] text-muted-foreground/25 mb-[10px]" />
            <p className="text-[12px] text-muted-foreground">选择一个页面编辑，或创建新页面</p>
          </Card>
        )}
      </div>
    </div>
  );
}
