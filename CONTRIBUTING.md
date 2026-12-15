# 贡献指南

感谢有意为 **Monolith** 出力 ❤️ — 本指南描述本仓库的协作约定，请在动手前快速阅读。

## 分支策略

```
main  ←── PR (squash merge) ←── dev / feat-* / fix-* / chore-*
```

- `main` 为生产分支，**禁止直推**，受分支保护策略约束
- 日常开发在 `dev` 或主题分支（`feat/*`、`fix/*`、`chore/*`）
- 通过 Pull Request 合并到 `main`，**统一使用 squash merge** 保持线性历史

## 提交信息规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/v1.0.0/)：

```
type(scope): description

[optional body]
```

常用 `type`：

| type | 用途 |
|------|------|
| `feat` | 新增功能 |
| `fix` | 修复 Bug |
| `chore` | 构建脚本 / 依赖 / 杂项维护 |
| `docs` | 文档 |
| `refactor` | 重构（无行为变化） |
| `perf` | 性能优化 |
| `test` | 测试 |
| `ci` | CI/CD |

## 本地开发

```bash
# 一次性安装
source "$HOME/.nvm/nvm.sh"  # bash/zsh 按需加载 nvm
nvm install                 # 读取 .nvmrc，安装 Node 22（需 >=22.19.0）
nvm use
npm ci
npm run doctor:local

# 同时启动前后端
npm run dev        # client :5173 · server :8787

# 构建
npm run build

# 推送边界 / 类型检查 / 代码风格 / 测试
npm run check:boundaries
npm run check
npm run lint
npm test
```

## 数据库改动守则

涉及 `server/src/db/schema.ts` 的任何改动必须：

1. 同步更新 `schema-pg.ts`（PostgreSQL 适配器）
2. 三个适配器（D1 / Turso / PostgreSQL）行为保持一致
3. 用 `drizzle-kit generate` 生成迁移，**人工审核 SQL**
4. 新增列必须有 `DEFAULT` 值，避免存量记录崩溃
5. 禁止 `sql.raw()` 拼接，必须参数化

## UI 改动守则

- 同时适配 **暗色 / 亮色** 双主题
- 三档响应式：移动端 / 平板 / 桌面端
- 间距使用偶数模数（2 / 4 / 8 / 12 / 16 / 20px）
- 中文字体 `letter-spacing: 0`，英文大标题 > 22px 使用负向字距

## 部署

主流程统一走：

```bash
npm run deploy:cloudflare   # 远程迁移 + Workers + Pages 一键发布
```

详细步骤见 [Wiki · Deployment](https://github.com/one-ea/Monolith/wiki/Deployment)。

## 推送目录与安全边界

- **允许推送的顶层目录**：仅限 `.github/`、`client/`（含 `functions/`）、`docs/`、`packages/`、`scripts/`、`server/`，以及已登记的根目录配置文件（锁文件仅保留 `package-lock.json`）。
- **严禁推送**：`.env*`（除 `.env.example`）、`.dev.vars*`、私钥证书（`*.pem`/`*.key`）、IDE 配置（`.vscode/`/`.idea/`）、本机 AI 代理上下文（`.agents/`/`.claude/`/`.codex/`/`.cursor/`、`AGENTS.md`/`CLAUDE.md`/`GEMINI.md`）、非 npm 锁文件（`pnpm-lock.yaml`/`yarn.lock`）、构建/运行态产物（`dist/`/`.wrangler/`/`*.sqlite*`）及临时输出（`tmp/`/`tests/output/`）。
- 推送前请执行 `npm run check:boundaries` 校验无黑名单路径混入。

## 代码质量与审查准则

- **自动化门禁**：所有 PR 须通过 Push Boundaries、Gitleaks、ESLint（`--max-warnings 0`）+ 安全扫描、全仓 Typecheck（含 `client/functions` 与 `packages/seo-core`）、Vitest、Build 以及显式 CodeQL 工作流（`.github/workflows/codeql.yml`：覆盖 JS/TS `security-and-quality` 与 Actions `security-extended`，支持外部 fork PR 离线 SARIF 门禁）。
- **回归测试**：Bug 修复、安全修复与核心纯函数改动必须附带对应 Vitest 测试，不得跳过或弱化已有断言。
- **审查分级**：`Blocker/Critical`（密钥、注入、越权、黑名单文件）与 `High`（CI 失败、三适配器失同步、WCAG AA 大面积不达标）强制在合并前修复；所有外部审查评论须回到代码与命令核验后再回复并正常解决，不得绕过 `required_conversation_resolution`。

## 提 PR 前自查清单

- [ ] 已基于最新 `dev` / `main` 同步分支
- [ ] `npm run check:boundaries` 通过（无黑名单路径或未登记根目录文件）
- [ ] 代码与配置中不包含任何敏感信息（密钥 / Token / 私钥 / 含密码连接串）
- [ ] `npm run check` 通过（含 `client/functions` 与 `packages/seo-core`）
- [ ] `npm run lint` 零警告
- [ ] `npm test` 与 `npm run build` 通过（单 chunk 超过 500 kB 需评估拆包）
- [ ] 提交信息与 PR 标题符合 Conventional Commits
- [ ] 涉及 schema / 存储改动已同步 D1 / Turso / PostgreSQL 及 R2 / S3 / imgbed 抽象
- [ ] 涉及 UI 改动已通过暗色/亮色（`classic`/`apple`/`pixel`）与 375/768/1440px 响应式自检

## 问题反馈

- Bug：使用 [Bug Report](https://github.com/one-ea/Monolith/issues/new?template=bug_report.md) 模板
- 功能建议：使用 [Feature Request](https://github.com/one-ea/Monolith/issues/new?template=feature_request.md) 模板
- 安全漏洞：请按 [SECURITY.md](./SECURITY.md) 流程私下汇报，**不要**直接提公开 Issue

---

更详细的开发文档见 [项目 Wiki](https://github.com/one-ea/Monolith/wiki)。
