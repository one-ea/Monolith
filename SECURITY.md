# 安全策略

> Monolith 是一个边缘原生（Cloudflare Workers + Pages + D1 + R2）的全栈博客系统。
> 我们认真对待每一个安全报告，并致力于以专业、透明、负责任的方式响应漏洞披露。

## 支持的版本

Monolith 采用边缘滚动发布模式，仅对当前稳定版本（`main` 分支最新 Release）提供安全修复；`dev` 集成分支用于预发验证。

| 分支 / 版本 | 支持状态 | 说明 |
|------|:-------:|------|
| `main`（最新稳定版 `v3.x`） | ✅ 持续维护 | 接收所有安全补丁与自动生产部署 |
| `dev`（预发布预览线） | 🧪 预览验证 | 安全修复优先在 `dev` 预览环境验证后合入 `main` |
| 历史版本（`<= v2.13.0` 及旧 commit） | ❌ 不再维护 | 请升级至最新 `main` 获取安全修复 |

## 报告漏洞

**🚫 请勿在公开 Issue、PR 或 Discussions 中披露漏洞细节。**

请通过以下任一私密渠道联系我们：

| 渠道 | 链接 | 说明 |
|------|------|------|
| **GitHub Security Advisories**（首选） | [新建私密报告](https://github.com/one-ea/Monolith/security/advisories/new) | 支持私密协作、临时修复分支与 CVE 申请 |
| **项目维护者** | [@one-ea](https://github.com/one-ea) | 备用联系入口，请先附简短摘要说明安全事项 |

### 报告建议包含

- **漏洞类型** — 如 XSS、SSRF、SQL 注入、鉴权绕过、信息泄露或 DoS
- **影响范围** — 受影响的端点、页面、存储适配器或版本
- **复现步骤** — 最小可复现路径，可附脱敏 PoC 或截图
- **风险评估** — 严重度自评（参考 CVSS 3.1/4.0）
- **修复建议**（可选） — 若已有修补思路欢迎附上

### 响应 SLA

| 阶段 | 时限 |
|------|------|
| 确认收到 | 48 小时内 |
| 初步评估与严重度分级 | 7 天内 |
| 修复发布 | Critical / High 14 天内；Medium 30 天内；Low 视版本排期 |
| 公开披露 | 修复发布后 30 天，或与报告人协商一致的时间 |

负责任披露的报告人将在 Release Notes 与 GitHub Security Advisory 中获得致谢（除非报告人希望保持匿名）。

## 安全架构与防线

### 认证、授权与会话
- 后台密码、访问锁与 `MCP_API_TOKEN` 统一采用恒时比较（`secretEquals`，SHA-256 + UTF-16 码元编码），防时序侧信道与未代理对（lone surrogate）碰撞
- 管理员会话使用 JWT 签名认证，有效期可在控制台配置（1 / 7 / 30 天，默认 7 天），密钥经 Cloudflare `wrangler secret` 注入
- 登录入口 `AdminGate` 与公开提交表单支持 Cloudflare Turnstile 人机验证；后台登录内置边缘速率限制（5 次 / 15 分钟 / IP，支持控制台调整）
- 内容访问锁（文章 / 标签 / 分类 / 系列）采用服务端 PBKDF2 验密与同源 `HttpOnly` Cookie（`Path=/api`），改密后历史凭证自动失效
- 前台导航不暴露 `/admin` 入口；所有 `/api/admin/*` 与 `*-status` 探测接口均受 JWT 中间件保护，仅返回布尔状态与非敏感生效标识，绝不回显真实密钥

### 输入净化与输出边界
- 前台富文本与评论内容经 DOMPurify 净化；Pages Functions 爬虫预渲染（`client/functions/_markdown.ts`）与 `@monolith/seo-core` 使用无 DOM 严格白名单，拦截 `javascript:` / `data:` 协议及控制字符绕过
- 自定义代码注入（`custom-injection.ts`）仅允许带 `src` 的外部脚本（白名单透传 `data-*` / `crossorigin`），过滤内联 `<script>`、`<style>`、`<iframe>`、`<form>`，且 `custom_header` / `custom_footer` / `custom_snippets` 严禁写入 `localStorage` 首屏缓存
- 公开评论 API 剥离 `authorEmail` 等隐私字段；前台评论头像在本地基于昵称首字渲染，不向 DiceBear / Gravatar 等第三方头像服务发起任何外部请求
- 公开写入接口（评论 / 友链 / 留言）具备 Honeypot 蜜罐、时间戳校验、速率限制与可选 Turnstile 防护

### 网络、边缘与运行时隔离
- 全站下发 `Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Permissions-Policy` 安全响应头；`/api/*` 强制 `X-Frame-Options: DENY`，仅 `/cdn/*` 公开媒体豁免以支持 PDF iframe 嵌入预览
- CORS 动态反射白名单 Origin（Cloudflare Workers 与 Pages Functions 双侧保持一致），禁止凭据接口返回 `*`
- 服务端出站请求（外链抓取、图床转存、Webhook）强制 HTTPS-only 并拦截 RFC1918 私网、loopback、link-local、IPv6 内网及云元数据网段
- Cloudflare Workers 运行时零 Node 原生模块，并禁止跨请求缓存未完成 `Promise`（防止跨请求 I/O 隔离异常）；生产构建强制 `sourcemap: false`

### 存储、密钥与部署安全
- 所有敏感凭据（`ADMIN_PASSWORD`、`JWT_SECRET`、`REACTION_SALT`、`MCP_API_TOKEN`、`CLOUDFLARE_API_TOKEN`、`TURSO_AUTH_TOKEN`、`S3_SECRET_KEY`、`AI_API_KEY` 等）仅通过 Cloudflare Secrets / CI Secrets 或本地 ignored `.dev.vars` 注入，**永不入库**
- `.env*`（除 `.env.example`）、`.dev.vars*`、`*.pem` / `*.key`、本机 AI/IDE 目录与非 npm 锁文件由 `.gitignore` 与 CI `Push Boundaries` 联合拦截
- D1 / Turso / PostgreSQL 全部使用 Drizzle 参数化查询，禁止 `sql.raw()` 字符串拼接；R2 上传文件名随机化（`uploads/<timestamp>-<random>.<ext>`）
- GitHub Actions `Cloudflare Deploy` 实现 `dev`（预览）与 `main`（生产）资源完全隔离，默认不覆盖已配置的业务 Secrets，并在发布后执行自动健康探测

### 隐私与合规
- Cookie 同意横幅按片段门控第三方脚本加载；访客可随时在 `/privacy` 页面查看当前状态并点击「重置 Cookie 偏好」即时撤回授权
- 同步维护站点 `/privacy` 页面与仓库根目录 [`PRIVACY.md`](./PRIVACY.md)，管理后台内置 GDPR 数据导出与删除面板
- `/api/health` 公开健康接口不暴露底层数据库或对象存储服务商信息

### 自动化安全扫描
- **Push Boundaries** — 推送目录白/黑名单与锁文件合规门禁（CI）
- **Gitleaks** — 全历史密钥与带密码连接串扫描（CI + `.gitleaks.toml`）
- **ESLint Security Scan** — `eslint-plugin-security` 零警告门禁 + SARIF 上报（覆盖前端、Pages Functions、后端与 `seo-core`）
- **CodeQL** — 显式 Advanced CodeQL 工作流（`.github/workflows/codeql.yml`：JS/TS `security-and-quality` + Actions `security-extended`，同仓与外部 fork PR 均受检）
- **Dependabot** — 漏洞告警与面向 `dev` 预览线的自动依赖更新 PR（经预览门禁验证后再合入 `main`）
- **CodeRabbit** — PR 级别路径化 AI 安全与质量审查

## 覆盖范围

**本策略覆盖**：
- `client/`（React 前端与 `client/functions/` Pages Functions）
- `server/`（Hono Workers 后端与存储适配器）
- `packages/seo-core/`（共享 SEO / Markdown / RSS / 修订核心包）
- `scripts/`（部署、迁移对齐与边界守卫脚本）
- `.github/workflows/`（CI/CD 与安全扫描工作流）

**不在范围**：
- 上游第三方依赖自身漏洞（建议同时报告给上游，我们会尽快通过依赖升级修复）
- 部署者自行二次修改或错误配置密钥/权限的实例
- 社会工程攻击或物理设备访问场景

## 致谢墙

感谢所有以负责任方式披露漏洞的安全研究者。漏洞修复发布后，我们将在征得同意后于此致谢：

<!-- Hall of Fame -->
_暂无公开记录。_

---

最后更新：2026-12-22
