import { useState, useEffect, useCallback, useRef } from "react";
import {
  fetchMedia, deleteMedia, uploadImage,
  localizeAllImages,
  transferLocalToImgbed, transferExternalToImgbed, transferKeysToImgbed,
  type MediaItem,
} from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useSiteSettings } from "@/lib/site-settings";
import { formatSiteDate } from "@/lib/date-format";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageFile(name: string): boolean {
  return /\.(jpg|jpeg|png|gif|webp|svg|ico|bmp|avif)$/i.test(name);
}

type ViewMode = "grid" | "list";

export function AdminMedia() {
  const { dateSettings } = useSiteSettings();
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [localizing, setLocalizing] = useState(false);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);
  // 转存图床：类型勾选（图片默认勾选，视频可选）与进行中的操作
  const [transferTypes, setTransferTypes] = useState<{ image: boolean; video: boolean }>({ image: true, video: false });
  const [transferring, setTransferring] = useState<"" | "local" | "external" | "keys">("");

  useEffect(() => {
    document.title = "媒体资产 | Monolith";
    loadMedia();
  }, []);

  const loadMedia = useCallback(() => {
    setLoading(true);
    fetchMedia().then(setMedia).finally(() => setLoading(false));
  }, []);

  const handleUpload = async (files: FileList | File[]) => {
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        await uploadImage(file);
      }
      loadMedia();
    } catch (err) {
      console.error(err);
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      handleUpload(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) {
      handleUpload(e.dataTransfer.files);
    }
  };

  const handleDeleteSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`确定删除选中的 ${selected.size} 个文件？此操作不可撤销。`)) return;
    setDeleting(true);
    try {
      for (const key of selected) {
        await deleteMedia(key);
      }
      setMedia((prev) => prev.filter((m) => !selected.has(m.key)));
      setSelected(new Set());
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSingle = async (key: string) => {
    if (!confirm("确定删除此文件？")) return;
    setDeleting(true);
    try {
      await deleteMedia(key);
      setMedia((prev) => prev.filter((m) => m.key !== key));
      setSelected((prev) => { const s = new Set(prev); s.delete(key); return s; });
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelect = (key: string) => {
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(key)) s.delete(key);
      else s.add(key);
      return s;
    });
  };

  const selectAll = () => {
    if (selected.size === media.length) setSelected(new Set());
    else setSelected(new Set(media.map((m) => m.key)));
  };

  const copyUrl = (url: string) => {
    // 图床直链已是绝对 URL，不能无条件拼 origin；R2/S3 的 /cdn/ 相对路径仍按站点解析
    const full = new URL(url, window.location.origin).href;
    navigator.clipboard.writeText(full);
    setCopied(url);
    setTimeout(() => setCopied(null), 2000);
  };

  const totalSize = media.reduce((acc, m) => acc + m.size, 0);

  const transferBusy = transferring !== "";

  const transferTypeLabel = () => [
    transferTypes.image ? "图片" : "",
    transferTypes.video ? "视频" : "",
  ].filter(Boolean).join(" + ") || "（未选择）";

  const reportTransferResult = (result: { totalTransferred: number; totalFailed: number; posts: unknown[]; errors?: string[] }, verb: string) => {
    if (result.totalTransferred > 0) {
      setMsg({
        text: `已${verb} ${result.totalTransferred} 个媒体（涉及 ${result.posts.length} 篇文章）${result.totalFailed ? `，${result.totalFailed} 个失败` : ""}`,
        type: "success",
      });
    } else if (result.totalFailed > 0) {
      setMsg({ text: `${verb}失败 ${result.totalFailed} 个${result.errors?.length ? `：${result.errors[0]}` : ""}`, type: "error" });
    } else {
      setMsg({ text: "没有匹配转存范围的媒体", type: "success" });
    }
  };

  const handleTransferAllLocal = async () => {
    if (!confirm(`确定将所有文章引用的本地${transferTypeLabel()}转存到图床？\n正文引用将改写为图床直链，原对象保留作备份。`)) return;
    setTransferring("local");
    setMsg(null);
    try {
      const result = await transferLocalToImgbed({ scope: "all", types: transferTypes });
      reportTransferResult(result, "转存");
      loadMedia();
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "本地转存失败", type: "error" });
    } finally {
      setTransferring("");
    }
  };

  const handleTransferAllExternal = async () => {
    if (!confirm(`确定将所有文章的外链${transferTypeLabel()}直传到图床？\n下载外链后直接上传图床，不经过本地对象存储。`)) return;
    setTransferring("external");
    setMsg(null);
    try {
      const result = await transferExternalToImgbed({ scope: "all", types: transferTypes });
      reportTransferResult(result, "直传");
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "外链直传失败", type: "error" });
    } finally {
      setTransferring("");
    }
  };

  const handleTransferSingle = async (key: string) => {
    if (!confirm("确定将此文件转存到图床，并改写引用它的文章？")) return;
    setTransferring("keys");
    setMsg(null);
    try {
      const result = await transferKeysToImgbed({ keys: [key], types: { image: true, video: true } });
      reportTransferResult(result, "转存");
      loadMedia();
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "转存失败", type: "error" });
    } finally {
      setTransferring("");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[960px] px-[16px] py-[28px] sm:px-[20px] sm:py-[32px]">
      {/* ─── 顶栏 ─── */}
      <div className="mb-[24px] flex flex-col gap-[12px] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">媒体资产</h1>
          <p className="mt-[3px] text-[13px] text-muted-foreground">
            {media.length} 个文件 · 共 {formatSize(totalSize)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[8px]">
          {selected.size > 0 && (
            <Button
              type="button"
              variant="destructive"
              loading={deleting}
              onClick={handleDeleteSelected}
              className="min-h-[44px] px-[12px] text-[12px] sm:min-h-[36px]"
            >
              {!deleting && <Icon name="trash" className="size-3.5" />}
              删除 ({selected.size})
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            loading={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-[14px] text-[12px] sm:min-h-[36px]"
          >
            {!uploading && <Icon name="upload" className="size-3.5" />}
            {uploading ? "上传中..." : "上传"}
          </Button>
          <input ref={fileInputRef} type="file" multiple accept="image/*" onChange={handleFileInput} className="hidden" />
          <SegmentedControl
            aria-label="媒体视图模式"
            size="md"
            value={viewMode}
            onValueChange={(value) => setViewMode(value as ViewMode)}
            className="w-auto"
            items={[
              { value: "grid", label: <span className="inline-flex items-center gap-[4px]"><Icon name="grid" className="h-[14px] w-[14px]" /><span className="sr-only">网格视图</span></span> },
              { value: "list", label: <span className="inline-flex items-center gap-[4px]"><Icon name="list" className="h-[14px] w-[14px]" /><span className="sr-only">列表视图</span></span> },
            ]}
          />
        </div>
      </div>

      {/* ─── 拖拽上传区域 ─── */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`mb-[20px] rounded-xl border-2 border-dashed py-[32px] text-center transition-all ${
          dragOver
            ? "border-foreground/35 bg-foreground/[0.04]"
            : "border-border/25 hover:border-border/40"
        }`}
      >
        <Icon name="upload" className={`mx-auto mb-[8px] h-[24px] w-[24px] ${dragOver ? "text-foreground/72" : "text-muted-foreground/25"}`} />
        <p className="text-[13px] text-muted-foreground">
          {dragOver ? "松开以上传" : "拖拽文件到此处，或"}
          {!dragOver && (
            <Button type="button" variant="link" size="sm" onClick={() => fileInputRef.current?.click()} className="ml-[2px] h-auto p-0 text-[13px]">
              选择文件
            </Button>
          )}
        </p>
      </div>

      {/* ─── 外链图片转本地 ─── */}
      <Card className="mb-[16px] flex flex-col gap-[10px] bg-card/25 p-[14px] shadow-none sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[13px] text-foreground flex items-center gap-[5px]">
            <Icon name="image-down" className="h-[13px] w-[13px] text-muted-foreground/60" />外链图片转本地
          </p>
          <p className="text-[11px] text-muted-foreground mt-[1px] ml-[18px]">扫描所有文章，将外链图片下载到对象存储并替换 URL</p>
        </div>
        <Button
          type="button"
          variant="outline"
          loading={localizing}
          onClick={async () => {
            if (!confirm("确定扫描所有文章并转换外链图片？\n这可能需要较长时间。")) return;
            setLocalizing(true);
            setMsg(null);
            try {
              const result = await localizeAllImages();
              if (result.totalReplaced > 0) {
                setMsg({ text: `已转换 ${result.totalReplaced} 张图片（涉及 ${result.posts.length} 篇文章）${result.totalFailed ? `，${result.totalFailed} 张失败` : ""}`, type: "success" });
                loadMedia();
              } else {
                setMsg({ text: "所有文章均无外链图片", type: "success" });
              }
            } catch { setMsg({ text: "批量转换失败", type: "error" }); }
            setLocalizing(false);
          }}
          className="min-h-[40px] shrink-0 px-[12px] text-[12px] sm:min-h-[34px]"
        >
          {localizing ? "扫描中..." : "批量转换"}
        </Button>
      </Card>
      {/* ─── 转存图床 ─── */}
      <Card className="mb-[16px] bg-card/25 p-[14px] shadow-none">
        <div className="flex flex-col gap-[10px] sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] text-foreground flex items-center gap-[5px]">
              <Icon name="cloud-upload" className="h-[13px] w-[13px] shrink-0 text-muted-foreground/60" />转存图床
            </p>
            <p className="mt-[1px] ml-[18px] text-[11px] text-muted-foreground">
              本地存量与外链媒体转入图床（IMGBED_* 配置），正文引用改写为图床直链
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-[6px]">
            <label className="flex min-h-[36px] cursor-pointer select-none items-center gap-[4px] rounded-md px-[6px] text-[11px] text-muted-foreground transition-colors hover:text-foreground">
              <input
                type="checkbox"
                checked={transferTypes.image}
                onChange={(e) => setTransferTypes((prev) => ({ ...prev, image: e.target.checked }))}
                className="rounded accent-foreground"
              />图片
            </label>
            <label className="flex min-h-[36px] cursor-pointer select-none items-center gap-[4px] rounded-md px-[6px] text-[11px] text-muted-foreground transition-colors hover:text-foreground">
              <input
                type="checkbox"
                checked={transferTypes.video}
                onChange={(e) => setTransferTypes((prev) => ({ ...prev, video: e.target.checked }))}
                className="rounded accent-foreground"
              />视频
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={handleTransferAllLocal}
              disabled={transferBusy || localizing}
              loading={transferring === "local"}
              className="min-h-[40px] px-[12px] text-[12px] sm:min-h-[34px]"
            >
              {transferring !== "local" && <Icon name="cloud-upload" className="size-3.5" />}
              {transferring === "local" ? "转存中..." : "本地存量转存"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleTransferAllExternal}
              disabled={transferBusy || localizing}
              loading={transferring === "external"}
              className="min-h-[40px] px-[12px] text-[12px] sm:min-h-[34px]"
            >
              {transferring !== "external" && <Icon name="image-down" className="size-3.5" />}
              {transferring === "external" ? "直传中..." : "外链直传"}
            </Button>
          </div>
        </div>
      </Card>
      {msg && (
        <div className={`mb-[12px] rounded-md px-[12px] py-[8px] text-[12px] ${
          msg.type === "success"
            ? "border border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/20 dark:text-emerald-400"
            : "border border-red-600/30 bg-red-500/10 text-red-700 dark:border-red-500/20 dark:text-red-400"
        }`}>
          {msg.text}
        </div>
      )}

      {/* ─── 全选 ─── */}
      {media.length > 0 && (
        <div className="mb-[8px] flex items-center justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={selectAll} className="h-[32px] px-[8px] text-[12px] text-muted-foreground hover:text-foreground">
            {selected.size === media.length ? "取消全选" : "全选"}
          </Button>
          <span className="text-[11px] text-muted-foreground">{media.length} 个文件</span>
        </div>
      )}

      {/* ─── 文件列表 ─── */}
      {loading ? (
        <div className={viewMode === "grid" ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-[10px]" : "space-y-[4px]"}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className={`animate-pulse rounded-xl bg-card/15 ${viewMode === "grid" ? "aspect-square" : "h-[56px]"}`} />
          ))}
        </div>
      ) : media.length === 0 ? (
        <Card variant="outline" className="border-dashed py-[48px] text-center">
          <Icon name="image" className="mx-auto mb-[10px] h-[20px] w-[20px] text-muted-foreground/25" />
          <p className="text-[13px] text-muted-foreground">还没有上传任何文件</p>
        </Card>
      ) : viewMode === "grid" ? (
        /* ─── 网格视图 ─── */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-[10px]">
          {media.map((item) => (
            <div
              key={item.key}
              className={`group relative rounded-xl border overflow-hidden cursor-pointer transition-all ${
                selected.has(item.key)
                  ? "border-foreground/42 ring-1 ring-foreground/20"
                  : "border-border/25 hover:border-border/45"
              }`}
              onClick={() => toggleSelect(item.key)}
            >
              {/* 缩略图 */}
              <div className="aspect-square bg-card/15 flex items-center justify-center overflow-hidden">
                {isImageFile(item.name) ? (
                  <img src={item.url} alt={item.name} className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <Icon name="image" className="h-[32px] w-[32px] text-muted-foreground/20" />
                )}
              </div>

              {/* 选中指示器 */}
              <div className={`absolute top-[6px] left-[6px] h-[20px] w-[20px] rounded-full border-2 flex items-center justify-center transition-all ${
                selected.has(item.key)
                  ? "bg-foreground border-foreground"
                  : "border-white/40 bg-black/30 opacity-0 group-hover:opacity-100"
              }`}>
                {selected.has(item.key) && <Icon name="check" className="h-[12px] w-[12px] text-background" />}
              </div>

              {/* 操作覆盖层 */}
              <div className="absolute top-[6px] right-[6px] flex gap-[2px] transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPreview(item); }}
                  aria-label={`预览 ${item.name}`}
                  title="预览"
                  className="p-[6px] rounded-md bg-black/55 text-white/90 hover:bg-black/75 transition-colors"
                >
                  <Icon name="eye" className="h-[12px] w-[12px]" />
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); copyUrl(item.url); }}
                  aria-label={`复制 ${item.name} 链接`}
                  title="复制链接"
                  className="p-[6px] rounded-md bg-black/55 text-white/90 hover:bg-black/75 transition-colors"
                >
                  {copied === item.url ? <Icon name="check" className="h-[12px] w-[12px] text-emerald-300" /> : <Icon name="copy" className="h-[12px] w-[12px]" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); handleTransferSingle(item.key); }}
                  disabled={transferBusy}
                  aria-label={`转存 ${item.name} 到图床`}
                  title="转存图床"
                  className="p-[6px] rounded-md bg-black/55 text-white/90 hover:bg-black/75 transition-colors disabled:opacity-40"
                >
                  <Icon name="cloud-upload" className="h-[12px] w-[12px]" />
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); handleDeleteSingle(item.key); }}
                  aria-label={`删除 ${item.name}`}
                  title="删除"
                  className="p-[6px] rounded-md bg-black/55 text-white/90 hover:bg-red-600/90 transition-colors"
                >
                  <Icon name="trash" className="h-[12px] w-[12px]" />
                </button>
              </div>

              {/* 文件信息 */}
              <div className="px-[8px] py-[6px] bg-card/30">
                <p className="text-[11px] text-foreground/80 truncate">{item.name}</p>
                <p className="text-[10px] text-muted-foreground">{formatSize(item.size)}</p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* ─── 列表视图 ─── */
        <Card className="overflow-hidden bg-card/20 shadow-none">
          {media.map((item, i) => (
            <div
              key={item.key}
              className={`group flex items-center gap-[12px] px-[16px] py-[10px] ${i < media.length - 1 ? "border-b border-border/12" : ""} hover:bg-card/20 transition-colors cursor-pointer ${
                selected.has(item.key) ? "bg-foreground/[0.04]" : ""
              }`}
              onClick={() => toggleSelect(item.key)}
            >
              {/* 选中框 */}
              <div className={`h-[18px] w-[18px] rounded border-2 shrink-0 flex items-center justify-center transition-all ${
                selected.has(item.key)
                  ? "bg-foreground border-foreground"
                  : "border-border/35"
              }`}>
                {selected.has(item.key) && <Icon name="check" className="h-[11px] w-[11px] text-background" />}
              </div>

              {/* 缩略图 */}
              <div className="h-[40px] w-[40px] rounded-md bg-card/25 overflow-hidden shrink-0 flex items-center justify-center">
                {isImageFile(item.name) ? (
                  <img src={item.url} alt={item.name} className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <Icon name="image" className="h-[16px] w-[16px] text-muted-foreground/25" />
                )}
              </div>

              {/* 文件信息 */}
              <div className="flex-1 min-w-0">
                <p className="text-[13px] text-foreground truncate">{item.name}</p>
                <p className="text-[11px] text-muted-foreground">{formatSize(item.size)} · {formatSiteDate(item.uploaded, dateSettings)}</p>
              </div>

              {/* 操作 */}
              <div className="flex items-center gap-[2px] shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(e) => { e.stopPropagation(); setPreview(item); }}
                  aria-label={`预览 ${item.name}`}
                  title="预览"
                  className="h-[36px] w-[36px] text-muted-foreground hover:text-foreground"
                >
                  <Icon name="eye" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(e) => { e.stopPropagation(); copyUrl(item.url); }}
                  aria-label={`复制 ${item.name} 链接`}
                  title="复制链接"
                  className="h-[36px] w-[36px] text-muted-foreground hover:text-foreground"
                >
                  {copied === item.url ? <Icon name="check" className="size-3.5 text-emerald-700 dark:text-emerald-400" /> : <Icon name="copy" className="size-3.5" />}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(e) => { e.stopPropagation(); handleTransferSingle(item.key); }}
                  disabled={transferBusy}
                  aria-label={`转存 ${item.name} 到图床`}
                  title="转存图床"
                  className="h-[36px] w-[36px] text-muted-foreground hover:text-foreground"
                >
                  <Icon name="cloud-upload" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(e) => { e.stopPropagation(); handleDeleteSingle(item.key); }}
                  aria-label={`删除 ${item.name}`}
                  title="删除"
                  className="h-[36px] w-[36px] text-muted-foreground hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-400"
                >
                  <Icon name="trash" className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* ─── 图片预览灯箱 ─── */}
      <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        {preview && (
          <DialogContent showCloseButton={false} className="flex max-h-[92vh] flex-col gap-[12px] overflow-hidden p-[16px] sm:max-w-[780px]">
            <DialogHeader className="shrink-0 flex-row items-start justify-between gap-[12px] text-left">
              <div className="min-w-0">
                <DialogTitle className="truncate text-[15px]">{preview.name}</DialogTitle>
                <DialogDescription className="mt-[2px] text-[12px]">
                  {formatSize(preview.size)} · {formatSiteDate(preview.uploaded, dateSettings)}
                </DialogDescription>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setPreview(null)} aria-label="关闭预览" className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground">
                <Icon name="x" className="size-4" />
              </Button>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 max-h-[calc(92vh-204px)] items-center justify-center overflow-hidden rounded-lg bg-background/40 sm:max-h-[calc(92vh-148px)]">
              {isImageFile(preview.name) ? (
                <img
                  src={preview.url}
                  alt={preview.name}
                  className="max-h-[calc(92vh-204px)] max-w-full rounded-lg object-contain sm:max-h-[calc(92vh-148px)]"
                />
              ) : (
                <div className="flex h-[200px] w-full items-center justify-center">
                  <Icon name="image" className="h-[48px] w-[48px] text-muted-foreground/25" />
                </div>
              )}
            </div>
            <DialogFooter className="shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => copyUrl(preview.url)}
                className="min-h-[40px] px-[12px] text-[12px] sm:min-h-[34px]"
              >
                {copied === preview.url ? <Icon name="check" className="size-3.5 text-emerald-700 dark:text-emerald-400" /> : <Icon name="copy" className="size-3.5" />}
                {copied === preview.url ? "已复制" : "复制链接"}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => { handleDeleteSingle(preview.key); setPreview(null); }}
                className="min-h-[40px] px-[12px] text-[12px] sm:min-h-[34px]"
              >
                <Icon name="trash" className="size-3.5" />删除
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
