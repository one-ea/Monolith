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
            className="group flex items-center gap-[10px] select-none animate-slide-in-left"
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

          <div className="flex items-center gap-[4px]">
            <ThemeModeToggle />
            <SearchTrigger />
            {showLayoutButton && (
              <button
                type="button"
                aria-pressed={diyEditing}
                aria-label={diyEditing ? "退出首页布局编辑" : "自定义首页布局"}
                title="DIY 首页布局"
                onClick={() => window.dispatchEvent(new CustomEvent(HOME_LAYOUT_EDIT_EVENT))}
                className={`inline-flex h-[44px] items-center gap-[5px] rounded-md border px-[9px] text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[34px] ${
                  diyEditing
                    ? "border-ring/65 bg-ring/12 font-medium text-foreground"
                    : "border-border/55 bg-transparent text-muted-foreground hover:border-border hover:bg-accent/45 hover:text-foreground"
                }`}
              >
                <Icon name="grid" className="h-[13px] w-[13px]" />
                <span className="hidden sm:inline">布局</span>
              </button>
            )}

            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger
                className="ml-[4px] inline-flex h-[44px] w-[44px] items-center justify-center rounded-md text-muted-foreground transition-colors duration-200 hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
                aria-label="打开导航菜单"
              >
                <Icon name="menu" className="h-[18px] w-[18px]" />
              </SheetTrigger>
              <SheetContent side="right" closeLabel="关闭导航菜单" className="w-[280px] bg-background/95 backdrop-blur-xl">
                <nav className="flex flex-col gap-[4px] pt-[56px]">
                  {navLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className={`rounded-md px-[16px] py-[12px] text-[15px] transition-colors duration-200 ${
                        location === link.href
                          ? "bg-accent text-foreground font-medium"
                          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                      }`}
                    >
                      {link.label}
                    </Link>
                  ))}
                </nav>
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
