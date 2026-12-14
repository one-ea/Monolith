## 📋 PR 说明

### 变更类型

> 请勾选适用的类型：

- [ ] 🐛 **Bug Fix** — 修复问题（非破坏性变更）
- [ ] ✨ **Feature** — 新增功能（非破坏性变更）
- [ ] 💥 **Breaking Change** — 破坏性变更（影响现有功能）
- [ ] 📝 **Docs** — 仅文档变更
- [ ] 🎨 **Style** — 样式/格式调整（不影响逻辑）
- [ ] ♻️ **Refactor** — 代码重构
- [ ] ⚡ **Performance** — 性能优化
- [ ] 🔐 **Security** — 安全修复

---

### 变更描述

<!-- 清晰描述本 PR 做了什么变更，以及为什么这样做 -->

**解决的问题**：Closes #（Issue 编号）

---

### 测试与质量门禁

- [ ] `npm run check:boundaries` 通过（无黑名单路径或未登记根目录文件）
- [ ] 改动内容不包含任何敏感信息（密钥 / Token / 私钥 / 含密码连接串）
- [ ] `npm run check`（含 `client/functions` 与 `packages/seo-core`）与 `npm run lint`（零警告）通过
- [ ] `npm test` 与 `npm run build` 通过（Bug / 安全修复已补回归测试）
- [ ] 涉及 UI 改动已核验暗色/亮色（`classic`/`apple`/`pixel`）与 375/768/1440px 布局
- [ ] 涉及数据库/存储改动已同步 D1 / Turso / PostgreSQL 及 R2 / S3 / imgbed
- [ ] 已更新相关文档（如适用）

---

### 截图（如有 UI 变更）

<!-- 粘贴变更前后的截图对比 -->

| 变更前 | 变更后 |
|--------|--------|
|        |        |

---

### 注意事项

<!-- 审阅者需要特别关注的点 -->
