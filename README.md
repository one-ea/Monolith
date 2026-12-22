<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/monolith-lockup.svg" />
  <source media="(prefers-color-scheme: light)" srcset="client/public/monolith-lockup-light.svg" />
  <img src="client/public/monolith-lockup.svg" width="520" alt="Monolith — Built for writers. Tuned for the edge." />
</picture>

<br />

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-141314?style=flat-square&labelColor=1c1b1c)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/one-ea/Monolith?style=flat-square&color=22c55e&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/ci.yml?branch=main&label=CI&style=flat-square&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/codeql.yml?branch=main&label=CodeQL&style=flat-square&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/actions/workflows/codeql.yml)
[![Cloudflare](https://img.shields.io/badge/Edge-Cloudflare_Workers-141314?style=flat-square&labelColor=1c1b1c)](https://workers.cloudflare.com/)
[![React 19](https://img.shields.io/badge/UI-React_19-141314?style=flat-square&labelColor=1c1b1c)](https://react.dev/)
[![Hono 5](https://img.shields.io/badge/API-Hono_5-141314?style=flat-square&labelColor=1c1b1c)](https://hono.dev/)

<br />

[**在线演示 ↗**](https://monolith-client.pages.dev) · [**Wiki 文档**](https://github.com/one-ea/Monolith/wiki) · [**社区讨论**](https://github.com/one-ea/Monolith/discussions) · [**提交反馈**](https://github.com/one-ea/Monolith/issues/new/choose) · [**安全策略**](./SECURITY.md) · [**隐私政策**](./PRIVACY.md) · [**行为准则**](./CODE_OF_CONDUCT.md)

<br />

<img src="client/public/og-default.png" width="800" alt="Monolith V3 — Built for writers. Tuned for the edge." />

</div>

---

**Monolith** 是一个面向独立创作者与技术写作者的边缘原生全栈博客系统。前端以 **React 19** 运行于 Cloudflare Pages，API 以 **Hono 5** 运行于 Cloudflare Workers，数据与媒体通过统一适配器按需接入。步入 **V3** 阶段后，项目具备 9 项自动化必检门禁、`dev` 预览 → `main` 生产双环境自动发布线，并切换为 **GNU GPL-3.0** 开源协议。

---

## `01 //` CORE ARCHITECTURE

| 层级 | 技术栈 | 关键路径与职责 |
|------|--------|---------------|
| **Runtime & Hosting** | Cloudflare Workers · Pages | 300+ PoPs 全球 Anycast、同源 `/api/*` `/cdn/*` 代理与安全头 |
| **Frontend Framework** | React 19 · Vite 8 · Tailwind 4 · Wouter | SPA、PWA 离线可用、`data-mode` × `data-theme` 双轴主题、`sourcemap: false` |
| **Edge API Router** | Hono 5 · TypeScript | 鉴权、访问锁、速率限制、定时发布 Cron、统一出站 SSRF 防护 |
| **Crawler & SEO Core** | Pages Functions · `@monolith/seo-core` | 爬虫正文预渲染（`Vary: User-Agent`）、全文 RSS、`sitemap.xml`、`llms.txt`、修订 Diff（独立内部版本 `2.7.0`） |
| **Persistence & Media** | Drizzle ORM · D1 / Turso / PG · R2 / S3 / imgbed | **D1** 为唯一一等公民（Turso / PG 保持 Schema 与接口维护同步）；R2 出流量免费 |

```text
          Cloudflare Edge (300+ PoPs · global anycast)
                               │
        ┌──────────────────────┼──────────────────────┐
        ▼                      ▼                      ▼
  Cloudflare Pages       Cloudflare Workers      Object Storage
  React 19 + PWA   /api  Hono 5 + Auth           R2 / S3 / imgbed
  Pages Functions  ───▶  Storage Factory         uploads/* · backups/*
  (预渲染 / 安全头)       D1 / Turso / PG
```

> **imgbed 图床边界**：切换至 imgbed 前须先在「媒体资产」完成存量与外链转存（imgbed 不提供 `/cdn/:key` 读路径）；对象存储备份仅支持 R2 / S3。详细架构请参阅 [**Wiki · 架构概览**](https://github.com/one-ea/Monolith/wiki/Architecture)。

---

## `02 //` KEY FEATURES

| 模块 | 能力 |
|------|------|
| **Stele Mode（石碑阅读模式）** | 文章页按 **`R`** 键切入无干扰排版画布（白昼 / 羊皮纸 / 深渊 / 系统），配套自动 TOC 追踪与中文阅读时长估算 |
| **`Ctrl+K` / `⌘K` 全局检索与命令** | 边缘全文检索（匹配标题/摘要/正文/分类/标签并带高亮摘要），输入 `/` 切换命令模式（跳转、换肤、随机文章） |
| **双轴主题与设计系统** | `data-mode`（亮/暗，读者本机可切换）× `data-theme`（`classic` / `apple` / `pixel`），首屏 Cookie 防闪烁，全站 WCAG AA 对比度 |
| **写作与内容管理** | Monaco Markdown 编辑器（GFM / KaTeX 懒加载 / highlight.js / 剪贴板图片直传 / 定时发布）、系列专栏（`/docs/:series`）、修订历史对比、6 平台导入（WordPress / Ghost / Hexo / Hugo / Jekyll / Halo） |
| **控制台全站管控** | 行为配置全量入 D1 `settings` 键值表（设置读取短缓存 `15s`；公开 GET API `max-age=15, s-maxage=60, stale-while-revalidate=30`），无需重部署即可调整主题、Turnstile、会话时长、限速、注入片段、SEO 与 AE 统计 |
| **Crawler Prerender & GEO** | 识别搜索引擎与 AI 爬虫并输出净化 HTML，原生提供 `robots.txt`、`sitemap.xml`、全文 `rss.xml`、`/llms.txt`、`/llms-full.txt` 与 `/posts/:slug.md` |
| **Privacy-first & 安全** | 恒时口令比较（`secretEquals`）、PBKDF2 + 域分离 HMAC `HttpOnly` 访问锁凭证、统一出站 SSRF 守卫（`outbound-url.ts` 覆盖 WebDAV / 图片转存 / Webhook，修复 IPv4-mapped IPv6 十六进制归一化）、本地首字母评论头像（零第三方外链）、`/privacy` 一键重置 Cookie 偏好 |

### 安全门禁（`main` & `dev` 9 项必检）

`Push Boundaries` · `Gitleaks` · `Lint`（`--max-warnings 0`）· `Typecheck`（含 `client/functions` 与 `seo-core`）· `Test`（Vitest）· `Build` · `ESLint 安全扫描` · `CodeQL (javascript-typescript)` · `CodeQL (actions)`；全部工作流 `uses:` 固定完整 commit SHA，仓库默认 Workflow 权限为 `read`。

---

## `03 //` QUICK START

环境要求：**Node.js `>= 22.19.0`**（见 `.nvmrc`）、**npm**（根仓库以 `package-lock.json` 为唯一锁文件，请勿在根目录裸跑 `npm install`）。

```bash
git clone https://github.com/one-ea/Monolith.git && cd Monolith
nvm install && nvm use
npm ci
npm run doctor:local

# 在 server/.dev.vars 配置本地密钥后初始化 D1 并启动
npm run db:migrate:local
npm run db:reconcile:local
npm run dev                  # 前端 :5173 · 后端 :8787
```

| 常用命令 | 用途 |
|---------|------|
| `npm run check:boundaries` | 校验推送目录白/黑名单与锁文件合规性 |
| `npm run check` | 全工作区 TypeScript 检查（含 `client/functions` 与 `seo-core`） |
| `npm run lint` | 全工作区 ESLint（`--max-warnings 0`） |
| `npm test` | Vitest 全量单测与回归测试 |
| `npm run build` | 构建前端生产产物（含 PWA Service Worker） |
| `node scripts/check-brand-assets.mjs` | 校验全部 15 项品牌 SVG/PNG 尺寸与色彩令牌 |
| `npm run deploy:cloudflare -- --branch dev\|main --keep-secrets` | 本机部署预览或生产环境（不覆盖业务 Secret） |

---

## `04 //` CLOUDFLARE DEPLOY

| 发布方式 | 状态 | 说明 |
|---------|------|------|
| GitHub Actions `Cloudflare Deploy`（推荐） | 已验证 | `dev` 推送 → 隔离预览站（`monolith-server-dev` + `monolith-db-dev` → `dev.monolith-client.pages.dev`）；`main` 推送 → 生产站（不覆盖业务 Secret，附发布后健康探测） |
| 本机 CLI `npm run deploy:cloudflare` | 已验证 | 首次初始化或本机应急发布（传 `--branch dev\|main --keep-secrets`） |
| 手动分步 Wrangler 链路 | 已验证 | 高级排错或单步重发 |

> 访问锁依赖同源 `/api` `HttpOnly` Cookie，请保持 Pages Functions 同源代理部署。完整步骤请参阅 [**Wiki · 部署指南**](https://github.com/one-ea/Monolith/wiki/Deployment)。

---

## `05 //` IDENTITY & DOCUMENTATION

V3 采用 Stitch **`Celestial Editorial`** 建筑感三柱石碑标识（哑光曜石 `#141314` · 暖白 `#e5e2e2` · 退景灰 `#c8c5cd` · 极细边框 `#47464b`）。

<div align="center">
  <table>
    <tr>
      <td align="center"><img src="client/public/monolith-logo.svg" width="84" alt="Dark surface mark" /><br /><sub>DARK SURFACE</sub></td>
      <td align="center"><img src="client/public/monolith-logo-light.svg" width="84" alt="Light surface mark" /><br /><sub>LIGHT SURFACE</sub></td>
      <td align="center"><img src="client/public/monolith-logo-mono.svg" width="84" alt="Monochrome mark" /><br /><sub>MONOCHROME</sub></td>
      <td align="center"><img src="client/public/icon-512-maskable.png" width="84" alt="PWA maskable icon" /><br /><sub>PWA MASKABLE</sub></td>
    </tr>
  </table>
</div>

| 入口 | 说明 |
|------|------|
| [Wiki · 首页](https://github.com/one-ea/Monolith/wiki) | 快速开始、架构、存储适配器、控制台配置与 API 参考 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | `dev → main` 双环境流向、Conventional Commits 与 PR 清单 |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | 社区行为准则（Contributor Covenant v2.1） |
| [SECURITY.md](./SECURITY.md) | 支持版本、私密漏洞披露流程与安全边界 |
| [PRIVACY.md](./PRIVACY.md) | Cookie / `localStorage` 清单、第一方统计与第三方门控说明 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本演进记录（由 `release-please` 自动维护） |
| [LICENSE](./LICENSE) | GNU General Public License v3.0 开源协议 |

---

## LICENSE

自 **`v3.0.0`** 版本起，Monolith 采用 **[GNU General Public License v3.0 (`GPL-3.0-only`)](./LICENSE)** 开源发布。你可以自由地使用、学习、修改与分发 Monolith；若公开发布基于本项目的修改或衍生版本，请同样在 GPL-3.0 协议下开放完整源代码。`v2.13.0` 及之前的已发布历史版本继续沿用其发布时附带的原始 MIT 许可证条款。

<div align="center">

<br />

<sub>Built for writers. Tuned for the edge. Free as in freedom.</sub>

</div>
