import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { checkAuth, fetchPublicSettings, login } from "@/lib/api";
import { TurnstileWidget } from "@/components/turnstile-widget";
import {
  canSubmitAdminLogin,
  classifyAdminLoginError,
  resolveTurnstileSitekey,
} from "@/lib/admin-auth-ui";
import { ArrowRight, KeyRound, ShieldCheck, X } from "lucide-react";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([data-focus-guard])';

/**
 * 管理后台暗门组件
 * 触发方式：双击 Logo / Ctrl+Shift+A
 * 已登录 → 直接跳转 /admin
 * 未登录 → 弹出内联密码框（同步支持 Turnstile 人机验证）
 */
export function AdminGate({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [turnstileSitekey, setTurnstileSitekey] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [, setLocation] = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  // 每次打开/关闭递增会话代际，确保关闭或重开前的旧异步请求不污染当前周期状态
  const sessionIdRef = useRef(0);

  const turnstileRequired = Boolean(turnstileSitekey);

  // 打开时同步检查登录态与公共 Turnstile 配置
  useEffect(() => {
    sessionIdRef.current += 1;
    const openSessionId = sessionIdRef.current;

    if (!open) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    setChecking(true);
    setLoading(false);
    setPassword("");
    setError("");
    setTurnstileSitekey("");
    setTurnstileToken("");
    setTurnstileResetKey(0);
    closeButtonRef.current?.focus();

    Promise.all([checkAuth(), fetchPublicSettings().catch(() => null)]).then(([ok, settings]) => {
      if (cancelled || sessionIdRef.current !== openSessionId) return;
      if (ok) {
        onClose();
        setLocation("/admin");
        return;
      }
      setTurnstileSitekey(resolveTurnstileSitekey(settings));
      setChecking(false);
      focusTimer = setTimeout(() => {
        if (!cancelled && sessionIdRef.current === openSessionId) {
          inputRef.current?.focus();
        }
      }, 100);
    });

    return () => {
      cancelled = true;
      sessionIdRef.current += 1;
      if (focusTimer !== null) clearTimeout(focusTimer);
    };
  }, [open, onClose, setLocation]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!password) return;
      if (turnstileRequired && !turnstileToken) {
        setError("请先完成人机验证");
        return;
      }

      const submitSessionId = sessionIdRef.current;
      setLoading(true);
      setError("");
      try {
        await login(password, turnstileToken || undefined);
        if (sessionIdRef.current !== submitSessionId) return;
        onClose();
        setLocation("/admin");
      } catch (err) {
        if (sessionIdRef.current !== submitSessionId) return;
        const classified = classifyAdminLoginError(err, {
          turnstileRequired,
          sentTurnstileToken: Boolean(turnstileToken),
        });
        setError(classified.message);
        if (classified.shouldResetTurnstile) {
          setTurnstileToken("");
          setTurnstileResetKey((prev) => prev + 1);
        }
        if (classified.shouldReloadSettings && !turnstileSitekey) {
          fetchPublicSettings()
            .then((settings) => {
              if (sessionIdRef.current !== submitSessionId) return;
              const resolved = resolveTurnstileSitekey(settings);
              if (resolved) setTurnstileSitekey(resolved);
            })
            .catch(() => {});
        }
        if (classified.shouldClearPassword) {
          setPassword("");
          inputRef.current?.focus();
        }
      } finally {
        if (sessionIdRef.current === submitSessionId) {
          setLoading(false);
        }
      }
    },
    [password, turnstileRequired, turnstileToken, turnstileSitekey, onClose, setLocation]
  );

  // 使用首尾哨兵守卫实现焦点闭环，不劫持 Tab，使浏览器原生 Tab 顺序可进入 Turnstile closed shadow root iframe
  const focusBoundary = useCallback((edge: "first" | "last") => {
    const focusableElements = Array.from(
      modalRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) || []
    ).filter((element) => !element.hasAttribute("disabled") && element.offsetParent !== null);

    if (focusableElements.length === 0) return;
    const target = edge === "first" ? focusableElements[0] : focusableElements[focusableElements.length - 1];
    target.focus();
  }, []);

  // ESC 关闭弹窗
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* 背景遮罩 */}
      <div
        className="fixed inset-0 z-50 bg-background/55 backdrop-blur-[10px] animate-in fade-in duration-200"
        onClick={onClose}
      />

      {/* 密码框 */}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-gate-title"
        className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 animate-in fade-in slide-in-from-top-2 duration-200"
      >
        <span
          tabIndex={0}
          aria-hidden="true"
          data-focus-guard="start"
          className="sr-only"
          onFocus={() => focusBoundary("last")}
        />
        <div className="overflow-hidden rounded-md border border-border/35 bg-card/95 shadow-[0_28px_90px_oklch(0_0_0_/_38%)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-border/20 px-[18px] py-[14px]">
            <div className="flex items-center gap-[10px]">
              <div className="flex h-[32px] w-[32px] items-center justify-center rounded-md border border-foreground/16 bg-foreground/[0.06] text-foreground/72">
                <ShieldCheck className="h-[16px] w-[16px]" />
              </div>
              <div>
                <p id="admin-gate-title" className="text-[13px] font-semibold text-foreground">后台安全验证</p>
                <p className="text-[11px] text-muted-foreground">Monolith Admin Gate</p>
              </div>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="flex h-[36px] w-[36px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label="关闭管理验证"
            >
              <X className="h-[15px] w-[15px]" />
            </button>
          </div>

          <div className="p-[20px] sm:p-[22px]">
            {checking ? (
              <div className="flex min-h-[180px] flex-col items-center justify-center gap-[12px] text-center text-[13px] text-muted-foreground">
                <div className="h-[28px] w-[28px] rounded-full border-2 border-foreground/10 border-t-cyan-400 animate-spin" />
                正在检查登录状态
              </div>
            ) : (
              <form onSubmit={handleSubmit} aria-label="管理员登录">
                <div className="mb-[18px]">
                  <div className="mb-[12px] flex items-start gap-[12px]">
                    <div className="mt-[2px] flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-md border border-border/30 bg-background/45 text-foreground">
                      <KeyRound className="h-[18px] w-[18px]" />
                    </div>
                    <div>
                      <h2 className="text-[18px] font-semibold leading-tight tracking-[-0.01em] text-foreground">进入管理后台</h2>
                      <p className="mt-[6px] text-[13px] leading-[1.7] text-muted-foreground">
                        输入本地或生产环境配置的管理密码，验证通过后进入内容控制台。
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-[6px] text-[10px] text-muted-foreground">
                    <span className="rounded-md border border-border/20 bg-background/25 px-[8px] py-[6px] text-center">内容</span>
                    <span className="rounded-md border border-border/20 bg-background/25 px-[8px] py-[6px] text-center">媒体</span>
                    <span className="rounded-md border border-border/20 bg-background/25 px-[8px] py-[6px] text-center">SEO</span>
                  </div>
                </div>

                {/* 隐藏 username 字段：让 Bitwarden / 1Password / Chrome 等密码管理器识别为登录表单 */}
                <input
                  type="text"
                  name="username"
                  value="admin"
                  autoComplete="username"
                  readOnly
                  hidden
                  tabIndex={-1}
                  aria-hidden="true"
                />

                <input
                  ref={inputRef}
                  id="admin-gate-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                  placeholder="输入密码"
                  autoComplete="current-password"
                  aria-label="管理员密码"
                  className="h-[46px] w-full rounded-md border border-border/45 bg-background/55 px-[14px] pr-[48px] text-[15px] text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-foreground/35 focus:ring-1 focus:ring-foreground/12"
                />

                {turnstileRequired && (
                  <TurnstileWidget
                    sitekey={turnstileSitekey}
                    resetKey={turnstileResetKey}
                    onTokenChange={setTurnstileToken}
                    className="mt-[12px]"
                  />
                )}

                {error && (
                  <p
                    role="alert"
                    className="mt-[12px] rounded-md border border-red-600/25 bg-red-500/10 px-[12px] py-[8px] text-center text-[12px] text-red-700 dark:border-red-500/25 dark:text-red-400"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!canSubmitAdminLogin({ password, loading, turnstileRequired, turnstileToken })}
                  className="mt-[12px] flex h-[46px] w-full items-center justify-center gap-[8px] rounded-md bg-foreground text-[14px] font-medium text-background transition-all hover:-translate-y-[2px] hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:translate-y-0 disabled:opacity-40"
                >
                  {loading ? "验证中..." : "进入控制台"}
                  {!loading && <ArrowRight className="h-[15px] w-[15px]" />}
                </button>

                <p className="mt-[14px] text-center text-[11px] text-muted-foreground">
                  ESC 关闭 · Ctrl Shift A 呼出
                </p>
              </form>
            )}
          </div>
        </div>
        <span
          tabIndex={0}
          aria-hidden="true"
          data-focus-guard="end"
          className="sr-only"
          onFocus={() => focusBoundary("first")}
        />
      </div>
    </>
  );
}
