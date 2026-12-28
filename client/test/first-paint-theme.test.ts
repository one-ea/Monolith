import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
// Vite 原生 raw 导入：直接拿到 index.html 源文本，不经文件系统 API
import html from "../index.html?raw";

/* 首屏主题解析链（index.html 内联脚本）：读者偏好 → Pages Functions 内联站点设置 → cookie → system。
   直接执行 index.html 里的真实脚本，避免测试与实现各写一份、悄悄漂移。 */

const script = html.match(/<script>\s*([\s\S]*?)<\/script>/i)?.[1] ?? "";

interface FirstPaintInput {
  /** Pages Functions 内联的站点设置；undefined = 未注入（无 Functions 环境或回源失败） */
  site?: { mode: string; design: string } | Record<string, never>;
  cookie?: string;
  pref?: string | null;
  systemDark?: boolean;
}

function runFirstPaint({ site, cookie = "", pref = null, systemDark = false }: FirstPaintInput) {
  const attrs: Record<string, string> = {};
  const removed = { class: null as string | null, attr: null as string | null };
  const meta = {
    content: "",
    setAttribute(_name: string, value: string) {
      this.content = value;
    },
  };
  const store: Record<string, string> = pref ? { monolith_reader_theme: pref } : {};
  const documentElement = {
    setAttribute(name: string, value: string) {
      attrs[name] = value;
    },
    removeAttribute(name: string) {
      removed.attr = name;
    },
    classList: {
      remove(name: string) {
        removed.class = name;
      },
    },
  };
  const document = {
    cookie,
    documentElement,
    querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? meta : null),
  };
  const window = {
    __MONOLITH_SITE_THEME__: site,
    matchMedia: () => ({ matches: systemDark }),
  };
  runInNewContext(script, {
    window,
    document,
    localStorage: {
      getItem: (key: string) => store[key] ?? null,
      removeItem: (key: string) => {
        delete store[key];
      },
    },
  });
  return { ...attrs, themeColor: meta.content, removedClass: removed.class, removedAttr: removed.attr };
}

describe("首屏主题解析链", () => {
  it("内联站点设置为 dark 时，浅色系统的首次访问直接按暗色渲染（不闪变）", () => {
    const out = runFirstPaint({ site: { mode: "dark", design: "classic" }, systemDark: false });
    expect(out["data-mode"]).toBe("dark");
    expect(out["data-theme"]).toBe("classic");
    expect(out.themeColor).toBe("#0d1117");
  });

  it("读者偏好优先于站点设置", () => {
    expect(runFirstPaint({ site: { mode: "dark", design: "classic" }, pref: "light" })["data-mode"]).toBe("light");
    expect(runFirstPaint({ site: { mode: "system", design: "classic" }, pref: "dark", systemDark: false })["data-mode"]).toBe("dark");
  });

  it("站点为 system 且无读者偏好时跟随系统", () => {
    expect(runFirstPaint({ site: { mode: "system", design: "pixel" }, systemDark: true })).toMatchObject({ "data-mode": "dark", "data-theme": "pixel" });
    expect(runFirstPaint({ site: { mode: "system", design: "pixel" }, systemDark: false })["data-mode"]).toBe("light");
    expect(runFirstPaint({ site: { mode: "light", design: "voxel" } })).toMatchObject({ "data-mode": "light", "data-theme": "voxel", themeColor: "#c6c6c6" });
    expect(runFirstPaint({ site: { mode: "dark", design: "voxel" } })).toMatchObject({ "data-mode": "dark", "data-theme": "voxel", themeColor: "#16181f" });
  });

  it("无内联时回退 cookie（含旧格式）", () => {
    expect(runFirstPaint({ cookie: "monolith_site_theme=light%7Cclassic", systemDark: true })).toMatchObject({ "data-mode": "light", "data-theme": "classic" });
    expect(runFirstPaint({ cookie: "monolith_site_theme=dark%7Cfluid%7Capple" })).toMatchObject({ "data-mode": "dark", "data-theme": "apple" });
  });

  it("内联优先于可能过期的 cookie", () => {
    const out = runFirstPaint({ site: { mode: "light", design: "classic" }, cookie: "monolith_site_theme=dark%7Cclassic" });
    expect(out["data-mode"]).toBe("light");
  });

  it("非法内联值与非法读者偏好都不会被采纳", () => {
    expect(runFirstPaint({ site: { mode: "neon", design: "classic" }, systemDark: false })["data-mode"]).toBe("light");
    expect(runFirstPaint({ site: { mode: "dark", design: "classic" }, pref: "neon" })["data-mode"]).toBe("dark");
  });

  it("清理历史遗留的 <html class=\"dark\"> 与 data-style", () => {
    const out = runFirstPaint({ site: { mode: "dark", design: "classic" } });
    expect(out.removedClass).toBe("dark");
    expect(out.removedAttr).toBe("data-style");
  });
});
