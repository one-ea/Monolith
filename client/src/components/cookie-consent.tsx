import { useEffect, useState } from "react";

const CONSENT_KEY = "_gdpr_consent";
const CONSENT_EXPIRY_DAYS = 365;

function getConsent(): "accepted" | "rejected" | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (Date.now() > data.expires) {
      localStorage.removeItem(CONSENT_KEY);
      return null;
    }
    return data.value as "accepted" | "rejected";
  } catch {
    return null;
  }
}

function setConsent(value: "accepted" | "rejected") {
  localStorage.setItem(CONSENT_KEY, JSON.stringify({
    value,
    expires: Date.now() + CONSENT_EXPIRY_DAYS * 86400000,
  }));
}

export type CookieConsentStatus = "accepted" | "rejected" | null;

export const COOKIE_CONSENT_RESET_EVENT = "cookie-consent-reset";
export const COOKIE_CONSENT_CHANGED_EVENT = "cookie-consent-changed";

export function getCookieConsentStatus(): CookieConsentStatus {
  return getConsent();
}

export function getCookieConsent(): boolean {
  return getConsent() === "accepted";
}

export function resetCookieConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(COOKIE_CONSENT_RESET_EVENT));
    window.dispatchEvent(new Event(COOKIE_CONSENT_CHANGED_EVENT));
  }
}

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(getConsent() === null);
    const handleReset = () => setVisible(true);
    window.addEventListener(COOKIE_CONSENT_RESET_EVENT, handleReset);
    return () => window.removeEventListener(COOKIE_CONSENT_RESET_EVENT, handleReset);
  }, []);

  useEffect(() => {
    if (visible) {
      document.documentElement.dataset.cookieBanner = "open";
    } else {
      delete document.documentElement.dataset.cookieBanner;
    }
    return () => {
      delete document.documentElement.dataset.cookieBanner;
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pt-[12px] pb-[max(12px,env(safe-area-inset-bottom))] animate-fade-in print:hidden">
      <div className="mx-auto flex max-w-[720px] flex-col items-start gap-[12px] rounded-md border border-border/30 bg-card/95 px-[20px] py-[16px] shadow-lg shadow-black/20 backdrop-blur-md sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 text-[13px] leading-[1.6] text-muted-foreground">
          <span className="hidden sm:inline">
            本站使用本地存储与 Cookie 进行访问统计与第三方脚本加载。继续访问即表示您同意我们的{" "}
          </span>
          <span className="sm:hidden">
            <span className="block">本站使用本地存储与 Cookie 进行访问统计。</span>
            <span className="block">继续访问即表示您同意 </span>
          </span>
          <a href="/privacy" className="text-foreground/85 underline underline-offset-2 hover:text-foreground transition-colors">隐私政策</a>。
        </div>
        <div className="flex shrink-0 gap-[8px]">
          <button
            type="button"
            onClick={() => {
              setConsent("rejected");
              window.dispatchEvent(new Event(COOKIE_CONSENT_CHANGED_EVENT));
              setVisible(false);
            }}
            className="min-h-[44px] rounded-md border border-border/30 px-[14px] py-[6px] text-[12px] text-muted-foreground transition-all hover:border-border/50 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            拒绝
          </button>
          <button
            type="button"
            onClick={() => {
              setConsent("accepted");
              window.dispatchEvent(new Event("cookie-consent-accepted"));
              window.dispatchEvent(new Event(COOKIE_CONSENT_CHANGED_EVENT));
              setVisible(false);
            }}
            className="min-h-[44px] rounded-md bg-foreground px-[14px] py-[6px] text-[12px] font-medium text-background transition-all hover:bg-foreground/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            接受
          </button>
        </div>
      </div>
    </div>
  );
}
