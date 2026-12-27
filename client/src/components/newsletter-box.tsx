import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui/icon";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { StatusBanner } from "@/components/status-notice";
import { subscribeNewsletter } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";

interface NewsletterBoxProps {
  variant?: "card" | "footer";
  alwaysShow?: boolean;
}

export function NewsletterBox({ variant = "card", alwaysShow = false }: NewsletterBoxProps) {
  const { settings } = useSiteSettings();
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const enabled = settings.newsletter_enabled === "true";
  if (!enabled && !alwaysShow) return null;

  const turnstileSitekey =
    settings.newsletter_turnstile_enabled === "true" && settings.turnstile_sitekey.trim()
      ? settings.turnstile_sitekey.trim()
      : "";
  const needsTurnstile = Boolean(turnstileSitekey);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!enabled) {
      setFeedback({ text: "站点暂未开启邮件订阅，请先在后台启用。", tone: "error" });
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFeedback({ text: "请输入邮箱地址。", tone: "error" });
      return;
    }
    if (needsTurnstile && !turnstileToken.trim()) {
      setFeedback({ text: "请先完成人机验证。", tone: "error" });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await subscribeNewsletter({
        email: trimmedEmail,
        website: website || undefined,
        turnstile_token: turnstileToken.trim() || undefined,
      });
      setEmail("");
      setFeedback({ text: res.message, tone: "success" });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : "订阅请求失败，请稍后重试。", tone: "error" });
    } finally {
      setSubmitting(false);
      if (needsTurnstile) {
        setTurnstileToken("");
        setTurnstileResetKey((prev) => prev + 1);
      }
    }
  };

  if (variant === "footer") {
    return (
      <div className="w-full max-w-[460px] rounded-md border border-border bg-card p-3">
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Icon name="mail" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="订阅新文章邮件（双确认）"
              aria-label="订阅邮箱"
              autoComplete="email"
              className="min-h-[40px] flex-1"
            />
          </div>
          <input
            type="text"
            name="website"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />
          <Button type="submit" disabled={submitting} size="sm" className="min-h-[40px] shrink-0 gap-1.5 px-4">
            <Icon name="send" className="h-3.5 w-3.5" />
            {submitting ? "提交中…" : "订阅"}
          </Button>
        </form>
        {needsTurnstile && (
          <div className="mt-2">
            <TurnstileWidget
              sitekey={turnstileSitekey}
              resetKey={turnstileResetKey}
              onTokenChange={setTurnstileToken}
            />
          </div>
        )}
        {feedback && (
          <div className="mt-2">
            <StatusBanner tone={feedback.tone}>{feedback.text}</StatusBanner>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label="邮件订阅"
      className="rounded-md border border-border bg-card p-5"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
          <Icon name="mail" className="h-4 w-4 text-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-[16px] font-semibold tracking-[-0.01em] text-foreground">
            邮件订阅
          </h2>
          <p className="mt-1 text-[13px] leading-[1.6] text-muted-foreground">
            采用双确认（Double Opt-In）机制，仅在发布公开无锁新文章时发送，每封邮件均附一键退订链接。
            详情参阅{" "}
            <Link href="/privacy" className="text-foreground underline underline-offset-4 hover:text-foreground">
              隐私政策
            </Link>
            。
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            aria-label="订阅邮箱"
            autoComplete="email"
            disabled={!enabled || submitting}
            className="min-h-[44px] flex-1 sm:min-h-[40px]"
          />
          <input
            type="text"
            name="website"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />
          <Button
            type="submit"
            disabled={!enabled || submitting}
            className="min-h-[44px] shrink-0 gap-1.5 px-5 sm:min-h-[40px]"
          >
            <Icon name="send" className="h-4 w-4" />
            {submitting ? "发送确认信…" : "订阅更新"}
          </Button>
        </div>

        {enabled && needsTurnstile && (
          <TurnstileWidget
            sitekey={turnstileSitekey}
            resetKey={turnstileResetKey}
            onTokenChange={setTurnstileToken}
          />
        )}

        {!enabled && (
          <StatusBanner tone="neutral">
            站点当前未开启邮件订阅功能，你仍可通过 RSS 订阅获取更新。
          </StatusBanner>
        )}

        {feedback && <StatusBanner tone={feedback.tone}>{feedback.text}</StatusBanner>}
      </form>
    </section>
  );
}
