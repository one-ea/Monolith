## 📋 PR 说明

> **分支流向**：日常业务改动请默认提向 `dev` 分支（合入后自动部署隔离预览站 `dev.monolith-client.pages.dev`）；发布版本时再由 `dev` 提 PR 合并至 `main`（自动部署生产站并触发 `release-please`）。
> **提交规范**：PR 标题请遵循 Conventional Commits（如 `feat(client): ...`、`fix(server): ...`、`docs: ...`），合并统一采用 **Squash Merge**。

### 变更类型

- [ ] 🐛 **Bug Fix** — 修复缺陷（非破坏性）
- [ ] ✨ **Feature** — 新增功能（非破坏性）
- [ ] 💥 **Breaking Change** — 破坏性变更（PR 标题带 `!` 并在正文写明 `BREAKING CHANGE:`）
- [ ] ⚡ **Performance** — 性能优化
- [ ] 🔐 **Security** — 安全加固或漏洞修复
- [ ] ♻️ **Refactor** — 代码重构（不改变对外行为）
- [ ] 🎨 **Style / UI** — 样式、主题或响应式微调
- [ ] 📝 **Docs / Chore / CI** — 文档、配置、依赖或工作流更新

---

### 变更描述

<!-- 清晰说明本次 PR 改了什么、为什么这样改，以及潜在影响范围 -->

**关联 Issue**：Closes #

---

### 质量与安全门禁

- [ ] `npm run check:boundaries` 通过（无黑名单路径、非 npm 锁文件或未登记根目录文件）
- [ ] 变更中不含任何真实密钥、Token、Cookie、私钥或带密码连接串
- [ ] `npm run check`（含 `client/functions` 与 `packages/seo-core`）与 `npm run lint`（零警告）通过
- [ ] `npm test` 与 `npm run build` 通过（Bug / 安全修复已补充回归测试）
- [ ] Workers / Pages Functions 无 Node 原生模块，且无跨请求共享未完成 `Promise` 缓存
- [ ] 涉及 UI 改动已核验暗色/亮色（`classic` / `apple` / `pixel`）与 `375px / 768px / 1440px` 响应式及 WCAG AA 对比度
- [ ] 涉及数据库 / 存储改动已同步 D1 / Turso / PostgreSQL 及 R2 / S3 / imgbed 抽象
- [ ] 已同步更新相关文档（`README.md` / `SECURITY.md` / `CONTRIBUTING.md` / `PRIVACY.md` 等，如适用）

---

### 截图 / 验证结果（如适用）

| 变更前 | 变更后 |
|--------|--------|
|        |        |

---

### 开源协议确认

提交本 Pull Request 即表示您同意您的贡献在 [GNU General Public License v3.0](https://github.com/one-ea/Monolith/blob/main/LICENSE) 下向 Monolith 项目授权发布，并遵守 [行为准则](https://github.com/one-ea/Monolith/blob/main/CODE_OF_CONDUCT.md)。
