import { Route, Switch, useLocation } from "wouter";
import { useEffect, Suspense, lazy } from "react";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { SearchOverlay } from "@/components/search";
import { HomePage } from "@/pages/home";
import { CookieConsent, getCookieConsent } from "@/components/cookie-consent";
import { trackPageview, bindUnloadTracker } from "@/lib/analytics";
import { useSiteSettings } from "@/lib/site-settings";
import {
  parseCustomSnippets,
  legacyToSnippets,
  snippetAppliesTo,
  injectSnippetList,
  removeCustomInjection,
} from "@/lib/custom-injection";

// 代码分割 (Code Splitting)：首页随首包加载，后台壳层与其余路由按需懒加载
const ProtectedRoute = lazy(() => import("@/components/protected-route").then((m) => ({ default: m.ProtectedRoute })));
const AdminLayout = lazy(() => import("@/components/admin-layout").then((m) => ({ default: m.AdminLayout })));
const PostPage = lazy(() => import("@/pages/post").then((m) => ({ default: m.PostPage })));
const DocsPage = lazy(() => import("@/pages/docs").then((m) => ({ default: m.DocsPage })));
const ArchivePage = lazy(() => import("@/pages/archive").then((m) => ({ default: m.ArchivePage })));
const NotesPage = lazy(() => import("@/pages/notes").then((m) => ({ default: m.NotesPage })));
const AboutPage = lazy(() => import("@/pages/about").then((m) => ({ default: m.AboutPage })));
const FriendsPage = lazy(() => import("@/pages/friends").then((m) => ({ default: m.FriendsPage })));
const CirclePage = lazy(() => import("@/pages/circle").then((m) => ({ default: m.CirclePage })));
const GuestbookPage = lazy(() => import("@/pages/guestbook").then((m) => ({ default: m.GuestbookPage })));
const AdminLogin = lazy(() => import("@/pages/admin/login").then((m) => ({ default: m.AdminLogin })));
const AdminDashboard = lazy(() => import("@/pages/admin/dashboard").then((m) => ({ default: m.AdminDashboard })));
const AdminEditor = lazy(() => import("@/pages/admin/editor").then((m) => ({ default: m.AdminEditor })));
const AdminSettings = lazy(() => import("@/pages/admin/settings").then((m) => ({ default: m.AdminSettings })));
const AdminBackup = lazy(() => import("@/pages/admin/backup").then((m) => ({ default: m.AdminBackup })));
const AdminPages = lazy(() => import("@/pages/admin/pages").then((m) => ({ default: m.AdminPages })));
const AdminComments = lazy(() => import("@/pages/admin/comments").then((m) => ({ default: m.AdminComments })));
const AdminFriends = lazy(() => import("@/pages/admin/friends").then((m) => ({ default: m.AdminFriends })));
const AdminGuestbook = lazy(() => import("@/pages/admin/guestbook").then((m) => ({ default: m.AdminGuestbook })));
const AdminNotes = lazy(() => import("@/pages/admin/notes").then((m) => ({ default: m.AdminNotes })));
const AdminMedia = lazy(() => import("@/pages/admin/media").then((m) => ({ default: m.AdminMedia })));
const AdminAnalytics = lazy(() => import("@/pages/admin/analytics").then((m) => ({ default: m.AdminAnalytics })));
const AdminSeo = lazy(() => import("@/pages/admin/seo").then((m) => ({ default: m.AdminSeo })));
const AdminAudit = lazy(() => import("@/pages/admin/audit").then((m) => ({ default: m.AdminAudit })));
const AdminNewsletter = lazy(() => import("@/pages/admin/newsletter").then((m) => ({ default: m.AdminNewsletter })));
const AdminWebmentions = lazy(() => import("@/pages/admin/webmentions").then((m) => ({ default: m.AdminWebmentions })));
const NewsletterPage = lazy(() => import("@/pages/newsletter").then((m) => ({ default: m.NewsletterPage })));
const AdminAccess = lazy(() => import("@/pages/admin/access").then((m) => ({ default: m.AdminAccess })));
const PrivacyPage = lazy(() => import("@/pages/privacy").then((m) => ({ default: m.PrivacyPage })));
const ColophonPage = lazy(() => import("@/pages/colophon").then((m) => ({ default: m.ColophonPage })));
const DynamicPage = lazy(() => import("@/pages/dynamic-page").then((m) => ({ default: m.DynamicPage })));
const NotFoundPage = lazy(() => import("@/pages/not-found").then((m) => ({ default: m.NotFoundPage })));


function syncDocumentBrand(settings: { site_title?: string; site_description?: string; site_icon?: string }) {
  const siteTitle = settings.site_title?.trim();
  const description = settings.site_description?.trim();
  const icon = settings.site_icon?.trim();

  if (siteTitle && document.title.startsWith("Monolith")) {
    document.title = description ? `${siteTitle} — ${description}` : siteTitle;
  }

  const iconHref = icon || "/monolith-logo.svg";
  const iconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (iconLink) iconLink.href = iconHref;

  const appleLink = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  if (appleLink) appleLink.href = icon || "/icon-192.png";
}

function matchesPathPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function App() {
  const [location] = useLocation();
  const { settings, ready: siteSettingsReady } = useSiteSettings();

  // 访客埋点：路由变化触发 pageview，页面卸载触发 duration 上报
  useEffect(() => {
    bindUnloadTracker();
    trackPageview(location);
  }, [location]);

  // 路由判断逻辑
  const isAdminRoot = matchesPathPrefix(location, "/admin");
  const isEditorPage = matchesPathPrefix(location, "/admin/editor");
  const isLoginPage = matchesPathPrefix(location, "/admin/login");
  const isAdminArea = isAdminRoot && !isEditorPage && !isLoginPage;
  const isPublicPage = !isAdminRoot;

  // 注入自定义片段：按位置与作用域过滤；开启同意且含外部资源的片段，等访客同意后再加载
  useEffect(() => {
    removeCustomInjection();
    if (isAdminRoot || !siteSettingsReady) return undefined;

    syncDocumentBrand(settings);

    const parsed = parseCustomSnippets(settings.custom_snippets);
    const active = (parsed ?? legacyToSnippets(settings.custom_header, settings.custom_footer))
      .filter((snippet) => snippet.enabled && snippetAppliesTo(snippet, location || "/"));

    const cleanupConsent = injectSnippetList(active, getCookieConsent());
    return () => {
      cleanupConsent();
      removeCustomInjection();
    };
  }, [isAdminRoot, location, settings, siteSettingsReady]);

  return (
    <>
      <SearchOverlay />

      {/* ======== 1. 公开前台展示区（不阻塞首屏，设置到位后平滑合并） ======== */}
      {isPublicPage && (
        <>
          <Navbar />
          <main className="mx-auto w-full max-w-[1440px] px-[20px] lg:px-[40px] flex-1 flex flex-col">
            <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
              <Switch>
                <Route path="/" component={HomePage} />
                <Route path="/docs/:seriesSlug/:slug?" component={DocsPage} />
                <Route path="/posts/:slug" component={PostPage} />
                <Route path="/archive" component={ArchivePage} />
                <Route path="/notes">{() => <NotesPage mode="notes" />}</Route>
                <Route path="/now">{() => <NotesPage mode="now" />}</Route>
                <Route path="/about" component={AboutPage} />
                <Route path="/friends" component={FriendsPage} />
                <Route path="/circle" component={CirclePage} />
                <Route path="/guestbook" component={GuestbookPage} />
                <Route path="/privacy" component={PrivacyPage} />
                <Route path="/colophon" component={ColophonPage} />
                <Route path="/newsletter" component={NewsletterPage} />
                <Route path="/page/:slug" component={DynamicPage} />
                <Route>
                  <NotFoundPage />
                </Route>
              </Switch>
            </Suspense>
          </main>
          <Footer />
          <CookieConsent />
        </>
      )}

      {/* ======== 2. 后台全屏编辑器区 ======== */}
      {isEditorPage && (
        <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
          <ProtectedRoute>
            <main className="mx-auto w-full px-[16px] flex-1 flex flex-col">
              <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
                <Switch>
                  <Route path="/admin/editor/:slug?">
                    <AdminEditor />
                  </Route>
                </Switch>
              </Suspense>
            </main>
          </ProtectedRoute>
        </Suspense>
      )}

      {/* ======== 3. 后台登录页 (无外壳独立渲染) ======== */}
      {isLoginPage && (
        <main className="mx-auto w-full max-w-[1440px] px-[20px] lg:px-[40px] flex-1 flex flex-col">
           <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
            <Switch>
              <Route path="/admin/login" component={AdminLogin} />
            </Switch>
          </Suspense>
        </main>
      )}

      {/* ======== 4. 核心管理后台区 (Admin App Shell) ======== */}
      {isAdminArea && (
        <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
          <ProtectedRoute>
            <AdminLayout>
              <Suspense fallback={<div className="p-8 flex justify-center text-muted-foreground">Loading...</div>}>
                <Switch>
                  <Route path="/admin/settings"><AdminSettings /></Route>
                  <Route path="/admin/backup"><AdminBackup /></Route>
                  <Route path="/admin/pages"><AdminPages /></Route>
                  <Route path="/admin/comments"><AdminComments /></Route>
                  <Route path="/admin/friends"><AdminFriends /></Route>
                  <Route path="/admin/guestbook"><AdminGuestbook /></Route>
                  <Route path="/admin/notes"><AdminNotes /></Route>
                  <Route path="/admin/media"><AdminMedia /></Route>
                  <Route path="/admin/analytics"><AdminAnalytics /></Route>
                  <Route path="/admin/seo"><AdminSeo /></Route>
                  <Route path="/admin/audit"><AdminAudit /></Route>
                  <Route path="/admin/newsletter"><AdminNewsletter /></Route>
                  <Route path="/admin/webmentions"><AdminWebmentions /></Route>
                  <Route path="/admin/access"><AdminAccess /></Route>
                  <Route path="/admin"><AdminDashboard /></Route>
                  <Route><NotFoundPage /></Route>
                </Switch>
              </Suspense>
            </AdminLayout>
          </ProtectedRoute>
        </Suspense>
      )}
    </>
  );
}
