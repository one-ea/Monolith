import type { IconName } from "@/components/ui/icon";
import type { PublicSiteSettings } from "@/lib/site-settings";

export type SocialIcon = "github" | "x" | "mail" | "rss" | "link";

export type SocialLinkConfig = {
  id: string;
  label: string;
  url: string;
  icon: SocialIcon;
  enabled: boolean;
};

export type PublicSocialLink = {
  id: string;
  icon: IconName;
  href: string;
  label: string;
};

const SOCIAL_ICON_MAP: Record<SocialIcon, IconName> = {
  github: "external-link",
  x: "external-link",
  mail: "mail",
  rss: "rss",
  link: "link2",
};

function isSocialIcon(value: unknown): value is SocialIcon {
  return typeof value === "string" && ["github", "x", "mail", "rss", "link"].includes(value);
}

function parseSocialLinks(value: string): SocialLinkConfig[] {
  if (!value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item, index) => ({
        id: typeof item.id === "string" ? item.id : `social-${index}`,
        label: typeof item.label === "string" ? item.label : "",
        url: typeof item.url === "string" ? item.url : "",
        icon: isSocialIcon(item.icon) ? item.icon : "link",
        enabled: typeof item.enabled === "boolean" ? item.enabled : true,
      }))
      .filter((link) => link.enabled && link.label.trim() && link.url.trim());
  } catch {
    return [];
  }
}

function normalizeSocialHref(link: SocialLinkConfig): string {
  const url = link.url.trim();
  const href = link.icon === "mail" && !url.startsWith("mailto:")
    ? `mailto:${url}`
    : link.icon === "rss" && !url
      ? "/rss.xml"
      : url;

  if (!href) return "";
  if (href.startsWith("//")) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;

  try {
    const protocol = new URL(href).protocol;
    return ["http:", "https:", "mailto:"].includes(protocol) ? href : "";
  } catch {
    return "";
  }
}

export function getPublicSocialLinks(settings: PublicSiteSettings | null): PublicSocialLink[] {
  if (!settings) return [];

  const configuredLinks = settings.social_links.trim() ? parseSocialLinks(settings.social_links) : [];
  const legacyLinks: SocialLinkConfig[] = [];
  if (settings.github_url) legacyLinks.push({ id: "legacy-github", label: "GitHub", url: settings.github_url, icon: "github", enabled: true });
  if (settings.twitter_url) legacyLinks.push({ id: "legacy-x", label: "X", url: settings.twitter_url, icon: "x", enabled: true });
  if (settings.email) legacyLinks.push({ id: "legacy-email", label: "邮箱", url: settings.email, icon: "mail", enabled: true });

  const sourceLinks = configuredLinks.length > 0 || settings.social_links.trim() ? configuredLinks : legacyLinks;

  const links = sourceLinks
    .map((link) => ({
      id: link.id,
      icon: SOCIAL_ICON_MAP[link.icon] || "external-link",
      href: normalizeSocialHref(link),
      label: link.label.trim(),
    }))
    .filter((link) => link.href);

  if (settings.rss_enabled !== "false" && !links.some((link) => link.href === "/rss.xml")) {
    links.push({ id: "rss-feed", icon: "rss", href: "/rss.xml", label: "RSS" });
  }

  return links;
}
