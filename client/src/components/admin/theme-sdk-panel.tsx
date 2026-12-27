import { useRef, useState } from "react";
import { validateCustomThemeJson } from "@monolith/seo-core";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Icon } from "@/components/ui/icon";
import { applyCustomThemeJson, snapshotCurrentThemePack } from "@/lib/theme/custom-theme";

interface ThemeSdkPanelProps {
  value: string;
  siteTitle: string;
  onChange: (nextJson: string) => void;
}

export function ThemeSdkPanel({ value, siteTitle, onChange }: ThemeSdkPanelProps) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExportCurrent = () => {
    const pack = snapshotCurrentThemePack(`${siteTitle || "Monolith"} Custom`);
    const json = JSON.stringify(pack, null, 2);
    setDraft(json);
    setError("");
    setWarnings([]);

    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "monolith-theme.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("已导出当前语义 Token JSON，可编辑后重新导入。");
  };

  const handleApplyDraft = (sourceJson = draft) => {
    const trimmed = sourceJson.trim();
    if (!trimmed) {
      onChange("");
      applyCustomThemeJson("");
      setError("");
      setWarnings([]);
      setStatus("已清空自定义主题包，保存后全站恢复内置预设。");
      return;
    }
    const validation = validateCustomThemeJson(trimmed);
    if (!validation.ok) {
      setError(validation.error);
      setWarnings([]);
      setStatus("");
      return;
    }
    const normalized = JSON.stringify(validation.theme, null, 2);
    setDraft(normalized);
    onChange(normalized);
    applyCustomThemeJson(normalized);
    setError("");
    setWarnings(validation.warnings);
    setStatus(`已预览「${validation.theme.name}」，点击页面顶部「保存设置」后对全站生效。`);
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

  const handleReset = () => {
    setDraft("");
    setError("");
    setWarnings([]);
    onChange("");
    applyCustomThemeJson("");
    setStatus("已恢复内置预设（保存设置后生效）。");
  };

  return (
    <Card className="bg-card/20 p-[16px] sm:p-[20px] space-y-[14px] shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-[10px]">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">自定义主题包（Theme SDK）</h3>
          <p className="mt-[2px] text-[12px] text-muted-foreground">
            导出或导入受控的语义 Token JSON；仅允许颜色与圆角白名单，拒绝任何原始 CSS 或注入语法。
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            className="min-h-[36px] gap-[6px]"
          >
            <Icon name="upload" className="h-[13px] w-[13px]" />
            导入文件
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="min-h-[36px] gap-[6px]"
          >
            <Icon name="rotate-ccw" className="h-[13px] w-[13px]" />
            恢复预设
          </Button>
        </div>
      </div>

      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={'{\n  "schemaVersion": 1,\n  "name": "Slate Stone",\n  "dark": { "--primary": "#7aa2f7" },\n  "layout": { "--radius": "10px" }\n}'}
        aria-label="自定义主题包 JSON"
        className="min-h-[160px] font-mono text-[12px] leading-[1.6]"
      />

      <div className="flex flex-wrap items-center gap-[10px]">
        <Button type="button" variant="primary" size="sm" onClick={() => handleApplyDraft()} className="min-h-[36px] gap-[6px]">
          <Icon name="sparkles" className="h-[13px] w-[13px]" />
          校验并预览
        </Button>
        {status && <span className="text-[12px] text-muted-foreground" role="status">{status}</span>}
      </div>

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
