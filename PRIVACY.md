# 隐私政策 / Privacy Policy

最后更新 / Last updated: 2026-12-28

---

## 数据收集声明

Monolith 博客在您访问时可能自动收集以下非个人身份信息（用于内置第一方访问统计与页面优化）：

| 数据类型 | 来源 | 用途 | 存储方式 |
|---------|------|------|---------|
| 访问页面路径 | 请求 URL | 内容统计 | Cloudflare Analytics Engine / 边缘数据库 |
| 访客来源国家 | Cloudflare `CF-IPCountry` 头 | 流量分析 | 边缘分析引擎 |
| 来源域名 | `Referer` 头 | 流量分析 | 边缘分析引擎 |
| 屏幕尺寸 / 语言 / 设备类型 | 浏览器环境与 `User-Agent` 解析（仅区分 desktop/mobile/bot） | 响应式优化 | 边缘分析引擎 |
| 匿名访客标识（`monolith_vid`） | 本地生成的 32-bit FNV-1a 哈希 | UV 去重与停留时长统计 | 浏览器 `localStorage`（30 天） |
| 评论者昵称 | 用户主动填写 | 公开展示 | 边缘数据库 |
| 订阅者邮箱与确认/退订时间（仅开启邮件订阅时） | 用户主动填写并通过双确认（Double Opt-In） | 新文章摘要推送（经 Resend 投递） | 边缘数据库 |

**我们不收集或公开：**
- 不持久化访客原始 IP 地址（仅经加盐不可逆哈希用于防刷与表情表态去重）。
- 评论者邮箱地址仅用于管理员审核与回复通知，永不在公开 API 或页面中返回。
- 评论者头像在浏览器本地基于昵称首字渲染，不向 DiceBear / Gravatar 等第三方头像服务发送邮箱哈希或外链请求。

## Cookie 与本地存储

| 标识项 | 存储位置 | 用途 | 持续时间 |
|--------|----------|------|---------|
| `monolith_site_theme` | Cookie | 首屏渲染防闪烁，记录站点明暗模式与主题预设（`mode\|design`） | 1 年 |
| `monolith_unlock` | `HttpOnly` Cookie（`Path=/api`） | 仅在访客解锁加密文章/分类/标签/系列时下发 | 默认 12 小时（`UNLOCK_TTL_HOURS` 可配 1–168 小时，改密即失效） |
| `_gdpr_consent` | `localStorage` | 记录访客对需同意的第三方脚本的隐私选择 | 1 年 |
| `monolith_vid` | `localStorage` | 内置第一方匿名统计 UV 标识（不含 PII） | 30 天 |
| `monolith_reader_theme` | `localStorage` | 记录读者本机明暗偏好覆盖 | 长期（直至清除） |
| `monolith_reading_preferences` | `localStorage` | 记录石碑阅读模式排版偏好（纸面/字体/字号/行距/栏宽） | 长期（直至清除） |
| `reactions:<slug>` | `localStorage` | 记录本机对文章的轻互动表情状态 | 长期（直至清除） |
| `monolith_public_settings_v1` | `localStorage` | 缓存非可执行公开站点配置以加速首屏（不含注入脚本） | 长期（随刷新更新） |
| `monolith_token` | `localStorage` | 管理员控制台 JWT 登录令牌（仅管理员登录时写入） | 控制台可选 1 / 7 / 30 天（服务端上限 90 天） |
| `monolith_draft_<slug>` | `localStorage` | 管理后台编辑器本地草稿暂存（仅管理员编辑时写入） | 保存或发布后清理 |

站点管理员可通过控制台「发现与注入」添加第三方统计或分析脚本（如 Cloudflare Web Analytics / Umami / Plausible）。此类外部脚本可能产生额外请求或 Cookie，均严格受下方同意机制约束。

## 第一方统计与第三方脚本同意机制

- **内置第一方匿名统计**：本站默认启用轻量的第一方访问统计（`POST /api/track` 与本地 `monolith_vid`），不写入跨站跟踪 Cookie，也不采集原始 IP 或个人身份信息；管理员可在控制台「访客统计」中随时关闭。
- **第三方脚本同意门控**：当站点配置了勾选「需要同意」且包含外部资源的第三方片段时，在您通过底部 Cookie 同意横幅**明确点击接受之前，第三方脚本不会被加载**。

您可以随时访问本站 `/privacy` 页面查看当前授权状态，并点击 **「重置 Cookie 偏好」** 立即清除 `_gdpr_consent` 记录、撤回或重新选择授权。

## 数据存储与处理

- 所有站点数据存储于 Cloudflare 边缘网络（Workers + D1 / R2）或站点管理员自行配置的自托管数据库/对象存储中。
- 评论者邮箱仅用于管理员审核通知，不会在评论旁或公开接口中暴露。
- 邮件订阅采用双确认（Double Opt-In）：确认令牌仅以 SHA-256 哈希存储，每封推送邮件附 RFC 8058 一键退订链接，且经由 Resend API 投递。管理员可在后台按邮箱执行彻底删除（GDPR）。
- 我们不出售、出租、共享或向数据经纪商传输访客数据。

## 数据删除请求

