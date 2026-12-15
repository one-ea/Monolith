import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { login, checkAuth, fetchPublicSettings } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TurnstileWidget } from "@/components/turnstile-widget";
import {
  canSubmitAdminLogin,
  classifyAdminLoginError,
  resolveTurnstileSitekey,
} from "@/lib/admin-auth-ui";

export function AdminLogin() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const [turnstileSitekey, setTurnstileSitekey] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    document.title = "管理登录 | Monolith";
    checkAuth().then((ok) => {
      if (mountedRef.current && ok) setLocation("/admin");
    });
    fetchPublicSettings()
      .then((settings) => {
        if (mountedRef.current) {
          setTurnstileSitekey(resolveTurnstileSitekey(settings));
        }
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
    };
  }, [setLocation]);

  const turnstileRequired = Boolean(turnstileSitekey);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !password) return;
    const trimmedToken = turnstileToken.trim();
    if (turnstileRequired && !trimmedToken) {
      setError("请先完成人机验证");
      return;
    }
    setError("");
    setLoading(true);
    try {
      await login(password, trimmedToken || undefined);
      if (!mountedRef.current) return;
      setLocation("/admin");
    } catch (err) {
      if (!mountedRef.current) return;
      const classified = classifyAdminLoginError(err, {
        turnstileRequired,
        sentTurnstileToken: Boolean(trimmedToken),
      });
      setError(classified.message);
      if (classified.shouldResetTurnstile) {
        setTurnstileToken("");
        setTurnstileResetKey((prev) => prev + 1);
      }
      if (classified.shouldReloadSettings && !turnstileSitekey) {
        fetchPublicSettings()
          .then((settings) => {
            if (!mountedRef.current) return;
            const resolved = resolveTurnstileSitekey(settings);
            if (resolved) setTurnstileSitekey(resolved);
          })
          .catch(() => {});
      }
      if (classified.shouldClearPassword) {
        setPassword("");
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center px-[16px] py-[64px] sm:py-[80px]">
      <Card className="w-full max-w-[320px] bg-card/85 p-[24px] sm:max-w-[360px] sm:p-[32px]">
        <div className="mb-[24px] text-center">
          <img src="/monolith-logo.svg" alt="" aria-hidden="true" className="mx-auto mb-[16px] h-[48px] w-[48px] object-contain" />
          <h1 className="text-[20px] font-semibold tracking-[-0.01em]">管理后台</h1>
          <p className="mt-[8px] text-[13px] text-muted-foreground">输入密码以进入管理界面</p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-[16px]" aria-label="管理员登录">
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
          <Input
            id="admin-login-password"
            name="password"
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
            placeholder="管理密码"
            autoComplete="current-password"
            aria-label="管理员密码"
            autoFocus
            className="h-[44px] pr-[48px] text-[14px]"
          />
          {turnstileRequired && (
            <TurnstileWidget
              sitekey={turnstileSitekey}
              resetKey={turnstileResetKey}
              onTokenChange={setTurnstileToken}
            />
          )}
          {error && <p role="alert" className="text-[13px] text-red-700 dark:text-red-400">{error}</p>}
          <Button
            type="submit"
            variant="primary"
            loading={loading}
            disabled={!canSubmitAdminLogin({ password, loading, turnstileRequired, turnstileToken })}
            className="h-[44px] w-full text-[14px]"
          >
            {loading ? "登录中..." : "登录"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
