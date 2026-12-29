"use client";

import { Link, useLocation } from "wouter";
import { useState, useEffect, useCallback, useMemo } from "react";
import { Icon } from "@/components/ui/icon";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { AdminGate } from "@/components/admin-gate";
import { SearchTrigger } from "@/components/search";
import { ThemeModeToggle } from "@/components/theme-mode-toggle";
import { checkAuth, fetchNavPages, type NavPage } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";
import { HOME_LAYOUT_EDIT_EVENT, HOME_LAYOUT_STATE_EVENT } from "@/lib/home-layout";

function BrandMark({ className = "h-[28px] w-[28px]", src = "/monolith-logo.svg" }: { className?: string; src?: string }) {
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={`${className} object-contain`}
      onError={(event) => {
        if (event.currentTarget.src.endsWith("/monolith-logo.svg")) return;
        event.currentTarget.src = "/monolith-logo.svg";
      }}
    />
  );
}

function mobileNavIcon(href: string) {
  if (href === "/") return "home" as const;
  if (href === "/archive") return "history" as const;
  if (href === "/friends") return "users" as const;
  if (href === "/guestbook") return "message" as const;
  if (href === "/about") return "user" as const;
  return "file-text" as const;
}

const fixedStart = [{ href: "/", label: "首页" }];
const fixedEnd = [
  { href: "/archive", label: "归档" },
  { href: "/friends", label: "友链" },
  { href: "/guestbook", label: "留言" },
  { href: "/about", label: "关于" },
];

