import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { StatusBanner, LoadErrorNotice } from "@/components/status-notice";
import {
  createAdminNote,
  deleteAdminNote,
  fetchAdminNotes,
  updateAdminNote,
  type NoteItem,
} from "@/lib/api";
import { formatSiteDate } from "@/lib/date-format";
import { useSiteSettings } from "@/lib/site-settings";

function parseTagInput(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseMediaLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function AdminNotes() {
  const { dateSettings } = useSiteSettings();
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [content, setContent] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [mediaText, setMediaText] = useState("");
  const [pinned, setPinned] = useState(false);
  const [published, setPublished] = useState(true);

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await fetchAdminNotes(50);
      setNotes(data.items);
    } catch {
      setLoadError("碎碎念列表加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "碎碎念管理 | Monolith";
    void loadNotes();
  }, [loadNotes]);

  const resetForm = () => {
    setEditingId(null);
    setContent("");
    setTagsText("");
    setLinkUrl("");
    setLinkTitle("");
    setMediaText("");
    setPinned(false);
    setPublished(true);
  };

  const startEdit = (note: NoteItem) => {
    setEditingId(note.id);
    setContent(note.content);
    setTagsText(note.tags.join(", "));
    setLinkUrl(note.linkUrl);
    setLinkTitle(note.linkTitle);
    setMediaText(note.mediaUrls.join("\n"));
    setPinned(note.pinned);
    setPublished(note.published);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!content.trim()) {
      setNotice({ text: "请输入碎碎念内容", tone: "error" });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        content: content.trim(),
        tags: parseTagInput(tagsText),
        linkUrl: linkUrl.trim(),
        linkTitle: linkTitle.trim(),
        mediaUrls: parseMediaLines(mediaText),
        pinned,
        published,
      };
      if (editingId !== null) {
        await updateAdminNote(editingId, payload);
        setNotice({ text: "已更新碎碎念", tone: "success" });
      } else {
        await createAdminNote(payload);
        setNotice({ text: "已发布新碎碎念", tone: "success" });
      }
      resetForm();
      await loadNotes();
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存失败", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (note: NoteItem) => {
    try {
      await updateAdminNote(note.id, { pinned: !note.pinned });
      await loadNotes();
    } catch {
      setNotice({ text: "更新置顶状态失败", tone: "error" });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteAdminNote(id);
      if (editingId === id) resetForm();
      setNotice({ text: "已删除碎碎念", tone: "success" });
      await loadNotes();
    } catch {
      setNotice({ text: "删除失败", tone: "error" });
    }
  };

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-[20px]">
      <div className="flex flex-wrap items-end justify-between gap-[12px]">
        <div>
          <h1 className="font-heading text-[24px] font-semibold tracking-[-0.02em] text-foreground">
            碎碎念管理
          </h1>
          <p className="mt-[4px] text-[13px] text-muted-foreground">
            发布短动态、更新 /now 置顶状态，也支持通过 MCP_API_TOKEN 调用 POST /api/admin/notes 快捷发文。
          </p>
        </div>
        <a
          href="/notes"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[38px] items-center gap-[6px] rounded-md border border-border/30 bg-background/40 px-[12px] text-[12px] text-foreground transition-colors hover:bg-accent/30"
        >
          <Icon name="external-link" className="h-[13px] w-[13px]" />
          打开前台 /notes
        </a>
      </div>

      {notice && (
        <StatusBanner tone={notice.tone}>{notice.text}</StatusBanner>
      )}

      <Card className="bg-card/25 p-[16px] sm:p-[20px] shadow-none">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-[12px]">
          <div className="flex items-center justify-between gap-[8px]">
            <label htmlFor="note-content" className="text-[13px] font-medium text-foreground">
              {editingId !== null ? `编辑碎碎念 #${editingId}` : "发一条新碎碎念"}
            </label>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {Array.from(content).length} / 1000
            </span>
          </div>
          <Textarea
            id="note-content"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="记下一段想法、摘录或最近在做的事…"
            className="min-h-[110px] text-[14px]"
          />

          <div className="grid gap-[10px] sm:grid-cols-2">
            <Input
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              placeholder="标签（逗号分隔，如 Cloudflare, 随笔）"
              aria-label="碎碎念标签"
              className="h-[38px] text-[13px]"
            />
            <Input
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="外链地址（可选，https://...）"
              aria-label="外链地址"
              className="h-[38px] text-[13px]"
            />
            <Input
              value={linkTitle}
              onChange={(event) => setLinkTitle(event.target.value)}
              placeholder="外链标题（可选）"
              aria-label="外链标题"
              className="h-[38px] text-[13px]"
            />
            <Input
              value={mediaText}
              onChange={(event) => setMediaText(event.target.value)}
              placeholder="配图 URL（可选，如 /cdn/uploads/...）"
              aria-label="配图 URL"
              className="h-[38px] text-[13px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-[10px] pt-[4px]">
            <div className="flex flex-wrap items-center gap-[14px] text-[13px] text-muted-foreground">
              <label className="inline-flex cursor-pointer items-center gap-[6px]">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(event) => setPinned(event.target.checked)}
                  className="h-[15px] w-[15px] accent-primary"
                />
                <span>置顶为 /now 状态</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-[6px]">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(event) => setPublished(event.target.checked)}
                  className="h-[15px] w-[15px] accent-primary"
                />
                <span>立即公开</span>
              </label>
            </div>
            <div className="flex items-center gap-[8px]">
              {editingId !== null && (
                <Button type="button" variant="outline" onClick={resetForm} className="min-h-[40px]">
                  取消编辑
                </Button>
              )}
              <Button type="submit" variant="primary" loading={saving} className="min-h-[40px] gap-[6px]">
                {!saving && <Icon name="send" className="h-[14px] w-[14px]" />}
                {editingId !== null ? "保存修改" : "发布动态"}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <Card className="bg-card/20 p-[14px] shadow-none">
        <p className="mb-[6px] text-[12px] font-medium text-foreground">内置 MCP 与终端快捷发文</p>
        <p className="mb-[8px] text-[12px] leading-[1.6] text-muted-foreground">
          已内置远程 MCP 端点 <code className="rounded bg-background/60 px-[5px] py-[1px] font-mono text-[11px] text-foreground">/api/mcp</code>（含 <code className="font-mono text-[11px]">list_notes / create_note / update_note / delete_note</code> 等工具），也可在「站点配置 → 通知与集成」复制客户端配置，或直接调用下方 REST 接口：
        </p>
        <pre className="overflow-x-auto rounded-md border border-border/20 bg-background/60 p-[10px] font-mono text-[11px] leading-[1.6] text-muted-foreground">
{`curl -X POST https://你的域名/api/admin/notes \\
  -H "Authorization: Bearer $MCP_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"刚上线了双向链接知识图谱","tags":["Monolith"],"pinned":false}'`}
        </pre>
      </Card>

      {loading ? (
        <div className="space-y-[10px]">
          {[1, 2, 3].map((i) => <div key={i} className="h-[80px] animate-pulse rounded-md bg-card/20" />)}
        </div>
      ) : loadError ? (
        <LoadErrorNotice message={loadError} onRetry={() => void loadNotes()} />
      ) : notes.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/25 py-[40px] text-center text-[13px] text-muted-foreground">
          还没有发布过碎碎念。
        </div>
      ) : (
        <div className="space-y-[10px]">
          {notes.map((note) => (
            <Card key={note.id} className="bg-card/22 p-[14px] shadow-none">
              <div className="flex flex-col gap-[10px] sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-[6px]">
                  <div className="flex flex-wrap items-center gap-[6px] text-[11px] text-muted-foreground">
                    <span className="font-mono tabular-nums">#{note.id}</span>
                    <span>{formatSiteDate(note.createdAt, dateSettings)}</span>
                    {note.pinned && <Badge variant="secondary">置顶</Badge>}
                    {!note.published && <Badge variant="outline">草稿</Badge>}
                    {note.tags.map((tag) => (
                      <Badge key={tag} variant="outline" className="font-normal">#{tag}</Badge>
                    ))}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.7] text-foreground">
                    {note.content}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-[6px]">
                  <Button type="button" variant="outline" size="xs" onClick={() => void handleTogglePin(note)} className="min-h-[34px] px-[8px]">
                    {note.pinned ? "取消置顶" : "置顶"}
                  </Button>
                  <Button type="button" variant="outline" size="xs" onClick={() => startEdit(note)} className="min-h-[34px] px-[8px]">
                    编辑
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void handleDelete(note.id)}
                    className="min-h-[34px] px-[8px] text-red-700 hover:bg-red-500/10 dark:text-red-400"
                  >
                    删除
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
