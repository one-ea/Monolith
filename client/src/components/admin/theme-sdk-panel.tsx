import { useMemo, useRef, useState } from "react";
import { validateCustomThemeJson, type CustomThemePack } from "@monolith/seo-core";
import type { Theme } from "@/lib/theme/theme";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Icon } from "@/components/ui/icon";
import {
  applyCustomThemeJson,
  COMMUNITY_THEME_PRESETS,
  decodeThemePackShareCode,
  encodeThemePackShareCode,
  snapshotCurrentThemePack,
} from "@/lib/theme/custom-theme";

interface ThemeSdkPanelProps {
  value: string;
  siteTitle: string;
  currentThemeDesign?: Theme;
  onSwitchBaseTheme?: (design: Theme) => void;
  onChange: (nextJson: string) => void;
}

export function ThemeSdkPanel({
  value,
  siteTitle,
  currentThemeDesign,
  onSwitchBaseTheme,
  onChange,
}: ThemeSdkPanelProps) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [shareInput, setShareInput] = useState("");
  const [previewMode, setPreviewMode] = useState<"dark" | "light">(() =>
    typeof document !== "undefined" && document.documentElement.getAttribute("data-mode") === "light" ? "light" : "dark",
  );
  const [copiedKey, setCopiedKey] = useState<"" | "json" | "share">("");
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    const trimmed = draft.trim();
    if (!trimmed) return null;
    return validateCustomThemeJson(trimmed);
  }, [draft]);

  const activePack: CustomThemePack | null = parsed && parsed.ok ? parsed.theme : null;
  const warnings = parsed && parsed.ok ? parsed.warnings : [];
  const contrastChecks = parsed && parsed.ok ? parsed.contrastChecks : [];

  const tokenStats = useMemo(() => {
    if (!activePack) return null;
    const colors = new Set<string>([
      ...Object.keys(activePack.light ?? {}),
      ...Object.keys(activePack.dark ?? {}),
    ]).size;
    const layout = Object.keys(activePack.layout ?? {}).length;
    return { colors, layout };
  }, [activePack]);

  const previewTokens = useMemo(() => {
    if (!activePack) return null;
    const map = activePack[previewMode] ?? {};
    return {
      bg: map["--background"] || (previewMode === "light" ? "#f6f8fa" : "#0d1117"),
      surface: map["--surface"] || map["--card"] || (previewMode === "light" ? "#ffffff" : "#161b22"),
      fg: map["--foreground"] || (previewMode === "light" ? "#1f2328" : "#e6edf3"),
      muted: map["--muted-foreground"] || map["--foreground-secondary"] || (previewMode === "light" ? "#57606a" : "#9aa5b1"),
      primary: map["--primary"] || (previewMode === "light" ? "#0969da" : "#58a6ff"),
      primaryFg: map["--primary-foreground"] || (previewMode === "light" ? "#ffffff" : "#0d1117"),
      link: map["--prose-link"] || map["--primary"] || (previewMode === "light" ? "#0969da" : "#58a6ff"),
      border: map["--border"] || (previewMode === "light" ? "#d0d7de" : "#30363d"),
      quoteBorder: map["--prose-quote-border"] || map["--primary"] || (previewMode === "light" ? "#0969da" : "#58a6ff"),
      codeBg: map["--code-bg"] || (previewMode === "light" ? "#eef1f4" : "#090c10"),
      radius: activePack.layout?.["--radius"] || "8px",
      lineHeight: activePack.layout?.["--prose-line-height"] || "1.7",
    };
  }, [activePack, previewMode]);

  const handleApplyDraft = (sourceJson = draft, customLabel?: string) => {
    const trimmed = sourceJson.trim();
    if (!trimmed) {
      onChange("");
      applyCustomThemeJson("");
      setError("");
      setStatus("已清空自定义主题包，保存后全站恢复内置预设。");
      return;
    }
    const validation = validateCustomThemeJson(trimmed);
    if (!validation.ok) {
      setError(validation.error);
      setStatus("");
      return;
    }
    const normalized = JSON.stringify(validation.theme, null, 2);
    setDraft(normalized);
    onChange(normalized);
    applyCustomThemeJson(normalized);
    setError("");
    setStatus(`已预览${customLabel ? `社区预设` : ""}「${validation.theme.name}」（v${validation.theme.schemaVersion}），点击顶部「保存更改」后全站生效。`);
  };

  const handleExportCurrent = () => {
    const pack = snapshotCurrentThemePack(`${siteTitle || "Monolith"} Custom`);
    const json = JSON.stringify(pack, null, 2);
    setDraft(json);
    setError("");

    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "monolith-theme.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("已导出当前完整语义 Token JSON（Schema v2），可直接编辑或分享给社区。");
  };

  const handleCopy = async (kind: "json" | "share") => {
    if (!activePack) {
      setError("请先加载或编写一个合法的主题包 JSON");
      return;
    }
    try {
      const text = kind === "json" ? JSON.stringify(activePack, null, 2) : encodeThemePackShareCode(activePack);
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      setStatus(kind === "json" ? "已复制格式化 JSON 到剪贴板。" : "已复制 mtheme2 分享短码，可直接发到社区供他人粘贴导入。");
      window.setTimeout(() => setCopiedKey(""), 1800);
    } catch {
      setError("复制失败，请手动选中文本框复制");
    }
  };

  const handleImportShareCode = () => {
    const decoded = decodeThemePackShareCode(shareInput);
    if (!decoded.ok) {
      setError(decoded.error);
      return;
    }
    setShareInput("");
    setShareOpen(false);
    handleApplyDraft(decoded.json, "share");
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setDraft(content);
      handleApplyDraft(content);
    } catch {
      setError("读取 JSON 文件失败");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleLoadPreset = (preset: CustomThemePack) => {
    const json = JSON.stringify(preset, null, 2);
    handleApplyDraft(json, preset.name);
  };

  const handleReset = () => {
    setDraft("");
    setError("");
    onChange("");
    applyCustomThemeJson("");
    setStatus("已恢复内置预设（保存更改后生效）。");
  };

  const needsBaseSwitch = Boolean(
    activePack?.extends && currentThemeDesign && activePack.extends !== currentThemeDesign && onSwitchBaseTheme,
  );

  return (
    <Card className="bg-card/20 p-[16px] sm:p-[20px] space-y-[16px] shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-[10px]">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">自定义主题包（Theme SDK v2）</h3>
          <p className="mt-[2px] text-[12px] text-muted-foreground">
            支持 60+ 语义 Token、字体/底纹/卡片风格预设、双态 AA 审计与 mtheme2: 分享码；兼容 v1，严拒原始 CSS 与注入载荷。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[8px]">
          <Button type="button" variant="outline" size="sm" onClick={handleExportCurrent} className="min-h-[36px] gap-[6px]">
            <Icon name="download" className="h-[13px] w-[13px]" />
            导出当前 JSON
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void handleImportFile(event)}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} className="min-h-[36px] gap-[6px]">
            <Icon name="upload" className="h-[13px] w-[13px]" />
            导入文件
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShareOpen((prev) => !prev)}
            className="min-h-[36px] gap-[6px]"
          >
            <Icon name="link2" className="h-[13px] w-[13px]" />
            导入分享码
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleReset} className="min-h-[36px] gap-[6px]">
            <Icon name="rotate-ccw" className="h-[13px] w-[13px]" />
            恢复预设
          </Button>
        </div>
      </div>

      {/* 社区精选示范主题包 */}
      <div className="space-y-[8px]">
        <p className="text-[11px] font-medium text-muted-foreground">社区示范预设（一键加载预览，可继续改写并导出）</p>
        <div className="grid grid-cols-1 gap-[8px] sm:grid-cols-2 lg:grid-cols-3">
          {COMMUNITY_THEME_PRESETS.map((preset) => {
            const swatchBg = preset.dark?.["--background"] || "#181825";
            const swatchCard = preset.dark?.["--surface"] || "#24283b";
            const swatchPrimary = preset.dark?.["--primary"] || "#7aa2f7";
            const isSelected = activePack?.name === preset.name;
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleLoadPreset(preset)}
                className={`flex min-h-[56px] items-center justify-between gap-[10px] rounded-md border px-[12px] py-[8px] text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  isSelected ? "border-ring bg-primary-container" : "border-border/60 bg-background/45 hover:border-border hover:bg-background/70"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-foreground">{preset.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    基于 {preset.extends || "classic"} · {preset.cardStyle || "default"}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-[4px]" aria-hidden="true">
                  <span className="h-[14px] w-[14px] rounded-sm border border-border/60" style={{ backgroundColor: swatchBg }} />
                  <span className="h-[14px] w-[14px] rounded-sm border border-border/60" style={{ backgroundColor: swatchCard }} />
                  <span className="h-[14px] w-[14px] rounded-sm border border-border/60" style={{ backgroundColor: swatchPrimary }} />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {shareOpen && (
        <div className="flex flex-wrap items-center gap-[8px] rounded-md border border-border/60 bg-background/60 p-[10px]">
          <Input
            value={shareInput}
            onChange={(event) => setShareInput(event.target.value)}
            placeholder="粘贴 mtheme2:... 分享短码"
            aria-label="主题分享短码"
            className="min-w-[200px] flex-1 font-mono text-[12px]"
          />
          <Button type="button" variant="primary" size="sm" onClick={handleImportShareCode} className="min-h-[36px]">
            解码并预览
          </Button>
        </div>
      )}

      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={'{\n  "schemaVersion": 2,\n  "name": "My Community Theme",\n  "author": "Your Name",\n  "extends": "classic",\n  "backgroundPreset": "grid",\n  "cardStyle": "outline",\n  "dark": { "--primary": "#7aa2f7" },\n  "layout": { "--radius": "10px" }\n}'}
        aria-label="自定义主题包 JSON"
        className="min-h-[180px] font-mono text-[12px] leading-[1.6]"
      />

      <div className="flex flex-wrap items-center gap-[8px]">
        <Button type="button" variant="primary" size="sm" onClick={() => handleApplyDraft()} className="min-h-[36px] gap-[6px]">
          <Icon name="sparkles" className="h-[13px] w-[13px]" />
          校验并预览
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy("json")} disabled={!activePack} className="min-h-[36px] gap-[6px]">
          <Icon name={copiedKey === "json" ? "check" : "copy"} className="h-[13px] w-[13px]" />
          复制 JSON
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy("share")} disabled={!activePack} className="min-h-[36px] gap-[6px]">
          <Icon name={copiedKey === "share" ? "check" : "link2"} className="h-[13px] w-[13px]" />
          复制分享码
        </Button>
        {tokenStats && (
          <span className="font-mono text-[11px] text-muted-foreground">
            {tokenStats.colors} 项颜色 · {tokenStats.layout} 项布局
          </span>
        )}
      </div>

      {status && <p className="text-[12px] text-muted-foreground" role="status">{status}</p>}

      {activePack && (
        <div className="space-y-[12px] rounded-md border border-border/60 bg-background/50 p-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-[8px]">
                <span className="text-[13px] font-semibold text-foreground">{activePack.name}</span>
                <span className="rounded bg-muted px-[6px] py-[2px] font-mono text-[11px] text-muted-foreground">
                  v{activePack.schemaVersion}
                </span>
                {activePack.license && (
                  <span className="rounded bg-muted px-[6px] py-[2px] font-mono text-[11px] text-muted-foreground">
                    {activePack.license}
                  </span>
                )}
              </div>
              <p className="mt-[2px] text-[12px] text-muted-foreground">
                {activePack.description || `作者：${activePack.author || "未知"}`}
                {activePack.author && activePack.description ? ` · ${activePack.author}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-[6px]">
              {needsBaseSwitch && activePack.extends && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onSwitchBaseTheme?.(activePack.extends as Theme)}
                  className="min-h-[32px] text-[11px]"
                >
                  切换底盘为 {activePack.extends}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewMode("dark")}
                aria-label="暗色预览"
                aria-pressed={previewMode === "dark"}
                className="min-h-[32px] px-[8px]"
              >
                <Icon name="moon" className="h-[13px] w-[13px]" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewMode("light")}
                aria-label="亮色预览"
                aria-pressed={previewMode === "light"}
                className="min-h-[32px] px-[8px]"
              >
                <Icon name="sun" className="h-[13px] w-[13px]" />
              </Button>
            </div>
          </div>

          {previewTokens && (
            <div
              aria-label="主题包迷你预览"
              className="rounded-md border p-[14px]"
              style={{
                backgroundColor: previewTokens.bg,
                borderColor: previewTokens.border,
                borderRadius: previewTokens.radius,
              }}
            >
              <div
                className="space-y-[10px] border p-[14px]"
                style={{
                  backgroundColor: previewTokens.surface,
                  borderColor: previewTokens.border,
                  borderRadius: previewTokens.radius,
                  lineHeight: previewTokens.lineHeight,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                  <span className="text-[14px] font-semibold" style={{ color: previewTokens.fg }}>
                    预览文章标题 · {activePack.name}
                  </span>
                  <span
                    className="inline-flex min-h-[26px] items-center px-[10px] text-[11px] font-medium"
                    style={{
                      backgroundColor: previewTokens.primary,
                      color: previewTokens.primaryFg,
                      borderRadius: previewTokens.radius,
                    }}
                  >
                    主色按钮
                  </span>
                </div>
                <p className="text-[12px]" style={{ color: previewTokens.muted }}>
                  这是一段次要文字，包含{" "}
                  <span className="underline underline-offset-[3px]" style={{ color: previewTokens.link }}>
                    正文链接示例
                  </span>{" "}
                  与{" "}
                  <code
                    className="px-[4px] py-[1px] font-mono text-[11px]"
                    style={{ backgroundColor: previewTokens.codeBg, color: previewTokens.fg, borderRadius: previewTokens.radius }}
                  >
                    inline()
                  </code>
                </p>
                <div
                  className="border-l-[3px] pl-[10px] text-[12px]"
                  style={{ borderLeftColor: previewTokens.quoteBorder, color: previewTokens.fg }}
                >
                  引用块与阅读节奏示例（{previewMode === "dark" ? "暗色" : "亮色"}）
                </div>
              </div>
            </div>
          )}

          {contrastChecks.length > 0 && (
            <div className="flex flex-wrap gap-[6px]" aria-label="对比度审计">
              {contrastChecks.map((check) => (
                <span
                  key={`${check.mode}-${check.label}`}
                  className={`inline-flex items-center gap-[4px] rounded border px-[8px] py-[3px] font-mono text-[11px] ${
                    check.pass
                      ? "border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:border-emerald-500/35 dark:text-emerald-300"
                      : "border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-500/35 dark:text-amber-200"
                  }`}
                >
                  <span>{check.mode === "dark" ? "暗" : "亮"}</span>
                  <span>{check.label}</span>
                  <span>{check.ratio}:1</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="rounded-md border border-red-600/35 bg-red-500/10 px-[12px] py-[8px] text-[12px] text-red-700 dark:border-red-500/35 dark:text-red-300" role="alert">
          {error}
        </p>
      )}

      {warnings.length > 0 && (
        <ul className="space-y-[4px] rounded-md border border-amber-600/35 bg-amber-500/10 px-[12px] py-[8px] text-[12px] text-amber-800 dark:border-amber-500/35 dark:text-amber-200">
          {warnings.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