export function Navbar() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [navPages, setNavPages] = useState<NavPage[]>([]);
  const [diyEditing, setDiyEditing] = useState(false);
  const [isAdminAuthed, setIsAdminAuthed] = useState(false);
  const { settings } = useSiteSettings();
  const isHome = location === "/";

  useEffect(() => {
    fetchNavPages().then(setNavPages);
  }, []);

  useEffect(() => {
    if (!isHome) {
      setDiyEditing(false);
      return;
    }
    let cancelled = false;
    checkAuth()
      .then((authed) => {
        if (!cancelled) setIsAdminAuthed(authed);
      })
      .catch(() => {});
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<{ editing?: boolean }>).detail;
      if (detail && typeof detail.editing === "boolean") {
        setDiyEditing(detail.editing);
      }
    };
    window.addEventListener(HOME_LAYOUT_STATE_EVENT, onState);
    return () => {
      cancelled = true;
      window.removeEventListener(HOME_LAYOUT_STATE_EVENT, onState);
    };
  }, [isHome]);

  const showLayoutButton = isHome && (isAdminAuthed || settings.home_layout_visitor_diy !== "false");

  const navLinks = useMemo(
    () => [
      ...fixedStart,
      ...navPages.map((p) => ({ href: `/page/${p.slug}`, label: p.title })),
      ...fixedEnd,
    ],
    [navPages],
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === "A") {
        e.preventDefault();
        setGateOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const handleLogoDoubleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setGateOpen(true);
  }, []);

  const isAdmin = location.startsWith("/admin");

  return (
    <>
      <header className="app-header sticky top-0 z-50 w-full border-b border-border/30 bg-background/82 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-[56px] max-w-[1440px] items-center justify-between pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] lg:pl-[max(40px,env(safe-area-inset-left))] lg:pr-[max(40px,env(safe-area-inset-right))]">
          <Link
            href="/"
            aria-label={`${settings.site_title || "Monolith"} 首页`}
            className="group flex min-w-0 items-center gap-[10px] select-none animate-slide-in-left"
            onDoubleClick={handleLogoDoubleClick}
          >
            <div className="relative flex h-[32px] w-[32px] shrink-0 items-center justify-center transition-transform duration-300 group-hover:-translate-y-[2px]">
              <BrandMark src={settings.site_icon?.trim() || "/monolith-logo.svg"} />
            </div>
            <span className="max-w-[180px] truncate text-[18px] font-semibold tracking-[-0.03em] text-foreground sm:max-w-[240px]">
              {settings.site_title}
            </span>
          </Link>

          <nav className="hidden items-center gap-[8px] md:flex">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`relative px-[12px] py-[6px] text-[14px] transition-colors duration-200 ${
                  location === link.href
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {link.label}
                {location === link.href && (
                  <span className="absolute bottom-0 left-[12px] right-[12px] h-[1.5px] bg-foreground rounded-full" />
                )}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-[2px] sm:gap-[4px]">
            <ThemeModeToggle />
            <SearchTrigger />
            {showLayoutButton && (
              <button
                type="button"
                aria-pressed={diyEditing}
                aria-label={diyEditing ? "退出首页布局编辑" : "自定义首页布局"}
                title="自定义首页布局"
                onClick={() => window.dispatchEvent(new CustomEvent(HOME_LAYOUT_EDIT_EVENT))}
                className={`inline-flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[32px] sm:w-auto sm:gap-[5px] sm:px-[8px] ${
                  diyEditing
                    ? "bg-accent/70 font-medium text-foreground"
                    : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
                }`}
              >
                <Icon name="grid" className="h-[16px] w-[16px] sm:h-[14px] sm:w-[14px]" />
                <span className="hidden text-[12px] sm:inline">布局</span>
              </button>
            )}

            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger
                className="inline-flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-200 hover:bg-accent/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
                aria-label="打开导航菜单"
              >
                <Icon name="menu" className="h-[18px] w-[18px]" />
              </SheetTrigger>
              <SheetContent
                side="right"
                closeLabel="关闭导航菜单"
                className="w-[min(300px,86vw)] gap-0 border-l border-border/50 bg-popover/98 p-0 backdrop-blur-xl"
              >
                <div className="flex items-center gap-[10px] border-b border-border/45 pl-[20px] pr-[58px] pt-[max(16px,env(safe-area-inset-top))] pb-[14px]">
                  <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center">
                    <BrandMark className="h-[26px] w-[26px]" src={settings.site_icon?.trim() || "/monolith-logo.svg"} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">
                      {settings.site_title || "Monolith"}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {settings.site_tagline || "代码、设计与边缘计算"}
                    </p>
                  </div>
                </div>

                <nav aria-label="移动端主导航" className="flex flex-col gap-[2px] px-[12px] py-[14px]">
                  {navLinks.map((link) => {
                    const active = location === link.href;
                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setOpen(false)}
                        className={`flex min-h-[48px] items-center gap-[12px] rounded-md px-[14px] text-[15px] transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                          active
                            ? "bg-accent/70 font-medium text-foreground"
                            : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
                        }`}
                      >
                        <Icon name={mobileNavIcon(link.href)} className="h-[16px] w-[16px] shrink-0 opacity-80" />
                        <span className="truncate">{link.label}</span>
                        {active && (
                          <span className="ml-auto h-[6px] w-[6px] shrink-0 rounded-full bg-ring" aria-hidden="true" />
                        )}
                      </Link>
                    );
                  })}
                </nav>

                <div className="border-t border-border/35 px-[16px] py-[14px]">
                  <p className="mb-[8px] px-[4px] font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                    快捷入口
                  </p>
                  <div className="grid grid-cols-2 gap-[8px]">
                    <Link
                      href="/notes"
                      onClick={() => setOpen(false)}
                      className="flex min-h-[44px] items-center justify-center gap-[6px] rounded-md border border-border/50 bg-background/45 px-[10px] text-[13px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                    >
                      <Icon name="note" className="h-[14px] w-[14px]" />
                      <span>碎碎念</span>
                    </Link>
                    {settings.rss_enabled !== "false" ? (
                      <a
                        href="/rss.xml"
                        onClick={() => setOpen(false)}
                        className="flex min-h-[44px] items-center justify-center gap-[6px] rounded-md border border-border/50 bg-background/45 px-[10px] text-[13px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                      >
                        <Icon name="rss" className="h-[14px] w-[14px]" />
                        <span>RSS 订阅</span>
                      </a>
                    ) : (
                      <Link
                        href="/colophon"
                        onClick={() => setOpen(false)}
                        className="flex min-h-[44px] items-center justify-center gap-[6px] rounded-md border border-border/50 bg-background/45 px-[10px] text-[13px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                      >
                        <Icon name="activity" className="h-[14px] w-[14px]" />
                        <span>站点探针</span>
                      </Link>
                    )}
                  </div>
                  {showLayoutButton && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        window.dispatchEvent(new CustomEvent(HOME_LAYOUT_EDIT_EVENT));
                      }}
                      className="mt-[8px] flex min-h-[44px] w-full items-center justify-center gap-[6px] rounded-md border border-border/50 bg-background/45 px-[12px] text-[13px] text-foreground/90 transition-colors hover:border-border hover:bg-accent/40"
                    >
                      <Icon name="grid" className="h-[14px] w-[14px]" />
                      <span>{diyEditing ? "退出布局编辑" : "自定义首页布局"}</span>
                    </button>
                  )}
                </div>

                <div className="mt-auto border-t border-border/45 px-[20px] pt-[12px] pb-[max(18px,env(safe-area-inset-bottom))]">
                  <div className="flex items-center justify-between gap-[12px]">
                    <span className="text-[13px] text-muted-foreground">外观明暗</span>
                    <ThemeModeToggle />
                  </div>
                  <div className="mt-[10px] flex items-center gap-[12px] text-[12px] text-muted-foreground">
                    <Link href="/privacy" onClick={() => setOpen(false)} className="transition-colors hover:text-foreground">
                      隐私政策
                    </Link>
                    <span aria-hidden="true">·</span>
                    <Link href="/colophon" onClick={() => setOpen(false)} className="transition-colors hover:text-foreground">
                      运行架构
                    </Link>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      {!isAdmin && (
        <AdminGate open={gateOpen} onClose={() => setGateOpen(false)} />
      )}
    </>
  );
}
