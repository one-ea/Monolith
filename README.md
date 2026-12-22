<div align="center">

<img src="client/public/icon-512.png" width="88" height="88" alt="Monolith logo" />

# Monolith

### 一套真正属于你的边缘原生博客

*GitHub Primer 设计语言 · Cloudflare 边缘计算 · 控制台全站管控 · 零运维成本*

<p>
  <a href="https://monolith-client.pages.dev"><strong>访问在线演示 ↗</strong></a>
  ·
  <a href="https://github.com/one-ea/Monolith/wiki">阅读文档</a>
  ·
  <a href="https://github.com/one-ea/Monolith/discussions">社区讨论</a>
  ·
  <a href="https://github.com/one-ea/Monolith/issues">提交反馈</a>
</p>

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/one-ea/Monolith?style=flat-square&color=22c55e)](https://github.com/one-ea/Monolith/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/one-ea/Monolith/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/codeql.yml?branch=main&label=CodeQL&style=flat-square)](https://github.com/one-ea/Monolith/actions/workflows/codeql.yml)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Hono](https://img.shields.io/badge/Hono_5-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

<br/>

[**📚 文档**](https://github.com/one-ea/Monolith/wiki) · [**☁️ 在线预览**](https://monolith-client.pages.dev) · [**💬 讨论**](https://github.com/one-ea/Monolith/discussions) · [**🐛 反馈**](https://github.com/one-ea/Monolith/issues) · [**🛡️ 安全**](./SECURITY.md) · [**🔒 隐私**](./PRIVACY.md) · [**🤝 准则**](./CODE_OF_CONDUCT.md)

</div>

---

## Monolith 是什么？

Monolith 是一个面向独立创作者与技术写作者的全栈边缘博客系统：前端以 React 19 运行在 Cloudflare Pages，API 以 Hono 5 运行在 Cloudflare Workers，数据库与媒体通过可替换存储适配器按需接入。项目现已步入稳定维护阶段，具备完整的自动化测试、安全扫描与 `dev` 预览 → `main` 生产双环境发布线。

设计哲学：**内容优先 · 边缘原生 · 沉浸式阅读 · 一切皆可控制台配置**。

---

## 核心特性

### ✍️ 写作与内容管理
- **Monaco Markdown 编辑器** — 支持 GFM、KaTeX 数学公式、代码块高亮、实时预览、媒体拖拽上传与文章定时发布
- **结构化内容组织** — 分类、多标签、专栏系列（Series）、自定义独立页面、草稿箱、回收站与完整修订历史对比（`@monolith/seo-core`）
- **媒体资产中心** — 统一管理 R2 / S3 兼容存储与 imgbed 图床资产，支持在线上传、检索与外链一键转存
- **隐私友好互动** — 审核制评论系统（零第三方头像请求，本地首字母渐变徽标）、留言板、友链申请与审核、文末无登录 Reaction 表情

### 🎨 阅读与交互体验
- **双模式 × 三预设设计系统** — 基于 GitHub Primer 语义令牌与 OKLCH 色系，提供 `classic` / `apple` / `pixel` 三种视觉预设与亮/暗双模式；控制台可统一设定默认主题，前台允许读者独立切换明暗并由首屏 Cookie 防闪烁，全站遵循 WCAG AA 对比度标准
- **碑文沉浸模式（Stele Mode）** — 文章页按 `R` 键一键切入专注阅读视图，配套自动 TOC 目录追踪、阅读进度条与中文阅读时长估算
- **快捷检索与命令面板** — 按 `Ctrl+K` / `⌘K` 唤起全局搜索与快捷导航，支持防抖检索、关键词高亮、键盘选择与失败重试
- **全端适配与 PWA** — 覆盖 `375px / 768px / 1440px` 断点、宽表横向滚动容器、离线 PWA 缓存与边缘 PoP 节点状态

### 🎛️ 控制台全站管控
所有行为配置存储在 D1 `settings` 键值表，控制台保存后约 15 秒刷新（设置短缓存 `15s`；公开 GET API 响应头 `max-age=15, s-maxage=60, stale-while-revalidate=30`），无需重新部署：

| 配置面 | 能力 |
|--------|------|
| 安全防护 | 登录页 Cloudflare Turnstile 人机验证、JWT 会话时长（1 / 7 / 30 天）、登录 / 评论 / 友链 / 留言速率限制 |
| 主题外观 | 亮/暗模式与视觉风格预设（`classic` / `apple` / `pixel`），即时预览 |
| 访问控制 | 文章 / 标签 / 分类 / 系列密码锁，服务端 PBKDF2 验密 + `HttpOnly` Cookie；列表 / 搜索 / RSS / sitemap 自动排除加密内容 |
| 发现与注入 | 片段化外部代码注入：位置 / 作用域 / 隐私同意策略独立控制，首屏缓存严格隔离 |
| SEO 与搜索优化 | `/admin/seo` 全站诊断、自定义 `robots.txt`（白名单校验）、`sitemap.xml` 归档与额外 URL、站点主域配置 |
| 通知与集成 | 多地址 Webhook（含一键测试）、Resend 邮件收发通知、MCP 接口接入与 AI 辅助配置 |
| 访客统计（AE） | D1 轻量统计与 Cloudflare Analytics Engine 增强采集开关、站点域名白名单（主域自动匹配子域） |

### 🔍 SEO、GEO 与数据洞察
- **爬虫预渲染与开放订阅** — Pages Functions 自动识别搜索引擎与 AI 爬虫并输出净化后的正文 HTML（带 `Vary: User-Agent`），完整支持 `sitemap.xml`、`robots.txt`、全文 `rss.xml`、`llms.txt`、JSON-LD 与 OG / Twitter Card
- **共享核心引擎** — `@monolith/seo-core` 零依赖纯函数库跨浏览器与 Workers 运行，驱动实时 SEO 评分、安全 Markdown 净化与修订 Diff（内部独立版本管理，当前 `2.7.0`）
- **数据洞察** — 浏览量、14 日趋势、热门 Top 10 与发文热力节律；Cloudflare 部署额外解锁 Analytics Engine 维度分析（UV / 来源 / 浏览器 / 系统 / 语言）

### ⚡ 性能与边缘架构
- **边缘原生** — Cloudflare Workers + Hono 5，零冷启动、全球 Anycast 低延迟响应
- **存储适配** — 数据库以 **Cloudflare D1** 为一等公民（新功能开发与生产验证主路径），**Turso / PostgreSQL** 处于维护态（Schema 与接口同步义务不变）；对象存储支持 **R2 / S3 兼容 / imgbed 图床**
- **轻量交付** — 生产构建关闭 source map、裁剪冗余字体格式并自动拆包，结合 PWA 与边缘缓存保障首屏速度

### 🛡️ 安全与隐私合规
- **认证与网络边界** — 恒时口令比较（`secretEquals`）、HSTS / CSP / CORS 动态反射响应头、HTTPS-only 内网段 SSRF 拦截、全量参数化 Drizzle SQL
- **隐私优先** — Cookie 同意横幅、第三方脚本门控加载、`/privacy` 一键「重置 Cookie 偏好」、评论接口剥离 `authorEmail`、管理端 GDPR 数据导出与删除
- **多端备份** — 支持 JSON / R2-S3 / WebDAV 备份与恢复
- **全链路自动安全门禁** — Push Boundaries 白/黑名单守卫、GitHub Secret Scanning + Push Protection、Gitleaks 全历史扫描、ESLint Security Scan、CodeQL（JS/TS + Actions）与 CodeRabbit 路径化代码审查

---

## 架构概览

```text
        ┌──────────────────────────────────────────┐
        │            Cloudflare Edge               │
        │       (300+ PoPs · global anycast)       │
        └────────────────────┬─────────────────────┘
                             │
        ┌────────────────────┼──────────────────────┐
        ▼                    ▼                      ▼
┌──────────────────┐  /api/* ┌──────────────────┐  ┌──────────────┐
│  Cloudflare      │ ──────▶ │  Cloudflare      │  │ Cloudflare   │
│  Pages           │ 反向代理│  Workers         │  │ R2 / S3 /    │
│  React 19 SPA    │         │  Hono 5 Router   │  │ imgbed       │
│  + PWA           │         │  Auth · Admin    │  │ 媒体 / 备份  │
│  Pages Functions │         │  Storage Factory │  └──────────────┘
│  (爬虫预渲染/安全头)│       │  D1 / Turso / PG │
└──────────────────┘         └──────────────────┘
```

### 请求与数据流

| 层级 | 模块 | 关键路径 |
|------|------|---------|
| 边缘网络 | Cloudflare 全球 Anycast | 自动 TLS · DDoS 防护 · 边缘缓存 |
| 前端与代理 | React 19 SPA + Pages Functions | `client/src` · `client/functions` |
| 后端 API | Hono 5 Workers + Storage Factory | `server/src/index.ts` · `server/src/storage` |
| 共享核心包 | `@monolith/seo-core` | `packages/seo-core/src` |
| 持久层 | D1 / Turso / PostgreSQL · R2 / S3 / imgbed | `server/src/storage/db` · `server/src/storage/object` |

### 核心设计原则

- **适配器模式** — `IDatabase` / `IObjectStorage` 统一接口，切换后端零侵入（Cloudflare D1 为唯一一等公民；Turso / PostgreSQL 保持接口与 Schema 维护同步）
- **图床模式（imgbed）边界** — 切换到 imgbed 前须先在「媒体资产」完成存量与外链转存：imgbed 不提供 `/cdn/:key` 读路径，未转存的旧 `/cdn/uploads/…` 引用会返回 404；对象存储备份仅支持 R2 / S3
- **配置分层** — 行为配置进 D1 `settings`（控制台管理）；Workers Secrets 只放凭据与基础设施拓扑
- **同源反向代理** — Pages Functions 将 `/api/*` 与 `/cdn/*` 同源代理至 Workers，规避跨域 Cookie 限制并统一安全响应头
- **参数化 ORM 与显式迁移** — Drizzle ORM 全程参数化 SQL，`server/src/migrations/` 正式迁移配合 `reconcile-d1-schema.mjs` 保证远程库幂等对齐

> 详细架构与设计决策参阅 [**Wiki · 架构概览**](https://github.com/one-ea/Monolith/wiki/Architecture)。

---

## 快速开始

### 环境要求

- Node.js `>= 22.19.0`（以 `.nvmrc` 为准）
- npm（仓库使用 npm workspaces，以 `package-lock.json` 为唯一锁文件）
- Cloudflare 账户（部署到 Cloudflare 时需要）

### 本地运行

```bash
git clone https://github.com/one-ea/Monolith.git && cd Monolith
nvm install && nvm use     # 读取 .nvmrc 切换至 Node 22
npm ci
npm run doctor:local

# 初始化本地 D1 数据库并启动前后端开发服务器
npm run db:migrate:local
npm run db:reconcile:local
npm run dev
```

> 完整环境准备、本地密钥（`.dev.vars`）与初始化说明参阅 [**Wiki · 快速开始**](https://github.com/one-ea/Monolith/wiki/Quick-Start)。

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 同时启动前端（`:5173`）与 Workers（`:8787`）开发服务器 |
| `npm run check:boundaries` | 校验推送目录白/黑名单与锁文件合规性 |
| `npm run check` | 执行全工作区 TypeScript 类型检查（含 `client/functions` 与 `seo-core`） |
| `npm run lint` | 执行全工作区 ESLint 检查（`--max-warnings 0`） |
| `npm test` | 运行 Vitest 全量单测与回归测试套件 |
| `npm run build` | 构建前端生产产物 |
| `npm run db:migrate:local` | 执行本地 D1 迁移 |
| `npm run db:reconcile:local` | 幂等对齐本地 D1 Schema |
| `npm run deploy:cloudflare` | 本机执行完整 Cloudflare 部署链路（支持 `--branch main\|dev --keep-secrets`） |

---

## 部署到 Cloudflare

Monolith 提供 **GitHub Actions 双环境自动发布线** 与 **本机 CLI 一键部署** 两条生产验证路径：

| 方案 | 状态 | 适用场景 |
|------|------|---------|
| GitHub Actions `Cloudflare Deploy`（自动双环境） | ✅ 生产验证 | `dev` 推送自动部署隔离预览站（`monolith-server-dev` + `monolith-db-dev` → `dev.monolith-client.pages.dev`）；`main` 推送自动部署生产站（全程不覆盖生产 Secret，附严格健康检查） |
| 本机 CLI `npm run deploy:cloudflare -- --branch main --keep-secrets` | ✅ 生产验证 | 本机直连应急发布或首次初始化部署（传 `--branch dev` 自动隔离至 `dev` 预览环境） |
| 分步部署链路 | ✅ 生产验证 | 高级排错或单步重发 |

首次从本机部署前先登录 Wrangler：

```bash
npx wrangler login
npm run deploy:cloudflare -- --branch main --keep-secrets
```

- `CLOUDFLARE_ACCOUNT_ID` 不硬编码在仓库内，脚本按「环境变量 → `wrangler whoami --json` 单账户 → 明确报错」解析。
- `--skip-migrate` 仅跳过远程迁移，Schema reconcile 仍会执行；需要完全跳过数据库操作时同时传 `--skip-migrate --skip-reconcile`。
- 内容访问锁使用 `HttpOnly` Cookie（`Path=/api`），依赖同源 `/api` 代理；请保持 Pages Functions 同源代理部署，勿将 `VITE_API_URL` 指向跨域 Worker。

---

## 文档与治理导航

| 入口 | 内容 |
|------|------|
| [Wiki · 部署指南](https://github.com/one-ea/Monolith/wiki/Deployment) | 完整部署手册（双环境 CI、密钥清单、分步链路与排错） |
| [Wiki · 控制台配置](https://github.com/one-ea/Monolith/wiki/Console-Settings) | 控制台全量配置项与 Secret 边界总览 |
| [Wiki · 架构概览](https://github.com/one-ea/Monolith/wiki/Architecture) | 系统分层、存储适配与安全架构说明 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 分支流向、提交规范、三适配器约束与 PR 门禁清单 |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | 社区行为准则（Contributor Covenant v2.1） |
| [SECURITY.md](./SECURITY.md) | 支持版本、私密漏洞披露流程与安全架构说明 |
| [PRIVACY.md](./PRIVACY.md) | 数据收集范围、Cookie 同意机制与 GDPR 删除通道 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本演进记录（由 `release-please` 自动维护） |
| [LICENSE](./LICENSE) | GNU General Public License v3.0 开源协议 |

---

## 贡献指南

欢迎提交 Bug 报告、功能建议、文档改进或 Pull Request！

1. 先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。
2. 基于 `dev` 分支创建特性分支，日常 PR 默认提向 `dev`（通过自动预览与 CI 门禁后再合入 `main`）。
3. 提交前在本地运行 `npm run check:boundaries`、`npm run check`、`npm run lint`、`npm test` 与 `npm run build`。
4. 确认未包含真实密钥、`.env`、`.dev.vars`、本机 AI/IDE 上下文或非 npm 锁文件。

Bug 反馈与功能建议请使用标准化 [Issue 表单](https://github.com/one-ea/Monolith/issues/new/choose)；日常问答与交流欢迎前往 [GitHub Discussions](https://github.com/one-ea/Monolith/discussions)。

---

## License

自 **`v3.0.0`** 版本起，Monolith 采用 **[GNU General Public License v3.0 (GPL-3.0-only)](./LICENSE)** 开源发布。

- 你可以自由地使用、学习、修改与分发 Monolith；如果你公开发布基于本项目的修改版本或衍生作品，请同样在 GPL-3.0 协议下开放对应的完整源代码，让开源生态持续反哺社区。
- **历史版本说明**：`v2.13.0` 及之前的已发布历史版本继续沿用其发布时附带的原始 MIT 许可证条款。

<div align="center">

<br />

<sub>Built for writers. Tuned for the edge. Free as in freedom. ✦</sub>

</div>
