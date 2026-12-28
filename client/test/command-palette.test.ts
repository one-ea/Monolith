import { describe, expect, it } from "vitest";
import {
  commandInputOf,
  filterPaletteItems,
  getRandomCommandState,
  isCommandInput,
  planThemeCommand,
  randomPostHref,
  shouldClearPendingThemePreference,
} from "../src/lib/command-palette";

/* ⌘K 命令面板：/ 前缀识别、前缀过滤、标签回退、random */

const TAGS = ["Cloudflare", "边缘计算", "React", "设计系统", "Next.js"];

describe("isCommandInput / commandInputOf", () => {
  it("以 / 开头即命令模式（含前后空白）", () => {
    expect(isCommandInput("/")).toBe(true);
    expect(isCommandInput("/theme")).toBe(true);
    expect(isCommandInput("  /theme")).toBe(true);
    expect(isCommandInput("theme")).toBe(false);
    expect(isCommandInput("")).toBe(false);
  });

  it("去掉前导 / 与多余空白", () => {
    expect(commandInputOf("/theme light")).toBe("theme light");
    expect(commandInputOf("///goto 归档")).toBe("goto 归档");
    expect(commandInputOf("/")).toBe("");
    expect(commandInputOf("  /  ")).toBe("");
  });
});

describe("filterPaletteItems", () => {
  it("空输入列出全部命令与热度前几的标签", () => {
    const items = filterPaletteItems("", TAGS);
    const inputs = items.map((i) => i.input);
    expect(inputs).toContain("theme light");
    expect(inputs).toContain("theme dark");
    expect(inputs).toContain("goto 首页");
    expect(inputs).toContain("goto 此刻");
    expect(inputs).toContain("goto 邮件订阅");
    expect(inputs).toContain("goto 关于");
    expect(inputs).toContain("random");
    // 标签截前 4 个
    expect(inputs.filter((x) => x.startsWith("tag "))).toEqual(TAGS.slice(0, 4).map((t) => `tag ${t}`));
  });

  it("命令动词前缀过滤（大小写不敏感）", () => {
    const items = filterPaletteItems("THE", TAGS);
    expect(items.map((i) => i.input)).toEqual(["theme light", "theme dark"]);
    expect(items.every((i) => i.kind === "theme")).toBe(true);
  });

  it("goto 目标按中文标签前缀匹配", () => {
    expect(filterPaletteItems("goto 归", TAGS).map((i) => i.input)).toEqual(["goto 归档"]);
    expect(filterPaletteItems("goto 留", TAGS).map((i) => i.input)).toEqual(["goto 留言板"]);
    expect(filterPaletteItems("goto 不存在", TAGS)).toEqual([]);
  });

  it("random 精确前缀匹配", () => {
    expect(filterPaletteItems("rand", TAGS).map((i) => i.input)).toEqual(["random"]);
    expect(filterPaletteItems("randomx", TAGS)).toEqual([]);
  });

  it("tag 前缀匹配标签项", () => {
    const items = filterPaletteItems("tag cl", TAGS);
    expect(items.map((i) => i.input)).toEqual(["tag Cloudflare"]);
    expect(items[0].href).toBe("/archive?tag=Cloudflare");
  });

  it("无命中时把输入当作标签前缀回退", () => {
    const items = filterPaletteItems("clou", TAGS);
    expect(items.map((i) => i.input)).toEqual(["tag Cloudflare"]);
    // 中文标签同样回退
    expect(filterPaletteItems("边缘", TAGS).map((i) => i.input)).toEqual(["tag 边缘计算"]);
  });

  it("完全无命中返回空列表", () => {
    expect(filterPaletteItems("zzz", TAGS)).toEqual([]);
    expect(filterPaletteItems("theme purple", TAGS)).toEqual([]);
  });

  it("标签项的 href 对特殊字符做编码", () => {
    const items = filterPaletteItems("tag Next", TAGS);
    expect(items[0].href).toBe("/archive?tag=Next.js");
    const cn = filterPaletteItems("边缘计算", ["边缘计算"]);
    expect(cn[0].href).toBe(`/archive?tag=${encodeURIComponent("边缘计算")}`);
  });
});

describe("randomPostHref", () => {
  it("空列表返回 null", () => {
    expect(randomPostHref([])).toBeNull();
  });

  it("只从给定 slug 中取值", () => {
    const slugs = ["a", "b", "c"];
    for (let i = 0; i < 50; i += 1) {
      const href = randomPostHref(slugs);
      expect(slugs.map((s) => `/posts/${s}`)).toContain(href);
    }
  });
});

describe("getRandomCommandState", () => {
  it("区分加载中、加载失败、空文章与可跳转四种状态", () => {
    expect(getRandomCommandState("loading", 0)).toEqual({
      disabled: true,
      action: "none",
      description: "正在加载文章列表…",
    });
    expect(getRandomCommandState("error", 0)).toEqual({
      disabled: false,
      action: "retry",
      description: "文章列表加载失败，点击或按回车重试",
    });
    expect(getRandomCommandState("ready", 0)).toEqual({
      disabled: true,
      action: "none",
      description: "暂无可打开的已发布文章",
    });
    expect(getRandomCommandState("ready", 3)).toEqual({
      disabled: false,
      action: "navigate",
      description: "随机打开一篇文章",
    });
  });
});

describe("planThemeCommand / shouldClearPendingThemePreference", () => {
  it("站点设置未就绪前显式写入读者偏好并暂存待核对模式", () => {
    expect(planThemeCommand("light", "light", "light", false)).toEqual({
      preference: "light",
      appliedMode: "light",
      pendingMode: "light",
    });
  });

  it("站点设置就绪且切回默认时清除读者偏好并跟随站点", () => {
    expect(planThemeCommand("dark", "system", "dark", true)).toEqual({
      preference: null,
      appliedMode: "system",
      pendingMode: null,
    });
    expect(planThemeCommand("light", "dark", "dark", true)).toEqual({
      preference: "light",
      appliedMode: "light",
      pendingMode: null,
    });
  });

  it("就绪后仅在读者偏好未改且恰与站点默认一致时清除暂存偏好", () => {
    expect(shouldClearPendingThemePreference("light", "light", "light")).toBe(true);
    expect(shouldClearPendingThemePreference("light", "dark", "light")).toBe(false);
    expect(shouldClearPendingThemePreference("light", "light", "dark")).toBe(false);
    expect(shouldClearPendingThemePreference("light", "light", null)).toBe(false);
    expect(shouldClearPendingThemePreference(null, "light", "light")).toBe(false);
  });
});
