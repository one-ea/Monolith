import { useEffect, useRef, useState } from "react";
import { createTurnstileScriptLoader } from "@/lib/admin-auth-ui";

type TurnstileRenderOptions = {
  sitekey: string;
  theme?: "light" | "dark" | "auto";
  callback?: (token: string) => void;
  "error-callback"?: () => void;
  "expired-callback"?: () => void;
};

type TurnstileApi = {
  render: (el: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const ensureTurnstileScript = createTurnstileScriptLoader({
  findScript: () => document.querySelector<HTMLScriptElement>("script[data-turnstile-api]"),
  createScript: () => document.createElement("script"),
  appendScript: (script) => {
    document.head.appendChild(script as HTMLScriptElement);
  },
  hasApi: () => Boolean(window.turnstile),
});

/**
 * Cloudflare Turnstile 显式渲染组件：
 * - 自动跟随 html[data-mode] 切换明暗主题
 * - 支持外部 resetKey 递增触发单次挑战重置
 */
export function TurnstileWidget({
  sitekey,
  resetKey,
  onTokenChange,
  className = "",
}: {
  sitekey: string;
  resetKey: number;
  onTokenChange: (token: string) => void;
  className?: string;
}) {
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [widgetError, setWidgetError] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!sitekey) return;
    let observer: MutationObserver | null = null;
    let cancelled = false;

    const siteTheme = (): "light" | "dark" =>
      document.documentElement.getAttribute("data-mode") === "light" ? "light" : "dark";

    const renderWidget = () => {
      if (cancelled || !widgetRef.current || !window.turnstile) return;
      if (widgetIdRef.current !== null) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      setWidgetError(false);
      onTokenChangeRef.current("");
      widgetIdRef.current = window.turnstile.render(widgetRef.current, {
        sitekey,
        theme: siteTheme(),
        callback: (token) => onTokenChangeRef.current(token),
        "error-callback": () => onTokenChangeRef.current(""),
        "expired-callback": () => onTokenChangeRef.current(""),
      });
    };

    const boot = () => {
      if (cancelled) return;
      renderWidget();
      observer = new MutationObserver(renderWidget);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    };

    if (window.turnstile) {
      boot();
    } else {
      ensureTurnstileScript()
        .then(() => {
          boot();
        })
        .catch(() => {
          if (!cancelled) setWidgetError(true);
        });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (widgetIdRef.current !== null) {
        window.turnstile?.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [sitekey]);

  useEffect(() => {
    if (resetKey === 0) return;
    onTokenChangeRef.current("");
    if (widgetIdRef.current !== null) {
      window.turnstile?.reset(widgetIdRef.current);
    }
  }, [resetKey]);

  if (!sitekey) return null;

  return (
    <div className={className}>
      <div className="mx-[-8px] flex min-h-[65px] items-center justify-center" aria-label="人机验证">
        <div ref={widgetRef} />
      </div>
      {widgetError && (
        <p className="mt-[8px] text-[12px] text-muted-foreground">
          人机验证组件加载失败，请检查网络后刷新重试。
        </p>
      )}
    </div>
  );
}
