/* ═══════════════════════════════════════════════════════════════════
   ⌘K 命令面板 —— 纯逻辑，无 React / DOM 依赖，可单测。
   输入以 / 开头即进入命令模式；回车执行高亮项。组件层只负责渲染与执行。

   命令一览（与站点导航用语一致）：
     theme light | theme dark   切换读者明暗偏好（沿用 #213 的偏好引擎）
     goto 首页 | 归档 | 友链 | 留言板 | 关于   站内跳转
     random                     随机打开一篇文章（slug 列表由调用方传入）
     tag <标签>                  跳转到归档的标签过滤页（标签由调用方传入）
   ═══════════════════════════════════════════════════════════════════ */

export type PaletteItem = {
  /** 完整命令行（不含前导 /），如 "theme light"；用于前缀过滤与展示 */
  input: string;
  /** 一句话说明 */
  description: string;
  kind: "navigate" | "theme";
  /** kind=navigate 时的目标路径 */
  href?: string;
  /** kind=theme 时的目标明暗 */
  themeMode?: "light" | "dark";
};

/** 查询是否处于命令模式 */
export function isCommandInput(query: string): boolean {
  return query.trimStart().startsWith("/");
}

/** 去掉前导 / 后的命令文本 */
export function commandInputOf(query: string): string {
  return query.trim().replace(/^\/+/, "").trim();
}

const GOTO_TARGETS: { label: string; href: string }[] = [
  { label: "首页", href: "/" },
  { label: "归档", href: "/archive" },
  { label: "碎碎念", href: "/notes" },
  { label: "此刻", href: "/now" },
  { label: "友链", href: "/friends" },
  { label: "朋友圈", href: "/circle" },
  { label: "留言板", href: "/guestbook" },
  { label: "邮件订阅", href: "/newsletter" },
  { label: "站点探针", href: "/colophon" },
  { label: "关于", href: "/about" },
];

const BASE_ITEMS: PaletteItem[] = [
  { input: "theme light", description: "切换到亮色模式", kind: "theme", themeMode: "light" },
  { input: "theme dark", description: "切换到暗色模式", kind: "theme", themeMode: "dark" },
  ...GOTO_TARGETS.map((t) => ({ input: `goto ${t.label}`, description: `跳转到${t.label}`, kind: "navigate" as const, href: t.href })),
  { input: "random", description: "随机打开一篇文章", kind: "navigate" },
];

/** 空命令输入时最多展示多少个标签项（按热度传入，截前 N 个） */
const EMPTY_TAG_LIMIT = 4;
/** 标签项匹配时最多展示多少个 */
const TAG_MATCH_LIMIT = 8;

/**
 * 按前缀过滤命令项。
 * 匹配顺序：
 *   1. 静态命令（theme / goto / random）按完整命令行前缀匹配；
 *   2. 标签项 `tag <名称>` 同样按前缀匹配；
 *   3. 若以上都未命中且输入非空，把输入当作标签前缀再试一次——
 *      终端习惯：/cloudflare 应该直接给出 tag cloudflare。
 */
export function filterPaletteItems(commandInput: string, tags: readonly string[]): PaletteItem[] {
  const input = commandInput.trim().toLowerCase();
  const lowerTags = tags.map((tag) => tag.toLowerCase());

  const tagItem = (tag: string): PaletteItem => ({
    input: `tag ${tag}`,
    description: "按标签查看归档",
    kind: "navigate",
    href: `/archive?tag=${encodeURIComponent(tag)}`,
  });

  if (!input) {
    return [
      ...BASE_ITEMS,
      ...tags.slice(0, EMPTY_TAG_LIMIT).map(tagItem),
    ];
  }

  const matches = (value: string) => value.toLowerCase().startsWith(input);

  const staticItems = BASE_ITEMS.filter((item) => matches(item.input));
  const tagItems = lowerTags
    .map((tag, index) => ({ tag: tags[index], lower: tag }))
    .filter((t) => matches(`tag ${t.lower}`))
    .slice(0, TAG_MATCH_LIMIT)
    .map((t) => tagItem(t.tag));

  const items = [...staticItems, ...tagItems];
  if (items.length > 0) return items;

  // 无命中：把输入当标签前缀再试
  return lowerTags
    .map((tag, index) => ({ tag: tags[index], lower: tag }))
    .filter((t) => t.lower.startsWith(input))
    .slice(0, TAG_MATCH_LIMIT)
    .map((t) => tagItem(t.tag));
}

export type PaletteLoadStatus = "loading" | "ready" | "error";

export type RandomCommandState = {
  disabled: boolean;
  action: "navigate" | "retry" | "none";
  description: string;
};

/** 区分 /random 在文章列表加载中、失败可重试、空列表与就绪四类状态 */
export function getRandomCommandState(
  status: PaletteLoadStatus,
  slugCount: number,
): RandomCommandState {
  if (status === "loading") {
    return { disabled: true, action: "none", description: "正在加载文章列表…" };
  }
  if (status === "error") {
    return { disabled: false, action: "retry", description: "文章列表加载失败，点击或按回车重试" };
  }
  if (slugCount === 0) {
    return { disabled: true, action: "none", description: "暂无可打开的已发布文章" };
  }
  return { disabled: false, action: "navigate", description: "随机打开一篇文章" };
}

export type ThemeCommandPlan = {
  /** 写入读者偏好的值；null 表示清除偏好（与站点默认一致） */
  preference: "light" | "dark" | null;
  /** 传给 applySiteTheme 的目标模式 */
  appliedMode: "light" | "dark" | "system";
  /** 站点设置尚未 ready 时暂存待核对模式，等 ready 后再决定是否清除偏好 */
  pendingMode: "light" | "dark" | null;
};

/** 规划主题命令的偏好写入：站点设置就绪前不清除偏好，避免被稍后到达的远程设置覆写 */
export function planThemeCommand(
  targetMode: "light" | "dark",
  siteMode: "light" | "dark" | "system",
  siteEffectiveMode: "light" | "dark",
  ready: boolean,
): ThemeCommandPlan {
  if (!ready) {
    return { preference: targetMode, appliedMode: targetMode, pendingMode: targetMode };
  }
  const matchesSiteDefault = targetMode === siteEffectiveMode;
  return {
    preference: matchesSiteDefault ? null : targetMode,
    appliedMode: matchesSiteDefault ? siteMode : targetMode,
    pendingMode: null,
  };
}

/** 站点设置就绪后，若读者当前仍停留在暂存模式且与站点默认一致，则清除显式偏好 */
export function shouldClearPendingThemePreference(
  pendingMode: "light" | "dark" | null,
  siteEffectiveMode: "light" | "dark",
  currentPreference: "light" | "dark" | null,
): boolean {
  return pendingMode !== null && currentPreference === pendingMode && pendingMode === siteEffectiveMode;
}

/**
 * 执行 random 命令：从可用 slug 中均匀随机取一个。
 * slug 列表为空时返回 null（调用方提示命令暂不可用）。
 */
export function randomPostHref(slugs: readonly string[]): string | null {
  if (slugs.length === 0) return null;
  const index = Math.floor(Math.random() * slugs.length);
  return `/posts/${slugs[index]}`;
}
