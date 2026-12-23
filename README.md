<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./client/public/monolith-lockup.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./client/public/monolith-lockup-light.svg" />
  <img src="./client/public/monolith-lockup-light.svg" width="540" alt="Monolith — V3 · GPL-3.0" />
</picture>

<p><strong>面向独立创作者的边缘原生全栈博客</strong><br />Cloudflare Workers · Pages · D1 · R2 — 内容优先，控制台全站管控</p>

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-141314?style=flat-square&labelColor=47464b" alt="License: GPL-3.0" /></a>
  <a href="https://github.com/one-ea/Monolith/releases"><img src="https://img.shields.io/github/v/release/one-ea/Monolith?style=flat-square&color=22c55e&labelColor=1c1b1c" alt="Release" /></a>
  <a href="https://github.com/one-ea/Monolith/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/ci.yml?branch=main&label=CI&style=flat-square&labelColor=1c1b1c" alt="CI" /></a>
  <a href="https://github.com/one-ea/Monolith/actions/workflows/codeql.yml"><img src="https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/codeql.yml?branch=main&label=CodeQL&style=flat-square&labelColor=1c1b1c" alt="CodeQL" /></a>
  <a href="https://workers.cloudflare.com/"><img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white&labelColor=1c1b1c" alt="Cloudflare Workers" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=61DAFB&labelColor=1c1b1c" alt="React 19" /></a>
  <a href="https://hono.dev/"><img src="https://img.shields.io/badge/Hono_5-E36002?style=flat-square&logo=hono&logoColor=E36002&labelColor=1c1b1c" alt="Hono 5" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=3178C6&labelColor=1c1b1c" alt="TypeScript" /></a>
</p>

<p>
  <a href="https://monolith-client.pages.dev"><strong>在线演示 ↗</strong></a> ·
  <a href="https://github.com/one-ea/Monolith/wiki">文档 Wiki</a> ·
  <a href="./CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/one-ea/Monolith/discussions">社区讨论</a> ·
  <a href="https://github.com/one-ea/Monolith/issues/new/choose">提交反馈</a> ·
  <a href="./SECURITY.md">安全策略</a>
</p>

</div>

---

## 实机预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./.github/assets/preview-dark.png" alt="Monolith 暗色主题首页" />
      <br /><sub><b>暗色模式</b> · 网格首页 / 发文节律 / 精选卡片</sub>
    </td>
    <td width="50%" align="center">
      <img src="./.github/assets/preview-light.png" alt="Monolith 亮色主题首页" />
      <br /><sub><b>亮色模式</b> · 读者自由切换 / 首屏防闪烁</sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看文章阅读页与石碑阅读模式预览</summary>
<br />
<p align="center">
  <img src="./.github/assets/preview-post.png" width="88%" alt="Monolith 文章阅读页与目录" />
  <br /><sub><b>文章阅读页</b> · 按 <code>R</code> 键切入石碑阅读模式（Stele）/ 可折叠目录 / 元信息卡片</sub>
</p>
</details>

---

## 核心能力

<table>
  <tr>
    <td width="33.3%" valign="top">
      <h4>写作与内容</h4>
      <sub>
        Monaco Markdown 编辑器，支持 GFM、KaTeX 数学公式、代码高亮、拖拽上传与定时发布；内置分类、标签、专栏系列、回收站及修订历史对比（<code>@monolith/seo-core</code>）；互动支持审核制评论（零第三方头像外链）、留言板、友链与无登录 Reaction。
      </sub>
    </td>
    <td width="33.3%" valign="top">
      <h4>阅读与视觉</h4>
      <sub>
        亮/暗双模式 × <code>classic</code> / <code>apple</code> / <code>pixel</code> 三套视觉预设，控制台统管默认主题、前台支持读者独立切换与首屏 Cookie 防闪烁；内置 <code>R</code> 键石碑沉浸模式（Stele）、自动 TOC、<code>Ctrl+K / ⌘K</code> 全站搜索与命令面板、离线 PWA。
      </sub>
    </td>
    <td width="33.3%" valign="top">
      <h4>控制台全站管控</h4>
      <sub>
        行为配置全部存入 D1 <code>settings</code> 键值表，控制台保存后约 15 秒刷新，无需重新部署。支持主题外观、Turnstile 登录验证、访问锁、代码注入片段、SEO 诊断、Webhook / Resend 通知与 Analytics Engine 开关。
      </sub>
    </td>
  </tr>
  <tr>
    <td width="33.3%" valign="top">
      <h4>SEO / GEO 与洞察</h4>
      <sub>
        Pages Functions 自动识别搜索引擎与 AI 爬虫并输出净化后的正文 HTML（带 <code>Vary: User-Agent</code>）；内置全文 <code>rss.xml</code>、<code>sitemap.xml</code>、<code>robots.txt</code>、<code>llms.txt</code>、JSON-LD 与 OG 卡片；提供浏览趋势、发文热力及 Cloudflare AE 维度分析。
      </sub>
    </td>
    <td width="33.3%" valign="top">
      <h4>边缘与存储适配</h4>
      <sub>
        前端 React 19 + Vite 8 运行于 Cloudflare Pages，后端 Hono 5 运行于 Workers，零冷启动、全球 Anycast 响应。数据库以 <b>D1</b> 为一等公民（Turso / PostgreSQL 维护态）；对象存储支持 <b>R2 / S3 / imgbed 图床</b>。
      </sub>
    </td>
    <td width="33.3%" valign="top">
      <h4>安全与隐私边界</h4>
      <sub>
        <code>secretEquals</code> 恒时口令比较、PBKDF2 访问锁、HTTPS-only SSRF 拦截（含 IPv4-mapped IPv6）、全量参数化 Drizzle SQL；配备 HSTS、<code>nosniff</code>、<code>Referrer-Policy</code>、<code>Permissions-Policy</code> 与 <code>X-Frame-Options</code>；评论剥离邮箱，支持 Cookie 同意与 GDPR 导出/删除。
      </sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看控制台 7 大配置面与响应缓存说明</summary>
