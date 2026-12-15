import { useEffect, useRef, useState } from "react";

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

function loadTurnstileScript(onBoot: () => void, onError: () => void): () => void {
  const existing = document.querySelector<HTMLScriptElement>("script[data-turnstile-api]");
  if (existing && existing.dataset.turnstileFailed === "true") {
    existing.remove();
  }

  const target = document.querySelector<HTMLScriptElement>("script[data-turnstile-api]");
  const script = target ?? document.createElement("script");
  const handleLoad = () => {
    delete script.dataset.turnstileFailed;
    onBoot();
  };
  const handleError = () => {
    script.dataset.turnstileFailed = "true";
    onError();
  };

  script.addEventListener("load", handleLoad, { once: true });
  script.addEventListener("error", handleError, { once: true });

  if (!target) {
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.dataset.turnstileApi = "true";
    document.head.appendChild(script);
  }

  return () => {
    script.removeEventListener("load", handleLoad);
    script.removeEventListener("error", handleError);
  };
}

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
    let cleanupScript: (() => void) | null = null;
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
      cleanupScript = loadTurnstileScript(boot, () => {
        if (!cancelled) setWidgetError(true);
      });
    }

    return () => {
      cancelled = true;
      cleanupScript?.();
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
