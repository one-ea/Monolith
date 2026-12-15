import type { ReactNode } from "react";

export const INLINE_ERROR_TEXT_CLASS = "text-red-700 dark:text-red-300";
export const REQUIRED_MARK_CLASS = "text-red-700 dark:text-red-400";

export const STATUS_BANNER_TONE_CLASS = {
  success: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/20 dark:text-emerald-300",
  error: "border-red-600/30 bg-red-500/10 text-red-700 dark:border-red-500/25 dark:text-red-300",
  neutral: "border-foreground/12 bg-foreground/[0.06] text-foreground/82",
} as const;

export type StatusBannerTone = keyof typeof STATUS_BANNER_TONE_CLASS;

export function StatusBanner({
  tone,
  children,
  className = "rounded-md border px-[12px] py-[10px] text-[12px]",
  role = "status",
  ariaLive = "polite",
}: {
  tone: StatusBannerTone;
  children: ReactNode;
  className?: string;
  role?: "status" | "alert";
  ariaLive?: "polite" | "assertive" | "off";
}) {
  return (
    <div
      role={role}
      aria-live={ariaLive}
      className={`${className} ${STATUS_BANNER_TONE_CLASS[tone]}`}
    >
      {children}
    </div>
  );
}

export function LoadErrorNotice({
  message,
  onRetry,
  retryLabel = "重试",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="rounded-md border border-dashed border-red-600/30 bg-red-500/8 px-[18px] py-[40px] text-center dark:border-red-500/25"
    >
      <p className={`text-[13px] ${INLINE_ERROR_TEXT_CLASS}`}>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-[12px] inline-flex min-h-[44px] items-center justify-center rounded-md border border-border/30 px-[14px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
