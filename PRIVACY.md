# 隐私政策 / Privacy Policy

最后更新 / Last updated: 2026-12-22

---

## 数据收集声明

Monolith 博客在您访问时可能自动收集以下非个人身份信息：

| 数据类型 | 来源 | 用途 | 存储方式 |
|---------|------|------|---------|
| 访问页面路径 | 请求 URL | 内容统计 | 边缘数据库 |
| 访客来源国家 | Cloudflare `CF-IPCountry` 头 | 流量分析 | 边缘数据库 |
| 来源域名 | `Referer` 头 | 流量分析 | 边缘数据库 |
| 设备类型 | `User-Agent` 解析（仅区分 desktop/mobile/bot） | 响应式优化 | 边缘数据库 |
| 评论者昵称 | 用户主动填写 | 公开展示 | 边缘数据库 |

**我们不收集或公开：**
- 不持久化访客原始 IP 地址（仅经加盐不可逆哈希用于防刷与表情表态去重）。
- 评论者邮箱地址仅用于管理员审核与回复通知，永不在公开 API 或页面中返回。
- 评论者头像在浏览器本地基于昵称首字渲染，不向 DiceBear / Gravatar 等第三方头像服务发送邮箱哈希或外链请求。

## Cookie 与本地存储

| 标识项 | 存储位置 | 用途 | 持续时间 |
|--------|----------|------|---------|
| 管理员认证 Token | Cookie / 会话 | 管理员控制台登录鉴权 | 1 / 7 / 30 天（默认 7 天，控制台可配） |
| 主题偏好 | Cookie | 首屏渲染防闪烁，记录明暗模式与主题预设 | 1 年 |
| 内容访问锁凭证 | `HttpOnly` Cookie（`Path=/api`） | 仅在访客解锁加密文章/分类/标签/系列时下发 | 按会话 / 改密即失效 |
| `_gdpr_consent` | 浏览器 `localStorage` | 记录访客对第三方脚本的隐私同意状态 | 1 年 |

站点管理员可通过控制台「发现与注入」添加第三方统计或分析脚本（如 Google Analytics / Plausible）。此类外部脚本可能设置额外 Cookie，均严格受下方同意机制约束。

## 第三方脚本同意机制与偏好撤回

当站点配置了需要同意的第三方脚本时，访客将看到页面底部的 Cookie 同意横幅。**在您明确点击同意之前，第三方脚本不会被加载。**

您可以随时访问本站 `/privacy` 页面查看当前授权状态，并点击 **「重置 Cookie 偏好」** 立即清除 `_gdpr_consent` 记录、撤回或重新选择授权。

## 数据存储与处理

- 所有站点数据存储于 Cloudflare 边缘网络（Workers + D1 / R2）或站点管理员自行配置的自托管数据库/对象存储中。
- 评论者邮箱仅用于管理员审核通知，不会在评论旁或公开接口中暴露。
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

Monolith blog may automatically collect the following non-personally identifiable information when you visit:

| Data Type | Source | Purpose | Storage |
|-----------|--------|---------|---------|
| Page path visited | Request URL | Content analytics | Edge database |
| Visitor country | Cloudflare `CF-IPCountry` header | Traffic analysis | Edge database |
| Referrer domain | `Referer` header | Traffic analysis | Edge database |
| Device type | `User-Agent` parsing (desktop/mobile/bot only) | Responsive optimization | Edge database |
| Commenter nickname | User-provided | Public display | Edge database |

**What we do not collect or expose:**
- Raw visitor IP addresses are never stored (only irreversible salted hashes are used for rate limiting and reaction deduplication).
- Commenter email addresses are strictly for admin moderation/notifications and are never returned in public APIs or rendered HTML.
- Commenter avatars are rendered locally in the browser from nickname initials with zero requests to third-party avatar services (such as DiceBear or Gravatar).

## Cookies & Local Storage

| Item | Storage | Purpose | Duration |
|------|---------|---------|----------|
| Admin Auth Token | Cookie / Session | Admin console authentication | 1 / 7 / 30 days (default 7 days, admin-configurable) |
| Theme Preference | Cookie | Prevents flash of wrong theme/mode on initial load | 1 year |
| Content Unlock Token | `HttpOnly` Cookie (`Path=/api`) | Issued only when unlocking password-protected content | Session / invalidated on password change |
| `_gdpr_consent` | Browser `localStorage` | Stores visitor consent state for third-party scripts | 1 year |

Site administrators may configure external analytics scripts via "Discovery & Injection" settings. Such scripts may set additional cookies and are strictly gated by the consent mechanism below.

## Third-Party Script Consent & Withdrawal

When consent-gated third-party scripts are configured, visitors are presented with a cookie consent banner. **Third-party scripts are not loaded until you explicitly consent.**

You may visit the `/privacy` page at any time to view your current status and click **"Reset Cookie Preferences"** (`重置 Cookie 偏好`) to immediately clear `_gdpr_consent` and withdraw or re-select your preference.

## Data Storage & Processing

- Data is stored on the Cloudflare edge network (Workers + D1 / R2) or the self-hosted database/object storage configured by the site operator.
- Commenter emails are used solely for admin notifications and are never publicly exposed.
- We do not sell, rent, or transfer user data to third-party brokers.

## Data Deletion Requests

To request access, export, or deletion of your comments or associated data, please contact us via:

- [GitHub Issues](https://github.com/one-ea/Monolith/issues) (public request)
- [GitHub Security Advisories](https://github.com/one-ea/Monolith/security/advisories/new) (private request)

We will respond and process your request within 14 business days.

## Policy Updates

This privacy policy may be updated periodically. Material changes will be announced on the blog and in repository release notes. Continued use of this site constitutes acknowledgment of the updated policy.
