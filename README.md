<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/monolith-lockup.svg" />
  <source media="(prefers-color-scheme: light)" srcset="client/public/monolith-lockup-light.svg" />
  <img src="client/public/monolith-lockup.svg" width="480" alt="Monolith — Edge-Native Blog" />
</picture>

<h3>一套真正属于你的边缘原生博客</h3>

<p><em>裂光石碑视觉语言 · GitHub Primer 语义令牌 · Cloudflare 边缘计算 · 控制台全站管控</em></p>

<p>
  <a href="https://monolith-client.pages.dev"><strong>访问在线演示 ↗</strong></a>
  ·
  <a href="https://github.com/one-ea/Monolith/wiki">阅读 Wiki</a>
  ·
  <a href="https://github.com/one-ea/Monolith/discussions">社区讨论</a>
  ·
  <a href="https://github.com/one-ea/Monolith/issues/new/choose">提交反馈</a>
</p>

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-0969da?style=flat-square)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/one-ea/Monolith?style=flat-square&color=22c55e)](https://github.com/one-ea/Monolith/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/one-ea/Monolith/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/codeql.yml?branch=main&label=CodeQL&style=flat-square)](https://github.com/one-ea/Monolith/actions/workflows/codeql.yml)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Hono](https://img.shields.io/badge/Hono_5-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

<br />

[**📚 Wiki 文档**](https://github.com/one-ea/Monolith/wiki) · [**☁️ 在线预览**](https://monolith-client.pages.dev) · [**💬 讨论**](https://github.com/one-ea/Monolith/discussions) · [**🐛 反馈**](https://github.com/one-ea/Monolith/issues) · [**🛡️ 安全**](./SECURITY.md) · [**🔒 隐私**](./PRIVACY.md) · [**🤝 准则**](./CODE_OF_CONDUCT.md)

<br />

<img src="client/public/og-default.png" width="760" alt="Monolith V3 — Edge-Native Blog & Stele Reading Mode" />

</div>

---

## Monolith 是什么？

Monolith 是一个面向独立创作者与技术写作者的边缘原生全栈博客系统：前端以 React 19 运行在 Cloudflare Pages，后端 API 以 Hono 5 运行在 Cloudflare Workers，数据库与媒体通过统一存储适配器按需接入。步入 **V3** 阶段后，项目具备完整的自动化安全门禁、`dev` 预览 → `main` 生产双环境自动发布线，并切换为 **GNU GPL-3.0** 开源协议。

设计哲学：**内容优先 · 边缘原生 · 沉浸式石碑阅读 · 一切皆可控制台配置**。

---

## 核心特性

| 维度 | 亮点能力 |
|------|---------|
| ✍️ **写作与内容** | Monaco Markdown 编辑器（GFM / KaTeX 懒加载 / highlight.js / 剪贴板图片直传 / 定时发布）、分类/标签/专栏系列（`/docs/:series`）、草稿箱、软删除回收站、修订历史对比（`@monolith/seo-core`）、6 平台导入（WordPress / Ghost / Hexo / Hugo / Jekyll / Halo） |
| 🎨 **阅读与主题** | `data-mode`（亮/暗双模式，读者本机可切换）× `data-theme`（`classic` / `apple` / `pixel` 三预设），首屏 Cookie 防闪烁，全站 WCAG AA 对比度；按 **`R`** 键进入**石碑沉浸阅读模式（Stele Mode）**，配套自动 TOC 追踪与中文阅读时长估算；按 **`Ctrl+K` / `⌘K`** 唤起全局全文搜索与命令面板 |
| 🎛️ **控制台管控** | 全部行为配置写入 D1 `settings` 键值表（设置读取短缓存 `15s`；公开 GET API 响应头 `max-age=15, s-maxage=60, stale-while-revalidate=30`），涵盖站点身份、主题外观、安全防护（Turnstile / 会话时长 / 限速）、访问密码锁、片段化外部注入、SEO 优化、通知集成与 AE 统计 |
| 🔍 **SEO / GEO / 洞察** | Pages Functions 识别搜索引擎与 AI 爬虫并输出净化 HTML（带 `Vary: User-Agent`），原生提供 `sitemap.xml`、`robots.txt`、全文 `rss.xml`、`/llms.txt`、`/llms-full.txt`、`/posts/:slug.md`、JSON-LD 与 OG 分享卡；内置 D1 统计与 Cloudflare Analytics Engine 增强仪表板 |
| ⚡ **边缘与存储** | Cloudflare Workers + Hono 5 全球 Anycast 低延迟响应；数据库以 **D1** 为一等公民（**Turso / PostgreSQL** 保持 Schema 与接口维护同步）；对象存储支持 **R2 / S3 兼容 / imgbed 图床**；PWA 离线可用，`sourcemap: false` |
| 🛡️ **安全与隐私** | 恒时口令比较（`secretEquals`）、PBKDF2 + 域分离 HMAC `HttpOnly` 访问锁凭证、统一出站 SSRF 防护（`outbound-url.ts`：WebDAV / 图片转存 / Webhook 全覆盖，含 IPv4-mapped IPv6 十六进制归一化）、全量参数化 Drizzle SQL、本地首字母评论头像（零第三方外链）、`/privacy` 一键「重置 Cookie 偏好」与 GDPR 管理面板 |

### 全链路自动化安全门禁

仓库 `main` 与 `dev` 分支均启用严格 **9 项必检**：`Push Boundaries`（白/黑名单与锁文件合规）、`Gitleaks`（全历史密钥与连接串扫描）、`Lint`（ESLint `--max-warnings 0`）、`Typecheck`（`client` + `functions` + `server` + `seo-core`）、`Test`（Vitest）、`Build`、`ESLint 安全扫描`、`CodeQL (javascript-typescript)` 与 `CodeQL (actions)`；全部工作流 `uses:` 均固定完整 commit SHA，仓库默认 Workflow 权限为 `read`。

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
┌───────────────────┐ /api/* ┌──────────────────┐  ┌──────────────┐
│  Cloudflare Pages │ ─────▶ │  Cloudflare      │  │ Cloudflare   │
│  React 19 SPA     │反向代理│  Workers         │  │ R2 / S3 /    │
│  + PWA            │        │  Hono 5 Router   │  │ imgbed       │
│  Pages Functions  │        │  Auth · Admin    │  │ 媒体 / 备份  │
│ (爬虫预渲染/安全头)│        │  Storage Factory │  └──────────────┘
└───────────────────┘        │  D1 / Turso / PG │
                             └──────────────────┘
```

| 层级 | 目录 | 职责 |
|------|------|------|
| 前端与边缘代理 | `client/src` · `client/functions` | React 19 SPA、PWA、同源 `/api/*` `/cdn/*` 代理与爬虫预渲染 |
| 后端 API | `server/src` | Hono 5 路由、鉴权、访问锁、定时发布 Cron、SSRF 防护与存储工厂 |
| 共享核心包 | `packages/seo-core` | 零 DOM/Node 依赖纯函数库（SEO 评分、Markdown 净化、RSS、修订 Diff；内部独立版本 `2.7.0`） |
| 持久层 | `server/src/db` · `server/src/migrations` · `server/src/storage` | Drizzle 参数化 Schema（D1 / Turso / PG）、`0001`–`0016` 迁移与 R2 / S3 / imgbed 适配器 |
| 运维脚本 | `scripts/` | 部署链路、D1 Schema 对齐与迁移修复、推送边界与品牌资源校验 |

> **imgbed 图床边界**：切换到 imgbed 前须先在「媒体资产」完成存量与外链转存（imgbed 不提供 `/cdn/:key` 读路径）；对象存储备份仅支持 R2 / S3。完整架构说明请参阅 [**Wiki · 架构概览**](https://github.com/one-ea/Monolith/wiki/Architecture)。

---

## 快速开始

### 环境要求

- **Node.js `>= 22.19.0`**（以 `.nvmrc` 为准）
- **npm**（根仓库使用 npm workspaces，以 `package-lock.json` 为唯一锁文件；请勿在根目录裸跑 `npm install`）
- **Cloudflare 账户**（部署到 Cloudflare 时需要）

### 本地运行

```bash
git clone https://github.com/one-ea/Monolith.git && cd Monolith
nvm install && nvm use     # 读取 .nvmrc 切换至 Node 22
npm ci
npm run doctor:local

# 在 server/.dev.vars 配置本地密钥后初始化 D1 并启动
npm run db:migrate:local
npm run db:reconcile:local
npm run dev                # 前端 :5173 · 后端 :8787
```

> 完整配置与排错见 [**Wiki · 快速开始**](https://github.com/one-ea/Monolith/wiki/Quick-Start)。

### 常用命令

| 命令 | 用途 |
|------|------|
| `npm run dev` | 同时启动前端（`:5173`）与 Workers（`:8787`）开发服务器 |
| `npm run check:boundaries` | 校验推送目录白/黑名单与锁文件合规性 |
| `npm run check` | 全工作区 TypeScript 检查（含 `client/functions` 与 `seo-core`） |
| `npm run lint` | 全工作区 ESLint 检查（`--max-warnings 0`） |
| `npm test` | 运行 Vitest 全量单测与回归测试套件 |
| `npm run build` | 构建前端生产产物（含 PWA Service Worker） |
| `npm run db:migrate:local` | 应用本地 D1 迁移 |
| `npm run db:reconcile:local` | 幂等对齐本地 D1 Schema |
| `node scripts/check-brand-assets.mjs` | 校验全部 SVG / PNG 品牌资源尺寸与色彩令牌 |
| `npm run deploy:cloudflare -- --branch dev\|main --keep-secrets` | 本机执行隔离预览或生产部署（不覆盖业务 Secret） |

---

## 部署到 Cloudflare

| 方案 | 状态 | 说明 |
|------|------|------|
| GitHub Actions `Cloudflare Deploy`（自动双环境） | ✅ 生产验证 | `dev` 推送自动部署隔离预览站（`monolith-server-dev` + `monolith-db-dev` → `dev.monolith-client.pages.dev`）；`main` 推送自动部署生产站（不覆盖 Secret，附全套健康探测） |
| 本机 CLI `npm run deploy:cloudflare -- --branch main --keep-secrets` | ✅ 生产验证 | 本机直连应急发布或首次初始化部署（`--branch dev` 自动隔离至 `dev` 环境） |
| 手动分步 Wrangler 链路 | ✅ 生产验证 | 高级排错或单步重发 |

> 访问锁依赖同源 `/api` `HttpOnly` Cookie，请保持 Pages Functions 同源代理部署。详细步骤请参阅 [**Wiki · 部署指南**](https://github.com/one-ea/Monolith/wiki/Deployment)。

---

## 品牌标识

V3 启用全新 **「裂光石碑（Split Monolith）」** 视觉标识——对称斜切石碑中央嵌入边缘蓝（`#4493f8` / `#0969da`）垂直光缝，寓意**石碑阅读 · 边缘计算 · 内容与代码的中轴**。

<div align="center">
  <table>
    <tr>
      <td align="center"><img src="client/public/monolith-logo.svg" width="84" alt="Monolith dark logo" /><br /><sub>深色主标</sub></td>
      <td align="center"><img src="client/public/monolith-logo-light.svg" width="84" alt="Monolith light logo" /><br /><sub>浅色主标</sub></td>
      <td align="center"><img src="client/public/icon-512-maskable.png" width="84" alt="Monolith maskable icon" /><br /><sub>PWA Maskable</sub></td>
    </tr>
  </table>
</div>

全部 SVG 源文件与多尺寸 PNG 位于 `client/public/`，运行 `node scripts/check-brand-assets.mjs` 可校验完整性与尺寸。

---

## 文档与治理导航

| 入口 | 内容 |
|------|------|
| [Wiki · 首页](https://github.com/one-ea/Monolith/wiki) | 完整用户与开发者手册 |
| [Wiki · 快速开始](https://github.com/one-ea/Monolith/wiki/Quick-Start) | Node 22、`npm ci`、`.dev.vars` 与本地 D1 初始化 |
| [Wiki · 部署指南](https://github.com/one-ea/Monolith/wiki/Deployment) | 双环境 CI、Secret 清单、分步链路与排错 |
| [Wiki · 控制台配置](https://github.com/one-ea/Monolith/wiki/Console-Settings) | 全站可配置项、注入片段与 Secret 边界 |
| [Wiki · 存储适配器](https://github.com/one-ea/Monolith/wiki/Storage-Adapters) | D1 / Turso / PostgreSQL 与 R2 / S3 / imgbed 切换 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 分支流向、Conventional Commits 与提 PR 清单 |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | 社区行为准则（Contributor Covenant v2.1） |
| [SECURITY.md](./SECURITY.md) | 支持版本、私密漏洞披露流程与安全边界 |
| [PRIVACY.md](./PRIVACY.md) | Cookie / `localStorage` 清单、第一方统计与第三方门控说明 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本演进记录（由 `release-please` 自动维护） |
| [LICENSE](./LICENSE) | GNU General Public License v3.0 开源协议 |

---

## 贡献与开源协议

欢迎通过 [Issue 表单](https://github.com/one-ea/Monolith/issues/new/choose) 报告缺陷或提出建议，或在 [GitHub Discussions](https://github.com/one-ea/Monolith/discussions) 交流部署与使用经验。提交 PR 前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。

自 **`v3.0.0`** 版本起，Monolith 采用 **[GNU General Public License v3.0 (GPL-3.0-only)](./LICENSE)** 开源发布。

- 你可以自由地使用、学习、修改与分发 Monolith；若公开发布衍生或修改版本，请同样在 GPL-3.0 协议下开放完整源代码。
- **历史版本说明**：`v2.13.0` 及之前的已发布版本继续沿用发布时附带的原始 MIT 许可证条款。

<div align="center">

<br />

<sub>Built for writers. Tuned for the edge. Free as in freedom. ✦</sub>

</div>