<br />

所有行为配置保存在 D1 `settings` 键值表，设置短缓存为 `15s`（公开 GET API 响应头：`max-age=15, s-maxage=60, stale-while-revalidate=30`）：

| 配置面 | 能力 |
| :--- | :--- |
| **安全防护** | 登录页 Cloudflare Turnstile 人机验证、JWT 会话时长（1 / 7 / 30 天）、登录 / 评论 / 友链 / 留言速率限制 |
| **主题外观** | 亮/暗模式与视觉预设（`classic` / `apple` / `pixel`）实时切换与预览 |
| **访问控制** | 文章 / 标签 / 分类 / 系列密码锁（PBKDF2 + `HttpOnly` Cookie）；列表 / 搜索 / RSS / sitemap 自动排除加密内容 |
| **发现与注入** | 片段化外部代码注入：位置 / 作用域 / 隐私同意策略独立控制，首屏缓存隔离可执行字段 |
| **SEO 与搜索优化** | `/admin/seo` 全站诊断、自定义 `robots.txt`（白名单校验）、`sitemap.xml` 归档与额外 URL、站点主域配置 |
| **通知与集成** | 多地址 Webhook（含 SSRF 校验与一键测试）、Resend 邮件收发、MCP 接口接入与 AI 辅助配置 |
| **访客统计（AE）** | D1 轻量统计与 Cloudflare Analytics Engine 增强采集开关、站点域名白名单 |

</details>

---

## 架构概览

```mermaid
flowchart LR
  Visitor["读者 / 搜索引擎 / AI 爬虫"] --> Edge["Cloudflare Edge<br/>Anycast · TLS · 缓存"]
  Edge --> Pages["Cloudflare Pages<br/>React 19 SPA + PWA<br/>Pages Functions (代理 / 预渲染)"]
  Pages -- "/api/* · /cdn/*" --> Workers["Cloudflare Workers<br/>Hono 5 API · Auth · Storage Factory"]
  Workers --> DB["D1 (主)<br/>Turso / PostgreSQL"]
  Workers --> OBJ["R2 / S3 / imgbed<br/>媒体资产与备份"]
  Pages -.-> Core["@monolith/seo-core<br/>纯函数 SEO · 净化 · Diff"]
  Workers -.-> Core
```

| 层级 | 目录 | 职责 |
| :--- | :--- | :--- |
| 前端与边缘函数 | `client/src` · `client/functions` | React 19 SPA、PWA、同源 `/api/*` `/cdn/*` 代理、爬虫预渲染与 HSTS |
| 后端 API | `server/src/index.ts` · `server/src/security` | Hono 5 路由、鉴权、访问锁、出站 SSRF 校验、通知与 MCP |
| 存储适配层 | `server/src/storage/db` · `server/src/storage/object` | 统一 `IDatabase` / `IObjectStorage` 接口与 Drizzle 参数化迁移 |
| 共享核心包 | `packages/seo-core/src` | 零依赖纯函数库（独立内部版本 `2.7.0`），跨浏览器与 Workers 复用 |
| 运维与测试 | `scripts/` · `server/test/` · `client/test/` | 部署、Schema 对齐、推送边界守卫与 Vitest 回归套件 |

