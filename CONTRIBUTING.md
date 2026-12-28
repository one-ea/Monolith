# 贡献指南

感谢你对 **Monolith** 的关注与支持 ❤️。在提交 Issue 或 Pull Request 之前，请先花两分钟阅读本指南与 [行为准则](./CODE_OF_CONDUCT.md)。

## 分支与发布流向

```text
feat/* / fix/* / chore/* ──▶ PR (squash) ──▶ dev (自动部署预览站) ──▶ PR (squash) ──▶ main (自动部署生产站 + release-please)
```

- **`main`（生产分支）**：受分支保护约束，**禁止直推**；合入后自动触发 `Cloudflare Deploy` 生产发布与 `release-please` 版本管理。
- **`dev`（集成分支）**：日常功能、修复、文档和依赖更新 PR 请默认提向 `dev`；合入后自动部署隔离预览站 `dev.monolith-client.pages.dev` 与 `monolith-server-dev` 供实测验收。
- **合并策略**：全仓统一采用 **Squash Merge** 保持线性提交历史，合并前需满足 CI 全绿与全部审查会话已解决。主仓库应用包（`monolith`、`monolith-client`、`monolith-server`）随 `release-please` 统一发版，`@monolith/seo-core` 当前保持内部独立版本（`2.7.0`）。

## 提交信息规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/v1.0.0/)（`release-please` 依据提交类型自动计算语义化版本号与 `CHANGELOG.md`）：

```text
type(scope): description

[optional body]

[optional BREAKING CHANGE footer]
```

常用 `type`：

| type | 用途 | 版本影响 |
|------|------|---------|
| `feat` | 新增功能 | Minor（带 `!` 或 `BREAKING CHANGE:` 为 Major） |
| `fix` | 修复 Bug / 安全修复 | Patch |
| `perf` | 性能优化 | Patch |
| `refactor` | 重构（不改变对外行为） | — |
| `docs` | 文档更新 | — |
| `style` | 样式 / 格式微调 | — |
| `test` | 补充或修正测试 | — |
| `deps` | 依赖升级 | — |
| `build` | 构建配置变更 | — |
| `ci` | GitHub Actions / CI 配置 | — |
| `chore` | 杂项维护 | — |

## 本地开发环境

```bash
# 1. 切换 Node 版本（要求 >= 22.19.0，见 .nvmrc）
nvm install && nvm use

# 2. 严格按 package-lock.json 安装依赖（请勿在根目录裸跑 npm install）
npm ci
npm run doctor:local

# 3. 初始化本地 D1 数据库并启动前后端开发服务
npm run db:migrate:local
npm run db:reconcile:local
npm run dev        # client :5173 · server :8787
```

本地验证命令：

```bash
npm run check:boundaries   # 推送目录白/黑名单与锁文件检查
npm run check              # 全工作区 TypeScript 检查（含 client/functions 与 seo-core）
npm run lint               # 全工作区 ESLint（--max-warnings 0）
npm test                   # Vitest 全量单测
npm run build              # 前端生产构建
```

## 后端与数据库开发守则

1. **三适配器同步**：Cloudflare D1 为一等公民，但涉及 `server/src/db/schema.ts`、`IDatabase` 或 `IObjectStorage` 行为的改动，必须同步更新 `server/src/db/schema-pg.ts` 及 D1 / Turso / PostgreSQL、R2 / S3 / imgbed 适配器。
2. **显式 SQL 迁移**：在 `server/src/migrations/` 新增编号 SQL 迁移文件并人工审核（新增列须带 `DEFAULT` 值，避免存量记录异常），同步更新 `scripts/reconcile-d1-schema.mjs` 的幂等补齐定义，并执行 `npm run db:migrate:local` 与 `npm run db:reconcile:local` 实测。
3. **参数化 SQL**：全部查询使用 Drizzle 参数化 API，严禁 `sql.raw()` 或字符串拼接 SQL。
4. **Workers 运行时红线**：
   - `server/src/`、`client/functions/`、`packages/seo-core/` 严禁引入 Node 原生模块。
   - **禁止在模块级 `Map`/`WeakMap` 中缓存未完成的 `Promise` 跨请求复用**（Cloudflare Workers 跨请求隔离会抛出 `handle_cross_request_promise_resolution` 500 异常）；仅允许缓存已完成状态标记或已解析值。
   - 独立 I/O 优先并发执行（`Promise.all`），敏感口令/Token 比对统一走 `secretEquals`。

## 前端与 UI 开发守则

