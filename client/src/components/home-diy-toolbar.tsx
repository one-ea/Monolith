import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  decodeHomeLayoutShareCode,
  encodeHomeLayoutShareCode,
  HOME_BLOCK_META,
  HOME_LAYOUT_PRESET_IDS,
  HOME_LAYOUT_PRESET_META,
  serializeHomeLayout,
  type HomeBlockId,
  type HomeLayoutConfig,
  type HomeLayoutPresetId,
  type HomeSurfaceStyle,
} from "@/lib/home-layout";
import { cn } from "@/lib/utils";

export type HomeLayoutEditScope = "visitor" | "site";

interface HomeDiyToolbarProps {
  layout: HomeLayoutConfig;
  scope: HomeLayoutEditScope;
  isAdmin: boolean;
  visitorDiyEnabled: boolean;
  source: "visitor" | "site" | "default";
  dirty: boolean;
  saving: boolean;
  saveMessage: string;
  canUndo: boolean;
  canRedo: boolean;
  onScopeChange: (scope: HomeLayoutEditScope) => void;
  onSelectPreset: (preset: HomeLayoutPresetId) => void;
  onSurfaceChange: (style: HomeSurfaceStyle) => void;
  onToggleBlock: (id: HomeBlockId) => void;
  onMoveBlockOffset: (id: HomeBlockId, delta: -1 | 1) => void;
  onApplyImportedLayout: (layout: HomeLayoutConfig) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onSave: () => void;
  onClose: () => void;
}

const SURFACE_OPTIONS: { id: HomeSurfaceStyle; label: string }[] = [
  { id: "classic", label: "原版" },
  { id: "soft", label: "去框感" },
  { id: "bordered", label: "清晰框" },
];

