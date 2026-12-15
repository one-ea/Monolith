import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import {
  fetchContentLocks,
  setContentLock,
  type ContentLock,
  type ContentLockKind,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, inputVariants } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<ContentLockKind, string> = {
  post: "文章",
  tag: "标签",
  category: "分类",
  series: "系列",
};

const KIND_PLACEHOLDER: Record<ContentLockKind, string> = {
  post: "文章 slug，例如 hello-world",
  tag: "标签名，例如 前端",
  category: "分类名，例如 技术",
  series: "系列 slug，例如 react-tutorial",
};

export function AdminAccess() {
  const [locks, setLocks] = useState<ContentLock[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<ContentLockKind>("tag");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState({ text: "", type: "" as "" | "success" | "error" });

  const showMessage = (text: string, type: "success" | "error") => {
    setMessage({ text, type });
    window.setTimeout(() => setMessage({ text: "", type: "" }), 3000);
  };

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      setLocks(await fetchContentLocks());
    } catch (error) {
      const text = error instanceof Error ? error.message : "加载失败";
      setLoadError(text);
      showMessage(text, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const target = name.trim();
    if (!target || !password) {
      showMessage("请填写名称和密码", "error");
      return;
    }

    setSaving(true);
    try {
      await setContentLock(kind, target, password);
      setName("");
      setPassword("");
      showMessage("已设置访问密码", "success");
      await load();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (lock: ContentLock) => {
    if (!window.confirm(`确定移除「${lock.name}」的访问密码吗？`)) return;
    setSaving(true);
    try {
      await setContentLock(lock.kind, lock.name, null);
      showMessage("已移除访问密码", "success");
      await load();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "移除失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[980px] px-[16px] py-[28px] sm:px-[24px] lg:px-[32px]">
      <header className="mb-[20px] flex flex-wrap items-end justify-between gap-[12px]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Access Control</p>
          <h1 className="mt-[4px] flex items-center gap-[8px] font-heading text-[24px] font-semibold tracking-[-0.03em]">
            <Icon name="lock-keyhole" className="h-[20px] w-[20px]" />访问控制
          </h1>
          <p className="mt-[6px] text-[12px] text-muted-foreground">为文章、标签、分类或系列设置一次性密码；读者需要密码才能阅读受保护内容。</p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void load()}
          className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[36px]"
        >
          <Icon name="refresh" className={`size-3.5 ${loading ? "animate-spin" : ""}`} />刷新
        </Button>
      </header>

      <Card className="mb-[20px] bg-card/40 p-[16px] shadow-none">
        <form onSubmit={submit}>
          <div className="grid gap-[10px] sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[10px] uppercase tracking-normal text-muted-foreground">类型</span>
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as ContentLockKind)}
                className={cn(inputVariants(), "h-[40px] px-[8px] text-[12px] sm:h-[36px]")}
              >
                {(Object.keys(KIND_LABEL) as ContentLockKind[]).map((value) => (
                  <option key={value} value={value}>{KIND_LABEL[value]}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[10px] uppercase tracking-normal text-muted-foreground">名称</span>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={KIND_PLACEHOLDER[kind]}
                className="h-[40px] text-[12px] sm:h-[36px]"
              />
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[10px] uppercase tracking-normal text-muted-foreground">密码</span>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="设置后立即生效"
                autoComplete="new-password"
                className="h-[40px] text-[12px] sm:h-[36px]"
              />
            </label>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              className="mt-[4px] min-h-[44px] px-[14px] text-[12px] sm:mt-[18px] sm:min-h-[36px]"
            >
              保存
            </Button>
          </div>
          {message.text && (
            <p className={`mt-[10px] text-[12px] ${message.type === "error" ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>{message.text}</p>
          )}
        </form>
      </Card>

      <Card className="overflow-hidden bg-card/30 shadow-none">
        <div className="hidden grid-cols-[90px_minmax(0,1fr)_120px_80px] gap-[10px] border-b border-border/15 px-[14px] py-[10px] text-[10px] uppercase tracking-normal text-muted-foreground sm:grid">
          <span>类型</span><span>名称</span><span>更新时间</span><span className="text-right">操作</span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-[40px] text-[12px] text-muted-foreground">
            <Icon name="loading" className="mr-[6px] h-[14px] w-[14px] animate-spin" />加载中
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center justify-center gap-[10px] py-[40px] text-center">
            <p className="text-[12px] text-red-700 dark:text-red-400">{loadError}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()} className="min-h-[44px] sm:min-h-[34px]">
              <Icon name="refresh" className="size-3.5" />重试
            </Button>
          </div>
        ) : locks.length === 0 ? (
          <div className="py-[40px] text-center text-[12px] text-muted-foreground">还没有设置任何访问密码</div>
        ) : (
          locks.map((lock) => (
            <div key={`${lock.kind}:${lock.name}`} className="flex items-center gap-[10px] border-b border-border/10 px-[14px] py-[10px] last:border-b-0 sm:grid sm:grid-cols-[90px_minmax(0,1fr)_120px_80px]">
              <Badge variant="outline" className="w-fit shrink-0 text-[11px] font-normal text-muted-foreground">
                {KIND_LABEL[lock.kind]}
              </Badge>
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground/80">{lock.name}</span>
              <span className="hidden text-[11px] text-muted-foreground sm:block">{lock.updatedAt ? lock.updatedAt.slice(0, 10) : ""}</span>
              <div className="flex shrink-0 justify-end sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => void remove(lock)}
                  disabled={saving}
                  aria-label={`移除 ${lock.name} 的密码`}
                  className="h-[44px] w-[44px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:h-[32px] sm:w-[32px]"
                >
                  <Icon name="trash" className="size-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
