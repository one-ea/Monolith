# Monolith 社区主题包指南（Theme SDK v2）

欢迎为 Monolith 创作并分享自定义主题包！Theme SDK 采用**纯 JSON 白名单语义 Token** 设计，零原始 CSS、零外部脚本或图片依赖，可在全站安全热切换、首屏直出不闪烁，并完整兼容历史 `schemaVersion: 1` 主题包。

## 快速上手（3 步）

1. 打开管理控制台「**站点配置 → 主题外观 → 自定义主题包（Theme SDK v2）**」。
2. 点击任意社区示范预设（`Tokyo Night`、`Catppuccin`、`Nord Polar`、`Solarized Paper`、`Emerald Voxel`），或点击「**导出当前 JSON**」获取完整模板。
3. 修改配色、布局与预设枚举后点击「**校验并预览**」，确认迷你预览卡和 **AA 对比度徽章** 全绿，再点击顶部「**保存更改**」对全站生效。

> 导出文件默认命名为 `monolith-theme.json`；你也可以点击「**复制分享码**」生成以 `mtheme2:` 开头的短码，直接发到 [GitHub Discussions](https://github.com/one-ea/Monolith/discussions) 供其他站长粘贴导入。

## 最小完整示例（`schemaVersion: 2`）

```json
{
  "schemaVersion": 2,
  "name": "Dawn Harbor",
  "author": "Your Name",
  "description": "柔和海雾白与深海蓝夜景配色，适合长文阅读。",
  "version": "1.0.0",
  "license": "MIT",
  "homepage": "https://github.com/your-name/dawn-harbor-theme",
  "tags": ["calm", "blue", "reading"],
  "extends": "classic",
  "fontPreset": "grotesk",
  "backgroundPreset": "grid",
  "cardStyle": "outline",
  "dark": {
    "--background": "#121821",
    "--surface": "#1a2330",
    "--card": "#1a2330",
    "--foreground": "#e4edf7",
    "--muted-foreground": "#9db0c7",
    "--primary": "#74b9ff",
    "--primary-foreground": "#0d1624",
    "--primary-container": "#1e3a59",
    "--primary-container-foreground": "#d2e9ff",
    "--border": "#2e3d52",
    "--ring": "#74b9ff",
    "--prose-link": "#8ec5ff",
    "--prose-quote-border": "#74b9ff"
  },
  "light": {
    "--background": "#eef2f6",
    "--surface": "#ffffff",
    "--card": "#ffffff",
    "--foreground": "#1b2430",
    "--muted-foreground": "#4d5d70",
    "--primary": "#1d5fa3",
    "--primary-foreground": "#ffffff",
    "--primary-container": "#dceafb",
    "--primary-container-foreground": "#133f6e",
    "--border": "#c9d4e0",
    "--ring": "#1d5fa3",
    "--prose-link": "#1d5fa3",
    "--prose-quote-border": "#1d5fa3"
  },
  "layout": {
    "--radius": "10px",
    "--grid-size": "64px",
    "--prose-line-height": "1.85"
  }
}
```

## 字段规范与安全约束

整包 JSON 文本上限为 **`32,768` 字符**，必须至少包含一项有效的 `light` / `dark` / `layout` Token 或非默认样式预设。

### 元数据字段

| 字段 | 必填 | 约束 |
|------|------|------|
| `schemaVersion` | 是 | `1` 或 `2`（新投稿请使用 `2`） |
| `name` | 是 | 1–48 个字符 |
| `author` | 否 | ≤ 48 个字符 |
| `description` | 否 | ≤ 160 个字符 |
| `version` | 否 | 1–24 个字符，仅限字母、数字与 `._+-` |
| `license` | 否 | ≤ 32 个字符（如 `MIT`、`CC0-1.0`、`GPL-3.0-only`） |
| `homepage` | 否 | 仅接受无用户名/密码的 `https://` URL（≤ 200 字符） |
| `tags` | 否 | 最多 6 项，每项 1–18 个字符 |

### 安全样式预设枚举

所有预设均由 `packages/seo-core/src/theme-schema.ts` 映射为静态受控 CSS，不加载任何外部资源：

| 字段 | 可选值 | 说明 |
|------|--------|------|
| `extends` | `classic` / `apple` / `pixel` / `voxel` | 推荐搭配的内置底盘（控制台会提示一键切换） |
| `fontPreset` | `system` / `sans` / `grotesk` / `mono` / `serif` | 字体栈预设，无额外运行时字体下载 |
| `backgroundPreset` | `default` / `none` / `grid` / `dots` / `checker` | 纯 CSS 画布背景纹理 |
| `cardStyle` | `default` / `flat` / `outline` / `elevated` / `bevel` | 卡片几何与描边风格 |

### 布局 Token（5 项）

| Token | 允许范围 | 作用 |
|-------|----------|------|
| `--radius` | `0–32px` 或 `0–2rem` | 通用与卡片圆角 |
| `--radius-pill` | `0–999px` 或 `0–62.5rem` | 胶囊/徽章圆角 |
| `--material-blur` | `0–40px` | 浮层毛玻璃模糊半径（像素风建议 `0px`） |
| `--prose-line-height` | `1.4–2.2`（无单位） | 文章正文行高 |
| `--grid-size` | `16–160px` | `grid` / `dots` / `checker` 底纹网格尺寸 |

### 颜色 Token 白名单（65 项）

支持安全颜色表示：`#rgb` / `#rgba` / `#rrggbb` / `#rrggbbaa`、`rgb()` / `rgba()`、`hsl()` / `hsla()`、`oklch()` / `oklab()`。
**严禁**任何注入字符或语法（`;`、`{`、`}`、`<`、`>`、`\`、`/*`、`*/`、`url(`、`expression(`、`var(`、`import`、`@`），单值长度 ≤ 80 字符。

| 分组 | Token 列表 |
|------|------------|
| 画布与表面阶梯 | `--background`、`--background-secondary`、`--surface`、`--surface-secondary`、`--surface-elevated`、`--surface-container-lowest`、`--surface-container-low`、`--surface-container`、`--surface-container-high`、`--surface-container-highest` |
| 前景文字 | `--foreground`、`--foreground-secondary`、`--foreground-tertiary` |
| 品牌与容器 | `--primary`、`--primary-foreground`、`--primary-container`、`--primary-container-foreground`、`--secondary`、`--secondary-foreground`、`--secondary-container`、`--secondary-container-foreground`、`--muted`、`--muted-foreground`、`--accent`、`--accent-foreground`、`--tertiary`、`--tertiary-container`、`--tertiary-container-foreground` |
| 卡片、浮层、边框与侧栏 | `--card`、`--card-foreground`、`--popover`、`--popover-foreground`、`--border`、`--border-subtle`、`--border-strong`、`--input`、`--ring`、`--sidebar`、`--sidebar-foreground`、`--sidebar-accent`、`--sidebar-accent-foreground`、`--sidebar-border` |
| 阅读、代码、目录与系列 | `--prose-link`、`--prose-link-hover`、`--prose-link-underline`、`--prose-quote-border`、`--prose-quote-bg`、`--code-bg`、`--code-header-bg`、`--code-title-bg`、`--toc-active-border`、`--toc-active-text`、`--series-title`、`--series-current-text`、`--series-current-border`、`--reaction-active-text` |
| 状态语义与图表 | `--success`、`--warning`、`--error`、`--info`、`--chart-1`、`--chart-2`、`--chart-3`、`--chart-4`、`--chart-5` |

> 提示：CSS 构建器输出的声明采用高特异性选择器（`html:root[data-accent][data-theme][data-mode="dark/light"]` 与 `html:root[data-theme][data-mode]`），无需 `!important` 即可稳定覆盖 `classic` / `apple` / `pixel` / `voxel` 及全局强调色层。

## 对比度与可读性要求

校验器会自动按 **Hex / RGB / HSL / OKLCH / OKLAB** 计算以下 6 组核心搭配的 WCAG 2.x 对比度（非半透明底色）：

1. 正文 / 画布（`--foreground` on `--background`）≥ **4.5:1**
2. 正文 / 卡片（`--foreground` on `--surface` / `--card`）≥ **4.5:1**
3. 次要文字 / 画布（`--muted-foreground` on `--background`）≥ **4.5:1**
4. 主按钮前景 / 主色（`--primary-foreground` on `--primary`）≥ **4.5:1**
5. 正文链接 / 画布（`--prose-link` on `--background`）≥ **4.5:1**
6. 容器文字 / 容器底（`--primary-container-foreground` on `--primary-container`）≥ **4.5:1**

> 合入官方内置示范预设 `COMMUNITY_THEME_PRESETS` 要求 **`warnings` 必须为空数组**（全部对比度检查通过）。

## 分享与提交方式

### 方式一：社区分享（无需提 PR）

- 在控制台导出 `monolith-theme.json` 或复制 `mtheme2:` 分享码。
- 发布到 [GitHub Discussions](https://github.com/one-ea/Monolith/discussions)（建议附带亮/暗双态截图、`extends` 底盘说明与开源许可声明）。

### 方式二：PR 收录进内置社区预设

1. 在 [client/src/lib/theme/custom-theme.ts](./client/src/lib/theme/custom-theme.ts) 的 `COMMUNITY_THEME_PRESETS` 数组追加你的 `schemaVersion: 2` 主题包。
2. 遵循版权与商标红线：
   - 仅提交原创或兼容开源协议（`MIT` / `CC0-1.0` / `GPL-3.0-only` 等）的配色与元数据；
   - **禁止**使用受保护的品牌商标作为名称，**禁止**抄录商业产品的受版权保护贴图、字体或私有资产。
3. 运行本地验证，确保所有内置预设 **0 错误、0 AA 警告**：
   ```bash
   npm run check:boundaries
   npm run check
   npm run lint
   npx vitest run packages/seo-core/src/theme-schema.test.ts client/test/theme-sdk-presets.test.ts
   npm run build
   ```
4. 向 **`dev`** 分支提交 PR（标题如 `feat(theme): add <name> community preset`），并在 PR 描述附上**亮色、暗色与 `375px` 移动端**截图。

## 常见问题

- **为什么不能直接写自定义 CSS 或导入外部字体 URL？**
  为防止 XSS、CSS 注入及第三方字体拖慢边缘首屏，Theme SDK 只开放白名单语义 Token 与内置枚举；如需深度结构改动，请提交前端主题 PR。
- **`schemaVersion: 1` 的旧主题包还能用吗？**
  可以。校验器完整兼容 v1 和 v2；重新在控制台点击「校验并预览」或「导出当前 JSON」即可获得规范化格式。
- **为什么修改了 `--radius` 或颜色后在 `apple` / `pixel` 下没变化？**
  请确保升级到包含 Theme SDK v2 的版本（已修复历史 CSS 特异性被内置主题与 `[data-accent]` 压制的问题）。