- 同时适配 **亮色 / 暗色** 双模式（`data-mode`）与 **`classic` / `apple` / `pixel`（Mochi）/ `voxel`** 四套视觉预设（`data-theme`），正文对比度满足 WCAG AA（≥ 4.5:1）。社区自定义主题包（JSON Token）投稿请见 [THEME_SDK.md](./THEME_SDK.md)。
- 验证三档响应式视口：**375px（移动端）/ 768px（平板）/ 1440px（桌面端）**，无横向滚动条，移动端触控目标 ≥ 44px，禁止全局 `zoom`。
- 管理后台优先复用 `client/src/components/ui/` 原语组件，窄屏弹窗不得裁剪头部或底部操作区。
- 中文字体保持 `letter-spacing: 0`，间距遵循偶数模数（`2 / 4 / 8 / 12 / 16 / 20px`）。

## 部署说明

- 正常发布通过 GitHub Actions `Cloudflare Deploy` 自动完成（`dev` 预览 / `main` 生产），全程不覆盖已配置的业务 Secrets。
- 本机应急或首次初始化可使用：
  ```bash
  npm run deploy:cloudflare -- --branch dev --keep-secrets   # 预览环境
  npm run deploy:cloudflare -- --branch main --keep-secrets  # 生产环境
  ```
- 详细部署与排错见 [Wiki · Deployment](https://github.com/one-ea/Monolith/wiki/Deployment)。

## 推送目录与安全边界

- **允许推送的顶层目录**：仅限 `.github/`、`client/`（含 `functions/`）、`packages/`、`scripts/`、`server/`，以及登记在 `scripts/check-push-boundaries.mjs` 中的根目录配置文件（锁文件仅保留 `package-lock.json`）。
- **严禁推送**：`.env*`（除 `.env.example`）、`.dev.vars*`、私钥证书（`*.pem` / `*.key`）、IDE 配置（`.vscode/` / `.idea/`）、本机 AI 代理上下文（`.agents/` / `.claude/` / `.codex/` / `.cursor/`、`AGENTS.md` / `CLAUDE.md` / `GEMINI.md`）、非 npm 锁文件（`pnpm-lock.yaml` / `yarn.lock` / `bun.lock*`）、构建/运行态产物（`dist/` / `.wrangler/` / `*.sqlite*`）及临时目录（`tmp/` / `tests/output/`）。

## 代码质量与审查准则

- **自动化门禁**：所有 PR 须通过 Push Boundaries、Gitleaks、ESLint（零警告）+ 安全扫描、全仓 Typecheck、Vitest、Build 及 CodeQL（JS/TS `security-and-quality` + Actions `security-extended`）。
- **回归测试**：Bug 修复、安全加固与 `@monolith/seo-core` 核心逻辑变更必须补充对应 Vitest 测试。
- **审查回复**：`Blocker/Critical` 与 `High` 级问题须在合并前修复；所有外部审阅建议须对照源码与命令核实后再回复并正常解决。

## 提 PR 前自查清单

- [ ] 已基于最新 `dev` 同步分支（发布 PR 除外）
- [ ] `npm run check:boundaries` 通过（无黑名单路径或未登记根目录文件）
- [ ] 代码与配置中不包含任何真实密钥、Token、私钥或带密码连接串
- [ ] `npm run check`、`npm run lint`、`npm test`、`npm run build` 全部通过
- [ ] PR 标题符合 Conventional Commits，提交历史干净
- [ ] 涉及数据库 / 存储变更已同步 D1 / Turso / PostgreSQL 及 R2 / S3 / imgbed
- [ ] 涉及 UI 变更已核验暗色/亮色（`classic` / `apple` / `pixel` / `voxel`）与 `375px / 768px / 1440px` 布局

## 反馈与社区渠道

- **Bug 报告**：使用 [Bug Report 表单](https://github.com/one-ea/Monolith/issues/new?template=bug_report.yml)
- **功能建议**：使用 [Feature Request 表单](https://github.com/one-ea/Monolith/issues/new?template=feature_request.yml)
- **使用答疑与讨论**：前往 [GitHub Discussions](https://github.com/one-ea/Monolith/discussions)
- **安全漏洞**：请遵循 [SECURITY.md](./SECURITY.md) 通过 GitHub Security Advisories 私密上报，**切勿**提公开 Issue

## 开源协议与贡献许可

- 参与本项目社区协作请遵守 [行为准则（CODE_OF_CONDUCT.md）](./CODE_OF_CONDUCT.md)。
- 自 `v3.0.0` 起，Monolith 采用 [GNU General Public License v3.0 (GPL-3.0-only)](./LICENSE) 开源协议；向本仓库提交 Pull Request 即表示您同意您的贡献以 GPL-3.0 协议向社区发布（`v2.13.0` 及之前的历史版本仍保留原始 MIT 协议）。

---

更多开发与架构参考请参阅 [项目 Wiki](https://github.com/one-ea/Monolith/wiki)。
