import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPublicSocialLinks } from "../src/lib/social-links";
import {
  COOKIE_CONSENT_CHANGED_EVENT,
  COOKIE_CONSENT_RESET_EVENT,
  getCookieConsent,
  getCookieConsentStatus,
  resetCookieConsent,
} from "../src/components/cookie-consent";
import type { PublicSiteSettings } from "../src/lib/site-settings";

const CLIENT_SRC_DIR = path.resolve(import.meta.dirname, "../src");

function readClientSource(relativePath: string): string {
  const fullPath = path.resolve(CLIENT_SRC_DIR, relativePath);
  if (!fullPath.startsWith(CLIENT_SRC_DIR + path.sep)) {
    throw new Error(`Unexpected path outside client/src: ${relativePath}`);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fullPath 已校验位于 CLIENT_SRC_DIR 内
  return fs.readFileSync(fullPath, "utf8");
}

function makeSettings(overrides: Partial<PublicSiteSettings> = {}): PublicSiteSettings {
  return {
    site_title: "Monolith",
    site_description: "desc",
    site_tagline: "",
    hero_kicker: "",
    hero_subtitle: "",
    hero_description: "",
    hero_actions: "",
    hero_topics: "",
    site_icon: "",
    site_og_image: "",
    footer_text: "",
    author_name: "Monolith",
    author_title: "独立开发者",
    author_bio: "bio",
    author_avatar: "",
    github_url: "",
    twitter_url: "",
    email: "",
    social_links: "",
    rss_enabled: "true",
    custom_header: "",
    custom_footer: "",
    custom_snippets: "",
    site_timezone: "Asia/Shanghai",
    date_precision: "date",
    turnstile_enabled: "false",
    turnstile_sitekey: "",
    site_theme_mode: "system",
    site_theme_design: "classic",
    ...overrides,
  };
}

describe("visitor UX & privacy regressions", () => {
  it("normalizes public social links, rejects unsafe schemes, and includes RSS when enabled", () => {
    const links = getPublicSocialLinks(
      makeSettings({
        social_links: JSON.stringify([
          { id: "gh", label: "GitHub", url: "https://github.com/one-ea", icon: "github", enabled: true },
          { id: "bad-js", label: "Bad", url: "javascript:alert(1)", icon: "link", enabled: true },
          { id: "bad-proto", label: "ProtoRel", url: "//evil.example", icon: "link", enabled: true },
          { id: "mail", label: "Email", url: "hi@example.com", icon: "mail", enabled: true },
        ]),
      }),
    );

    expect(links.map((l) => [l.id, l.href])).toEqual([
      ["gh", "https://github.com/one-ea"],
      ["mail", "mailto:hi@example.com"],
      ["rss-feed", "/rss.xml"],
    ]);

    const rssOnly = getPublicSocialLinks(makeSettings());
    expect(rssOnly).toHaveLength(1);
    expect(rssOnly[0].href).toBe("/rss.xml");

    const noRss = getPublicSocialLinks(makeSettings({ rss_enabled: "false" }));
    expect(noRss).toEqual([]);
  });

  it("clears stored consent and notifies listeners on resetCookieConsent", () => {
    const store = new Map<string, string>();
    const dispatched: string[] = [];
    const prevStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        dispatchEvent: (event: Event) => {
          dispatched.push(event.type);
          return true;
        },
      },
    });

    try {
      store.set("_gdpr_consent", JSON.stringify({ value: "accepted", expires: Date.now() + 60_000 }));
      expect(getCookieConsentStatus()).toBe("accepted");
      expect(getCookieConsent()).toBe(true);

      resetCookieConsent();
      expect(getCookieConsentStatus()).toBeNull();
      expect(getCookieConsent()).toBe(false);
      expect(dispatched).toEqual([COOKIE_CONSENT_RESET_EVENT, COOKIE_CONSENT_CHANGED_EVENT]);
    } finally {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prevStorage });
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    }
  });

  it("keeps visitor-facing UX invariants in source files", () => {
    const privacySrc = readClientSource("pages/privacy.tsx");
    expect(privacySrc).toContain("最后更新：2026-12-22 · Last updated: 2026-12-22");
    expect(privacySrc).not.toContain("2025-04-19");
    expect(privacySrc).not.toContain("2026-04-19");
    expect(privacySrc).toContain("重置 Cookie 偏好");
    expect(privacySrc).toContain('className="table-wrapper"');

    const sheetSrc = readClientSource("components/ui/sheet.tsx");
    expect(sheetSrc).toContain("min-h-[44px] min-w-[44px]");
    expect(sheetSrc).not.toContain(">Close<");

    const footerSrc = readClientSource("components/footer.tsx");
    expect(footerSrc).toContain('href: "/privacy"');
    expect(footerSrc).toContain('href="/rss.xml"');

    const aboutSrc = readClientSource("pages/about.tsx");
    expect(aboutSrc).toContain("useSiteSettings");
    expect(aboutSrc).toContain("getPublicSocialLinks");

    const commentsSrc = readClientSource("components/comments.tsx");
    expect(commentsSrc).not.toContain("dicebear.com");
    expect(commentsSrc).toContain("评论审核通过后公开展示");

    const friendsSrc = readClientSource("pages/friends.tsx");
    expect(friendsSrc).toContain('htmlFor="friend-name"');
    expect(friendsSrc).toContain('htmlFor="friend-url"');
    expect(friendsSrc).toContain('htmlFor="friend-description"');
    expect(friendsSrc).toContain("maxLength={300}");

    const searchSrc = readClientSource("components/search.tsx");
    expect(searchSrc).toContain("搜索服务暂时不可用");
    expect(searchSrc).toContain("重新搜索");
    expect(searchSrc).toContain("h-[44px] w-[44px]");

    const postSrc = readClientSource("pages/post.tsx");
    expect(postSrc).toContain("浏览归档");
    expect(postSrc).toContain("搜索文章");
    expect(postSrc).toContain("分钟阅读");
  });
});