如您希望查询、导出或删除您在本站提交的评论或相关数据，请通过以下方式联系：

- [GitHub Issues](https://github.com/one-ea/Monolith/issues)（公开请求）
- [GitHub Security Advisories](https://github.com/one-ea/Monolith/security/advisories/new)（私密请求）

我们将在 14 个工作日内响应并处理您的请求。

## 政策更新

本隐私政策可能随功能演进不定期更新，重大变更将在博客页面及仓库发布说明中公告。继续访问本站即表示您知晓并同意最新政策。

---

## Data Collection Notice

Monolith blog may automatically collect the following non-personally identifiable information when you visit (for built-in first-party analytics and responsive optimization):

| Data Type | Source | Purpose | Storage |
|-----------|--------|---------|---------|
| Page path visited | Request URL | Content analytics | Cloudflare Analytics Engine / edge database |
| Visitor country | Cloudflare `CF-IPCountry` header | Traffic analysis | Edge analytics |
| Referrer domain | `Referer` header | Traffic analysis | Edge analytics |
| Screen size / language / device type | Browser environment & `User-Agent` parsing (desktop/mobile/bot only) | Responsive optimization | Edge analytics |
| Anonymous visitor ID (`monolith_vid`) | Locally generated 32-bit FNV-1a hash | UV deduplication & dwell time | Browser `localStorage` (30 days) |
| Commenter nickname | User-provided | Public display | Edge database |
| Subscriber email & opt-in/opt-out timestamps (when newsletter is enabled) | User-provided with Double Opt-In confirmation | New public post notifications (delivered via Resend) | Edge database |

**What we do not collect or expose:**
- Raw visitor IP addresses are never stored (only irreversible salted hashes are used for rate limiting and reaction deduplication).
- Commenter email addresses are strictly for admin moderation/notifications and are never returned in public APIs or rendered HTML.
- Commenter avatars are rendered locally in the browser from nickname initials with zero requests to third-party avatar services (such as DiceBear or Gravatar).

## Cookies & Local Storage

| Item | Storage | Purpose | Duration |
|------|---------|---------|----------|
| `monolith_site_theme` | Cookie | Prevents theme/mode flash on initial paint (`mode\|design`) | 1 year |
| `monolith_unlock` | `HttpOnly` Cookie (`Path=/api`) | Issued only when unlocking password-protected content | Default 12 hours (`UNLOCK_TTL_HOURS`: 1–168h; invalidated on password change) |
| `_gdpr_consent` | `localStorage` | Stores visitor consent state for consent-gated third-party scripts | 1 year |
| `monolith_vid` | `localStorage` | Built-in first-party anonymous analytics ID (no PII) | 30 days |
| `monolith_reader_theme` | `localStorage` | Reader's local light/dark mode override | Persistent until cleared |
| `monolith_reading_preferences` | `localStorage` | Stele reading mode typography preferences | Persistent until cleared |
| `reactions:<slug>` | `localStorage` | Remembers locally clicked post reactions | Persistent until cleared |
| `monolith_public_settings_v1` | `localStorage` | Caches non-executable public site settings for faster startup (excludes injection scripts) | Persistent (refreshed on visit) |
| `monolith_token` | `localStorage` | Admin console JWT token (admin login only) | 1 / 7 / 30 days in console (server cap: 90 days) |
| `monolith_draft_<slug>` | `localStorage` | Admin editor local draft autosave (admin only) | Cleared on save/publish |

Site administrators may configure external analytics scripts via "Discovery & Injection" settings. Such scripts may trigger additional requests or set cookies and are strictly gated by the consent mechanism below.

## First-Party Analytics vs. Third-Party Script Consent

- **First-party anonymous analytics**: Lightweight first-party telemetry (`POST /api/track` with local `monolith_vid`) runs by default without cross-site cookies, raw IPs, or PII; site operators can disable it anytime in the console.
- **Consent-gated third-party scripts**: When external snippets marked as requiring consent are configured, **they are not loaded until you explicitly accept** in the bottom cookie consent banner.

You may visit the `/privacy` page at any time to view your current status and click **"Reset Cookie Preferences"** (`重置 Cookie 偏好`) to immediately clear `_gdpr_consent` and withdraw or re-select your preference.

## Data Storage & Processing

- Data is stored on the Cloudflare edge network (Workers + D1 / R2) or the self-hosted database/object storage configured by the site operator.
- Commenter emails are used solely for admin notifications and are never publicly exposed.
- Newsletter subscriptions use Double Opt-In: confirmation tokens are stored solely as SHA-256 hashes, every dispatch includes an RFC 8058 one-click unsubscribe link delivered via Resend, and operators can permanently delete records by email (GDPR).
- We do not sell, rent, or transfer user data to third-party brokers.

## Data Deletion Requests

To request access, export, or deletion of your comments or associated data, please contact us via:

- [GitHub Issues](https://github.com/one-ea/Monolith/issues) (public request)
- [GitHub Security Advisories](https://github.com/one-ea/Monolith/security/advisories/new) (private request)

We will respond and process your request within 14 business days.

## Policy Updates

This privacy policy may be updated periodically. Material changes will be announced on the blog and in repository release notes. Continued use of this site constitutes acknowledgment of the updated policy.
