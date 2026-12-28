import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { SeoHead } from "@/components/seo-head";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { StatusBanner } from "@/components/status-notice";
import { NewsletterBox } from "@/components/newsletter-box";
import { confirmNewsletter, unsubscribeNewsletter } from "@/lib/api";

type ActionState =
  | { kind: "idle" }
  | { kind: "loading"; action: "confirm" | "unsubscribe" }
  | { kind: "success"; action: "confirm" | "unsubscribe"; message: string }
  | { kind: "error"; action: "confirm" | "unsubscribe"; message: string };

export function NewsletterPage() {
  const [state, setState] = useState<ActionState>({ kind: "idle" });
  const invokedRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const action = params.get("action");
    const token = (params.get("token") || "").trim();
    if (invokedRef.current) return;
    if ((action !== "confirm" && action !== "unsubscribe") || !token) return;

    invokedRef.current = true;
    setState({ kind: "loading", action });

    const run = action === "confirm" ? confirmNewsletter(token) : unsubscribeNewsletter(token);
    run
      .then(() => {
        setState({
          kind: "success",
          action,
          message:
            action === "confirm"
              ? "订阅已确认。之后仅在发布公开无锁的新文章时向你发送邮件通知。"
              : "已为你退订邮件通知。如需重新接收，可随时再次订阅。",
        });
      })
      .catch((err) => {
        setState({
          kind: "error",
          action,
          message:
            err instanceof Error
              ? err.message
              : action === "confirm"
                ? "确认链接无效或已失效。"
                : "退订链接无效。",
        });
      });
  }, []);

  return (
    <div className="mx-auto w-full max-w-[680px] space-y-6 px-0 py-10 lg:py-16">
      <SeoHead
        title="邮件订阅"
        description="订阅本站新文章更新，支持双确认（Double Opt-In）与一键退订。"
        url="/newsletter"
      />

      <header className="space-y-2">
        <div className="flex items-center gap-2 text-[12px] font-mono text-muted-foreground">
          <Icon name="mail" className="h-4 w-4 text-foreground" />
          <span>NEWSLETTER</span>
        </div>
        <h1 className="font-heading text-[28px] font-semibold tracking-[-0.02em] text-foreground">
          邮件订阅
        </h1>
        <p className="text-[14px] leading-[1.7] text-muted-foreground">
          不追热点，不发广告。每当有新的公开长文落碑时，向确认过的读者寄出一封简洁的摘要邮件。
        </p>
      </header>

      {state.kind !== "idle" && (
        <Card className="space-y-4 p-5">
          {state.kind === "loading" && (
            <div className="flex items-center gap-2.5 text-[14px] text-foreground">
              <Icon name="loading" className="h-4 w-4 animate-spin text-muted-foreground" />
              <span>{state.action === "confirm" ? "正在确认你的订阅…" : "正在处理退订请求…"}</span>
            </div>
          )}

          {state.kind === "success" && (
            <StatusBanner tone="success">
              <span className="inline-flex items-center gap-2">
                <Icon name="check-circle" className="h-4 w-4 shrink-0" />
                {state.message}
              </span>
            </StatusBanner>
          )}

          {state.kind === "error" && (
            <StatusBanner tone="error">
              <span className="inline-flex items-center gap-2">
                <Icon name="alert-triangle" className="h-4 w-4 shrink-0" />
                {state.message}
              </span>
            </StatusBanner>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-md border border-border bg-background px-4 text-[13px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              返回首页
            </Link>
            <Link
              href="/privacy"
              className="inline-flex min-h-[40px] items-center px-2 text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              查看隐私政策
            </Link>
          </div>
        </Card>
      )}

      {state.kind === "idle" && <NewsletterBox variant="card" alwaysShow />}
    </div>
  );
}
