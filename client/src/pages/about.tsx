import { Link } from "wouter";
import { Separator } from "@/components/ui/separator";
import { SeoHead } from "@/components/seo-head";
import { Icon } from "@/components/ui/icon";
import { useSiteSettings } from "@/lib/site-settings";
import { getPublicSocialLinks } from "@/lib/social-links";

export function AboutPage() {
  const { settings } = useSiteSettings();
  const siteTitle = settings.site_title?.trim() || "Monolith";
  const authorName = settings.author_name?.trim() || siteTitle;
  const authorTitle = settings.author_title?.trim() || "独立开发者";
  const authorBio = settings.author_bio?.trim() || "专注前端架构、设计系统与边缘计算。";
  const authorAvatar = settings.author_avatar?.trim() || "";
  const socialLinks = getPublicSocialLinks(settings);

  return (
    <div className="mx-auto w-full max-w-[720px] py-[32px] lg:py-[56px] px-[16px] lg:px-0">
      <SeoHead
        title="关于"
        description={settings.site_description || `关于 ${siteTitle} —— 书写代码、设计与边缘计算的技术空间。`}
        url="/about"
      />
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">关于</h1>

      {/* 博主名片与联系方式 */}
      <section className="mt-[20px] rounded-md border border-border/25 bg-card/15 p-[20px]">
        <div className="flex flex-col gap-[16px] sm:flex-row sm:items-start">
          {authorAvatar ? (
            <img
              src={authorAvatar}
              alt={authorName}
              className="h-[56px] w-[56px] shrink-0 rounded-full border border-border/30 object-cover"
            />
          ) : (
            <div className="flex h-[56px] w-[56px] shrink-0 items-center justify-center rounded-full border border-border/25 bg-foreground/[0.06] text-[20px] font-semibold text-foreground">
              {authorName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[4px]">
              <h2 className="text-[18px] font-semibold text-foreground">{authorName}</h2>
              <span className="text-[13px] text-muted-foreground">{authorTitle}</span>
            </div>
            <p className="mt-[10px] whitespace-pre-line text-[14px] leading-[1.8] text-muted-foreground">
              {authorBio}
            </p>
            <div className="mt-[14px] flex flex-wrap items-center gap-[8px]">
              {socialLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  target={link.href.startsWith("http") ? "_blank" : undefined}
                  rel={link.href.startsWith("http") ? "noopener noreferrer" : undefined}
                  className="inline-flex min-h-[40px] items-center gap-[6px] rounded-md border border-border/25 bg-background/40 px-[12px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Icon name={link.icon} className="h-[13px] w-[13px]" />
                  <span>{link.label}</span>
                </a>
              ))}
              <Link
                href="/guestbook"
                className="inline-flex min-h-[40px] items-center gap-[6px] rounded-md border border-border/25 bg-background/40 px-[12px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Icon name="message" className="h-[13px] w-[13px]" />
                <span>去留言板交流</span>
              </Link>
              <Link
                href="/archive"
                className="inline-flex min-h-[40px] items-center gap-[6px] rounded-md border border-border/25 bg-background/40 px-[12px] text-[12px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Icon name="book-open" className="h-[13px] w-[13px]" />
                <span>浏览全部归档</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Separator className="my-[24px] bg-border/30" />
      <div className="prose-monolith">
        <h2>{siteTitle} 是什么？</h2>
        <p>Monolith（巨石碑）是一个关于代码、设计与边缘计算的个人博客。它的名字来源于库布里克《2001：太空漫游》中那块神秘的黑色石碑——一个超越时间、引领进化的静默存在。</p>
        <p>这个博客同样试图成为一块"巨石碑"：在信息洪流中保持沉默的力量，用深度的技术写作取代碎片化的速食内容。</p>
        <h2>技术栈</h2>
        <ul>
          <li><strong>前端</strong> — Vite + React 19 SPA，Tailwind CSS v4，Shadcn UI</li>
          <li><strong>后端</strong> — Hono，运行在 Cloudflare Workers 边缘</li>
          <li><strong>数据库</strong> — Cloudflare D1（边缘 SQLite）+ Drizzle ORM</li>
          <li><strong>存储</strong> — Cloudflare R2（S3 兼容对象存储）</li>
          <li><strong>部署</strong> — Cloudflare Pages + Workers，全球边缘节点</li>
        </ul>
        <h2>设计哲学</h2>
        <ul>
          <li>所有间距严格遵循 <strong>偶数模数体系</strong></li>
          <li>中文排版 <strong>零字间距</strong>，杜绝"机翻感"</li>
          <li>大标题使用 <strong>负向字距压缩</strong></li>
          <li>明暗双主题与对比度统一基于 <strong>Oklch 色域</strong></li>
        </ul>
        <blockquote><p>最好的代码，是让你忘记代码存在的那一种。</p></blockquote>
      </div>
    </div>
  );
}