> 切换 `imgbed` 图床前需先在后台「媒体资产」完成存量与外链转存（imgbed 不提供 `/cdn/:key` 读路径，对象存储备份仅支持 R2 / S3）；详细架构说明见 [Wiki · 架构概览](https://github.com/one-ea/Monolith/wiki/Architecture)。

---

## 快速开始

### 环境要求

- Node.js `>= 22.19.0`（以 `.nvmrc` 为准）
- npm（使用 npm workspaces，以 `package-lock.json` 为唯一锁文件）

### 本地运行

```bash
git clone https://github.com/one-ea/Monolith.git && cd Monolith
nvm install && nvm use   # 安装并切换至 .nvmrc 指定的 Node 22
npm ci
npm run doctor:local

npm run db:migrate:local
npm run db:reconcile:local
npm run dev                # 前端 :5173 + Workers :8787
```

<details>
<summary>展开查看常用开发与检查命令</summary>
<br />

| 命令 | 用途 |
| :--- | :--- |
| `npm run dev` | 同时启动前端（`:5173`）与 Workers（`:8787`） |
| `npm run check:boundaries` | 校验推送目录白/黑名单与锁文件合规性 |
| `npm run check` | 全工作区 TypeScript 类型检查（含 `client/functions` 与 `seo-core`） |
| `npm run lint` | 全工作区 ESLint 检查（`--max-warnings 0`） |
| `npm test` | 运行 Vitest 全量单测与回归测试 |
| `npm run build` | 构建前端生产产物 |
| `npm run db:migrate:local` | 执行本地 D1 迁移 |
| `npm run db:reconcile:local` | 幂等对齐本地 D1 Schema |
| `npm run deploy:cloudflare` | 本机执行完整 Cloudflare 部署链路 |

</details>

---

## 部署到 Cloudflare

仓库已建立 **`dev` 预览 → `main` 生产** 双环境自动发布线，同时也支持本机 CLI 直连发布：

| 方式 | 行为 |
| :--- | :--- |
| **GitHub Actions（推荐）** | 推送 `dev` 自动部署隔离预览站（`monolith-server-dev` + `monolith-db-dev` → `dev.monolith-client.pages.dev`）；推送 `main` 自动部署生产站，全程不覆盖业务 Secrets，附部署后健康检查 |
| **本机 CLI** | 先执行 `npx wrangler login`，再运行 `npm run deploy:cloudflare -- --branch main --keep-secrets`（传 `--branch dev` 可发布至预览环境） |

- `CLOUDFLARE_ACCOUNT_ID` 不硬编码于仓库，脚本按「环境变量 → `wrangler whoami --json` 单账户」自动解析。
- 跳过数据库操作需同时传入 `--skip-migrate --skip-reconcile`（单独 `--skip-migrate` 仍会执行 reconcile）。
- 访问锁依赖 `HttpOnly` Cookie（`Path=/api`），请保持 Pages Functions 同源代理，勿将 `VITE_API_URL` 指向跨域 Worker。

---

## 文档与治理

| 使用文档（Wiki） | 协作与规范 | 策略与版本 |
| :--- | :--- | :--- |
| [快速开始](https://github.com/one-ea/Monolith/wiki/Quick-Start) | [贡献指南](./CONTRIBUTING.md) | [安全策略](./SECURITY.md) |
| [部署指南](https://github.com/one-ea/Monolith/wiki/Deployment) | [行为准则](./CODE_OF_CONDUCT.md) | [隐私说明](./PRIVACY.md) |
| [控制台配置](https://github.com/one-ea/Monolith/wiki/Console-Settings) | [Issue 表单](https://github.com/one-ea/Monolith/issues/new/choose) | [变更日志](./CHANGELOG.md) |
| [架构概览](https://github.com/one-ea/Monolith/wiki/Architecture) | [社区讨论](https://github.com/one-ea/Monolith/discussions) | [GPL-3.0 协议](./LICENSE) |

---

## License

自 **`v3.0.0`** 起，Monolith 采用 **[GNU General Public License v3.0 (GPL-3.0-only)](./LICENSE)** 开源发布。你可以自由使用、学习、修改与分发本项目；公开发布修改版本或衍生作品时，须以 GPL-3.0 协议开放完整源代码。`v2.13.0` 及之前的历史版本沿用其发布时的原始 MIT 许可证。

<div align="center">

<br />

<sub>Built for writers. Tuned for the edge. Free as in freedom. ✦</sub>

</div>