export function HomeDiyToolbar({
  layout,
  scope,
  isAdmin,
  visitorDiyEnabled,
  source,
  dirty,
  saving,
  saveMessage,
  canUndo,
  canRedo,
  onScopeChange,
  onSelectPreset,
  onSurfaceChange,
  onToggleBlock,
  onMoveBlockOffset,
  onApplyImportedLayout,
  onUndo,
  onRedo,
  onReset,
  onSave,
  onClose,
}: HomeDiyToolbarProps) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTab, setShareTab] = useState<"export" | "import" | "json">("export");
  const [importDraft, setImportDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [jsonDraft, setJsonDraft] = useState("");
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 639px)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 639px)");
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (shareOpen) {
      setJsonDraft(JSON.stringify(layout, null, 2));
      setCopied(false);
    }
  }, [shareOpen, layout]);

  const shareCode = useMemo(() => encodeHomeLayoutShareCode(layout), [layout]);
  const visibleCount = layout.blocks.filter((block) => block.visible).length;
  const articleOverrideCount = Object.keys(layout.articleOverrides).length;

  const importCheck = useMemo(() => {
    if (!importDraft.trim()) return null;
    return decodeHomeLayoutShareCode(importDraft);
  }, [importDraft]);

  const jsonCheck = useMemo(() => {
    if (shareTab !== "json" || !jsonDraft.trim()) return null;
    return decodeHomeLayoutShareCode(jsonDraft);
  }, [shareTab, jsonDraft]);

  const handleCopyShareCode = async () => {
    try {
      await navigator.clipboard.writeText(shareCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `monolith-home-layout-${layout.preset}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div
        role="region"
        aria-label="首页 DIY 布局工具栏"
        className="home-diy-toolbar sticky top-[calc(56px+env(safe-area-inset-top))] z-40 mb-[16px] rounded-md border border-border/65 bg-popover/94 px-[10px] py-[8px] shadow-sm backdrop-blur-md sm:px-[12px] sm:py-[10px]"
      >
        {/* 移动端紧凑双行栏 */}
        <div className="flex flex-col gap-[8px] sm:hidden">
          <div className="flex items-center gap-[6px]">
            <span className="inline-flex min-h-[28px] shrink-0 items-center gap-[5px] rounded-full bg-ring/12 px-[8px] font-mono text-[11px] font-medium text-foreground">
              <span className="h-[6px] w-[6px] rounded-full bg-ring" aria-hidden="true" />
              DIY
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setLibraryOpen(true)} className="min-h-[36px] gap-[4px] px-[10px] text-[12px]">
              <Icon name="sliders" className="h-[13px] w-[13px]" />
              顺序
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={saving}
              onClick={onSave}
              className="ml-auto min-h-[36px] gap-[4px] px-[10px] text-[12px]"
            >
              <Icon name="save" className="h-[13px] w-[13px]" />
              {saving ? "保存…" : scope === "site" ? "发布" : "保存"}
              {dirty && !saving && <span className="h-[5px] w-[5px] rounded-full bg-current opacity-85" aria-hidden="true" />}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} className="min-h-[36px] px-[8px] text-[12px]">
              完成
            </Button>
          </div>
          <div className="flex items-center gap-[6px] overflow-x-auto pb-[2px] [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden">
            {isAdmin && visitorDiyEnabled && (
              <div className="inline-flex shrink-0 rounded-md border border-border/60 bg-background/55 p-[2px]" role="group" aria-label="保存作用域">
                <button
                  type="button"
                  aria-pressed={scope === "visitor"}
                  onClick={() => onScopeChange("visitor")}
                  className={cn(
                    "min-h-[30px] rounded-[4px] px-[8px] text-[11px] whitespace-nowrap",
                    scope === "visitor" ? "bg-card text-foreground" : "text-muted-foreground",
                  )}
                >
                  本地
                </button>
                <button
                  type="button"
                  aria-pressed={scope === "site"}
                  onClick={() => onScopeChange("site")}
                  className={cn(
                    "min-h-[30px] rounded-[4px] px-[8px] text-[11px] whitespace-nowrap",
                    scope === "site" ? "bg-card text-foreground" : "text-muted-foreground",
                  )}
                >
                  全站
                </button>
              </div>
            )}
            {HOME_LAYOUT_PRESET_IDS.map((presetId) => {
              const active = layout.preset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectPreset(presetId)}
                  className={cn(
                    "min-h-[32px] shrink-0 whitespace-nowrap rounded-md border px-[9px] text-[12px] transition-colors",
                    active
                      ? "border-ring/65 bg-ring/12 font-medium text-foreground"
                      : "border-border/55 bg-background/40 text-muted-foreground",
                  )}
                >
                  {HOME_LAYOUT_PRESET_META[presetId].label}
                </button>
              );
            })}
            <span className="h-[16px] w-px shrink-0 bg-border/50" aria-hidden="true" />
            {SURFACE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={layout.surfaceStyle === opt.id}
                onClick={() => onSurfaceChange(opt.id)}
                className={cn(
                  "min-h-[32px] shrink-0 whitespace-nowrap rounded-md border px-[8px] text-[11px]",
                  layout.surfaceStyle === opt.id
                    ? "border-ring/65 bg-ring/12 font-medium text-foreground"
                    : "border-border/55 bg-background/40 text-muted-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setShareOpen(true)} className="min-h-[32px] shrink-0 gap-[4px] whitespace-nowrap px-[9px] text-[11px]">
              <Icon name="share-2" className="h-[12px] w-[12px]" />
              分享码
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onReset} className="min-h-[32px] shrink-0 whitespace-nowrap px-[9px] text-[11px]">
              恢复默认
            </Button>
          </div>
          {saveMessage && (
            <p className="text-[11px] font-medium text-foreground" role="status">{saveMessage}</p>
          )}
        </div>

        {/* 桌面端工具栏 */}
        <div className="hidden flex-wrap items-center gap-x-[10px] gap-y-[8px] sm:flex">
          <div className="flex items-center gap-[8px]">
            <span className="inline-flex min-h-[28px] items-center gap-[6px] rounded-full border border-ring/40 bg-ring/12 px-[10px] font-mono text-[11px] font-medium text-foreground">
              <span className="h-[6px] w-[6px] rounded-full bg-ring" aria-hidden="true" />
              DIY 编辑态
            </span>

            {isAdmin ? (
              <div className="inline-flex rounded-md border border-border/65 bg-background/60 p-[2px]" role="group" aria-label="保存作用域">
                {visitorDiyEnabled && (
                  <button
                    type="button"
                    aria-pressed={scope === "visitor"}
                    onClick={() => onScopeChange("visitor")}
                    className={cn(
                      "min-h-[30px] rounded-[5px] px-[9px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                      scope === "visitor" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    我的本地
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={scope === "site"}
                  onClick={() => onScopeChange("site")}
                  className={cn(
                    "min-h-[30px] rounded-[5px] px-[9px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                    scope === "site" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  全站默认
                </button>
              </div>
            ) : (
              <Badge variant="outline" className="min-h-[28px] border-border/65 bg-background/50 text-[11px] font-normal text-muted-foreground">
                我的本地视图{source === "visitor" ? "（已覆盖默认）" : ""}
              </Badge>
            )}
          </div>

          <div className="hidden h-[18px] w-px bg-border/55 xl:block" aria-hidden="true" />

          <div className="flex flex-wrap items-center gap-[4px]" role="group" aria-label="布局预设">
            <span className="mr-[2px] text-[11px] text-muted-foreground">预设</span>
            {HOME_LAYOUT_PRESET_IDS.map((presetId) => {
              const active = layout.preset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={active}
                  title={HOME_LAYOUT_PRESET_META[presetId].description}
                  onClick={() => onSelectPreset(presetId)}
                  className={cn(
                    "min-h-[32px] rounded-md border px-[9px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                    active
                      ? "border-ring/65 bg-ring/12 font-medium text-foreground"
                      : "border-border/55 bg-background/40 text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  {HOME_LAYOUT_PRESET_META[presetId].label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-[4px]" role="group" aria-label="边框质感">
            <span className="mr-[2px] text-[11px] text-muted-foreground">框感</span>
            {SURFACE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={layout.surfaceStyle === opt.id}
                onClick={() => onSurfaceChange(opt.id)}
                className={cn(
                  "min-h-[32px] rounded-md border px-[8px] text-[11px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  layout.surfaceStyle === opt.id
                    ? "border-ring/65 bg-ring/12 font-medium text-foreground"
                    : "border-border/55 bg-background/40 text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-[6px]">
            <Button type="button" variant="outline" size="sm" onClick={() => setLibraryOpen(true)} className="min-h-[34px] gap-[5px] text-[12px]">
              <Icon name="sliders" className="h-[13px] w-[13px]" />
              <span className="hidden sm:inline">模块库</span>
              <span className="sm:hidden">调整顺序</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setShareOpen(true)} className="min-h-[34px] gap-[5px] text-[12px]">
              <Icon name="share-2" className="h-[13px] w-[13px]" />
              分享码
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canUndo}
              onClick={onUndo}
              title="撤销"
              aria-label="撤销布局更改"
              className="min-h-[34px] min-w-[34px]"
            >
              <Icon name="rotate-ccw" className="h-[14px] w-[14px]" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canRedo}
              onClick={onRedo}
              title="重做"
              aria-label="重做布局更改"
              className="min-h-[34px] min-w-[34px]"
            >
              <Icon name="repeat" className="h-[14px] w-[14px]" />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onReset} className="min-h-[34px] text-[12px]">
              恢复默认
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={saving}
              onClick={onSave}
              className="min-h-[34px] gap-[5px] text-[12px]"
            >
              <Icon name="save" className="h-[13px] w-[13px]" />
              {saving ? "保存中…" : scope === "site" ? "发布全站默认" : "保存本地布局"}
              {dirty && !saving && <span className="h-[6px] w-[6px] rounded-full bg-current opacity-80" aria-hidden="true" />}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} className="min-h-[34px] text-[12px]">
              完成
            </Button>
          </div>
        </div>

        <div className="mt-[8px] hidden flex-wrap items-center justify-between gap-[8px] border-t border-border/45 pt-[7px] text-[11px] text-muted-foreground sm:flex">
          <span>
            桌面端可拖住模块左上角 <strong className="font-medium text-foreground/85">⋮⋮</strong> 换位、拖右下角缩放宽度；「最新文章」内支持单篇拖拽与改大小。
          </span>
          {saveMessage && (
            <span className="font-medium text-foreground" role="status">
              {saveMessage}
            </span>
          )}
        </div>
      </div>

      {/* 模块库 / 移动端底部调整顺序抽屉 */}
      <Sheet open={libraryOpen} onOpenChange={setLibraryOpen}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className={cn(
            "overflow-y-auto p-[20px]",
            isMobile
              ? "max-h-[82dvh] rounded-t-xl border-t border-border/60 pb-[max(20px,env(safe-area-inset-bottom))]"
              : "w-[min(360px,100vw)]",
          )}
        >
          {isMobile && (
            <div className="mx-auto mb-[6px] h-[4px] w-[36px] shrink-0 rounded-full bg-border" aria-hidden="true" />
          )}
          <SheetHeader className="pr-[36px]">
            <SheetTitle>模块库与顺序</SheetTitle>
            <SheetDescription>
              显隐或上下调整 {layout.blocks.length} 个首页模块（当前显示 {visibleCount} 个）。移动端会自动重排为单列。
            </SheetDescription>
          </SheetHeader>
          <div className="mt-[12px] space-y-[8px]">
            {layout.blocks.map((block, index) => {
              const meta = HOME_BLOCK_META[block.id];
              return (
                <div
                  key={block.id}
                  className={cn(
                    "flex items-center gap-[8px] rounded-md border px-[10px] py-[8px] transition-colors",
                    block.visible
                      ? "border-border/70 bg-card/70"
                      : "border-dashed border-border/55 bg-background/40 opacity-75",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">{meta.label}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {block.colSpan}/12 列 · {meta.description}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-[2px]">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === 0}
                      aria-label={`上移 ${meta.label}`}
                      onClick={() => onMoveBlockOffset(block.id, -1)}
                      className="min-h-[40px] min-w-[36px] sm:min-h-[36px] sm:min-w-[32px]"
                    >
                      <Icon name="chevron-up" className="h-[14px] w-[14px]" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === layout.blocks.length - 1}
                      aria-label={`下移 ${meta.label}`}
                      onClick={() => onMoveBlockOffset(block.id, 1)}
                      className="min-h-[40px] min-w-[36px] sm:min-h-[36px] sm:min-w-[32px]"
                    >
                      <Icon name="chevron-down" className="h-[14px] w-[14px]" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={block.visible ? `隐藏 ${meta.label}` : `显示 ${meta.label}`}
                      aria-pressed={block.visible}
                      onClick={() => onToggleBlock(block.id)}
                      className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px]"
                    >
                      <Icon name={block.visible ? "eye" : "eye-off"} className="h-[14px] w-[14px]" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-[16px] rounded-md border border-border/55 bg-background/50 p-[10px] text-[11px] leading-[1.6] text-muted-foreground">
            {isAdmin
              ? "管理员切换到「全站默认」保存后将写入 settings.home_layout_json，零改数据库 schema；访客仍可本地覆盖。"
              : "你的调整仅保存在当前浏览器 localStorage，随时可点击「恢复默认」回到站长配置。"}
          </p>
        </SheetContent>
      </Sheet>

      {/* 分享码导入 / 导出弹窗 */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-[560px]">
          <DialogHeader>
            <DialogTitle>布局分享码 · 导入 / 导出</DialogTitle>
            <DialogDescription>
              跨设备或与社区分享首页 12 列 Bento 排版（纯结构 JSON，不含任何脚本与样式代码）。
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-[4px] border-b border-border/60 pb-[8px]" role="tablist" aria-label="分享码操作">
            {([
              { id: "export", label: "导出当前布局" },
              { id: "import", label: "导入分享码" },
              { id: "json", label: "JSON 源码" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={shareTab === tab.id}
                onClick={() => setShareTab(tab.id)}
                className={cn(
                  "min-h-[34px] rounded-md px-[12px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  shareTab === tab.id
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-[8px] rounded-md border border-border/60 bg-background/55 px-[12px] py-[8px] text-[12px] text-muted-foreground">
            <span className="font-medium text-foreground">
              {scope === "site" ? "作用域：全站默认" : "作用域：我的本地视图"}
            </span>
            <span>· 12 列网格</span>
            <span>· {visibleCount} 个可见模块</span>
            <span>· {articleOverrideCount} 篇单卡覆盖</span>
            <Badge variant="outline" className="ml-auto font-mono text-[10px]">
              Schema v1
            </Badge>
          </div>

          {shareTab === "export" && (
            <div className="space-y-[12px]">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>当前排版分享码（Base64URL）</span>
                <span className="font-mono">{shareCode.length} 字符</span>
              </div>
              <Textarea
                readOnly
                value={shareCode}
                rows={4}
                className="font-mono text-[11px] leading-[1.6]"
                aria-label="布局分享码"
              />
              <div className="flex flex-wrap items-center gap-[8px]">
                <Button type="button" size="sm" onClick={handleCopyShareCode} className="min-h-[36px] gap-[6px]">
                  <Icon name={copied ? "check" : "copy"} className="h-[14px] w-[14px]" />
                  {copied ? "已复制" : "复制分享码"}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadJson} className="min-h-[36px] gap-[6px]">
                  <Icon name="download" className="h-[14px] w-[14px]" />
                  下载 JSON
                </Button>
              </div>
            </div>
          )}

          {shareTab === "import" && (
            <div className="space-y-[12px]">
              <Textarea
                value={importDraft}
                onChange={(event) => setImportDraft(event.target.value)}
                placeholder="粘贴 mlayout1:... 分享码或布局 JSON"
                rows={4}
                className="font-mono text-[11px] leading-[1.6]"
                aria-label="导入布局分享码"
              />
              {importCheck && (
                <div
                  className={cn(
                    "rounded-md border px-[12px] py-[10px] text-[12px]",
                    importCheck.ok
                      ? "border-emerald-600/35 bg-emerald-500/10 text-foreground"
                      : "border-destructive/45 bg-destructive/10 text-foreground",
                  )}
                >
                  {importCheck.ok ? (
                    <div className="space-y-[4px]">
                      <p className="font-medium">✓ Schema v1 校验通过 · 可安全应用</p>
                      <p className="text-[11px] text-muted-foreground">
                        预设：{HOME_LAYOUT_PRESET_META[importCheck.layout.preset].label} · 可见模块{" "}
                        {importCheck.layout.blocks.filter((b) => b.visible).length} 个 · 手机/平板将自动重排
                      </p>
                      {importCheck.warnings.length > 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          提示：{importCheck.warnings.join("；")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p>校验未通过：{importCheck.error}</p>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-[8px]">
                <Button
                  type="button"
                  size="sm"
                  disabled={!importCheck?.ok}
                  onClick={() => {
                    if (!importCheck?.ok) return;
                    onApplyImportedLayout(importCheck.layout);
                    setImportDraft("");
                    setShareOpen(false);
                  }}
                  className="min-h-[36px] gap-[6px]"
                >
                  <Icon name="upload" className="h-[14px] w-[14px]" />
                  应用到画布
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onReset();
                    setShareOpen(false);
                  }}
                  className="min-h-[36px]"
                >
                  恢复全站默认
                </Button>
              </div>
            </div>
          )}

          {shareTab === "json" && (
            <div className="space-y-[12px]">
              <Textarea
                value={jsonDraft}
                onChange={(event) => setJsonDraft(event.target.value)}
                rows={7}
                className="font-mono text-[11px] leading-[1.6]"
                aria-label="布局 JSON 源码"
              />
              <div className="flex items-center justify-between gap-[8px] text-[11px] text-muted-foreground">
                <span>字节数：{serializeHomeLayout(layout).length} / 16384</span>
                {jsonCheck && !jsonCheck.ok && (
                  <span className="text-destructive">{jsonCheck.error}</span>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                disabled={!jsonCheck?.ok}
                onClick={() => {
                  if (!jsonCheck?.ok) return;
                  onApplyImportedLayout(jsonCheck.layout);
                  setShareOpen(false);
                }}
                className="min-h-[36px]"
              >
                校验并应用 JSON
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
