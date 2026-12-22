<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/monolith-lockup.svg" />
  <source media="(prefers-color-scheme: light)" srcset="client/public/monolith-lockup-light.svg" />
  <img src="client/public/monolith-lockup.svg" width="420" alt="Monolith" />
</picture>

<p><strong>跑在 Cloudflare 边缘网络上的个人博客</strong></p>

<p>
  <a href="https://monolith-client.pages.dev">在线演示</a>
  ·
  <a href="https://github.com/one-ea/Monolith/wiki">Wiki 文档</a>
  ·
  <a href="#快速开始">快速开始</a>
  ·
  <a href="https://github.com/one-ea/Monolith/discussions">讨论</a>
  ·
  <a href="https://github.com/one-ea/Monolith/issues/new/choose">反馈</a>
</p>

[![License](https://img.shields.io/badge/License-GPL--3.0-141314?style=flat-square&labelColor=1c1b1c)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/one-ea/Monolith?style=flat-square&color=1f6feb&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/ci.yml?branch=main&label=CI&style=flat-square&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/one-ea/Monolith/codeql.yml?branch=main&label=CodeQL&style=flat-square&labelColor=1c1b1c)](https://github.com/one-ea/Monolith/actions/workflows/codeql.yml)

</div>

<br />

Monolith 是一套前后端分离、部署在 Cloudflare 免费额度即可稳定运行的个人博客。前端使用 React 19 + Vite，后端使用 Hono 5 Workers，数据与媒体默认落盘在 D1 和 R2，日常配置全部收在后台控制台里，不需要为了改一行设置重新部署。

---

## 核心特性

- **专注阅读体验** — 内置亮/暗双模式和三套主题（`classic` / `apple` / `pixel`），读者可独立切换明暗；文章页按 `R` 进入石碑沉浸模式，按 `Ctrl+K` / `⌘K` 打开全文搜索与命令面板。
- **顺手的写作后台** — Monaco Markdown 编辑器支持 GFM、KaTeX 公式、代码高亮、图片粘贴直传、定时发布、修订对比和专栏系列，也能从 WordPress、Ghost、Hexo、Hugo、Jekyll、Halo 导入旧文章。
- **控制台全站配置** — 站点信息、主题外观、Turnstile 人机验证、会话时长、访问限速、密码锁、第三方脚本片段和 SEO 选项都在 `/admin` 里实时调整。
- **对搜索引擎和 AI 友好** — Pages Functions 自动为爬虫输出净化后的正文 HTML，同时内置全文 RSS、`sitemap.xml`、`robots.txt`、`llms.txt` 与 `/posts/:slug.md`。
- **可替换存储层** — 默认推荐 Cloudflare D1 + R2（零运维、出流量免费）；数据库也保持对 Turso / PostgreSQL 的维护同步，对象存储支持 S3 兼容和 imgbed 图床。
- **克制、重隐私** — 评论头像在本地生成不发外链请求，公开接口不泄露邮箱，支持 Cookie 同意门控与 `/privacy` 偏好重置，并提供 JSON / R2-S3 / WebDAV 备份。

---

## 架构

```text
                Cloudflare Edge (Workers · Pages · Anycast)
                                    │
        ┌───────────────────────────┼───────────────────────────┐
        ▼                           ▼                           ▼
  Pages + Functions              Workers                  Object Storage
  React 19 · PWA    /api/*      Hono 5 API                R2 / S3 / imgbed
  爬虫预渲染 / 同源代理 ───────▶  D1 (主) / Turso / PG      媒体资源 / 备份
```

`Pages Functions` 把 `/api/*` 和 `/cdn/*` 代理到同源域名下，让文章密码锁的 `HttpOnly` Cookie 正常生效，也省去跨域配置的麻烦。切换到 imgbed 图床前需先在后台完成存量图片转存，且备份仅支持 R2 / S3。

---

## 快速开始

需要 **Node.js `>= 22.19.0`**（以 `.nvmrc` 为准）。仓库使用 npm workspaces，安装依赖请用 `npm ci`。

```bash
git clone https://github.com/one-ea/Monolith.git && cd Monolith
nvm install && nvm use
npm ci
npm run doctor:local

# 在 server/.dev.vars 填入 ADMIN_PASSWORD、JWT_SECRET、REACTION_SALT 后运行
npm run db:migrate:local
npm run db:reconcile:local
npm run dev
```

启动后访问 `http://localhost:5173` 查看前台，`http://localhost:5173/admin/login` 进入后台。完整配置说明和常见排错见 [Wiki · 快速开始](https://github.com/one-ea/Monolith/wiki/Quick-Start)。

### 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 同时启动前端（`:5173`）与 Workers（`:8787`） |
| `npm run check` | 全工作区类型检查（含 Pages Functions 与 `seo-core`） |
| `npm run lint` | 全工作区 ESLint 检查 |
| `npm test` | 运行 Vitest 测试套件 |
| `npm run build` | 构建前端生产产物 |

---

## 部署

| 方式 | 说明 |
|------|------|
| **GitHub Actions 自动双环境** | 推送到 `dev` 自动部署隔离预览站 `dev.monolith-client.pages.dev`；推送到 `main` 自动部署生产站，全程不覆盖已配置的业务密钥 |
| **本机 CLI 一键部署** | 登录 Wrangler 后执行 `npm run deploy:cloudflare -- --branch main --keep-secrets`（预览传 `--branch dev`） |
| **手动分步部署** | 适合首次初始化或排错，详见 [Wiki · 部署指南](https://github.com/one-ea/Monolith/wiki/Deployment) |

---

## 品牌标识

<p>
  <img src="client/public/monolith-logo.svg" width="56" alt="Monolith dark icon" />
  &nbsp;&nbsp;
  <img src="client/public/monolith-logo-light.svg" width="56" alt="Monolith light icon" />
  &nbsp;&nbsp;
  <img src="client/public/icon-512-maskable.png" width="56" alt="Monolith maskable icon" />
</p>

图标、分享图和全部矢量源文件在 `client/public/` 下，运行 `node scripts/check-brand-assets.mjs` 可校验尺寸与完整性。

---

## 文档与参与

| 文档 | 内容 |
|------|------|
| [Wiki](https://github.com/one-ea/Monolith/wiki) | 快速开始、架构、存储适配器、控制台配置与 API 参考 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 分支规范、提交格式与本地提 PR 检查清单 |
| [SECURITY.md](./SECURITY.md) | 支持版本、私密漏洞上报与安全边界说明 |
| [PRIVACY.md](./PRIVACY.md) | Cookie 与本地存储明细、统计与第三方脚本说明 |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | 社区行为准则 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本更新记录 |

欢迎通过 [Issues](https://github.com/one-ea/Monolith/issues/new/choose) 反馈问题或建议，或在 [Discussions](https://github.com/one-ea/Monolith/discussions) 交流使用与部署经验。

---

## 开源协议

自 **`v3.0.0`** 起，Monolith 使用 **[GNU General Public License v3.0 (`GPL-3.0-only`)](./LICENSE)**。你可以自由使用、修改和分发本项目；如果公开发布修改或衍生版本，请同样以 GPL-3.0 协议开放源代码。`v2.13.0` 及之前的历史版本仍保留发布时附带的 MIT 协议。
