import fs from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { withSiteTheme } from "../functions/_site-theme";
import { applyAccentHue, normalizeAccentHue } from "../src/lib/theme/accent";

describe("normalizeAccentHue", () => {
  it("accepts integer hues and wraps 360 to 0", () => {
    expect(normalizeAccentHue("0")).toBe(0);
    expect(normalizeAccentHue(" 255 ")).toBe(255);
    expect(normalizeAccentHue("360")).toBe(0);
    expect(normalizeAccentHue(300)).toBe(300);
    expect(normalizeAccentHue(-30)).toBe(330);
  });

  it("treats empty or malformed input as the theme default", () => {
    for (const value of ["", "abc", "12.5", "-1", "361", "1e2", null, undefined, {}, NaN]) {
      expect(normalizeAccentHue(value)).toBeNull();
    }
  });
});

describe("applyAccentHue", () => {
  function fakeRoot() {
    const attrs = new Map<string, string>();
    const vars = new Map<string, string>();
    return {
      attrs,
      vars,
      root: {
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k),
        style: {
          setProperty: (k: string, v: string) => void vars.set(k, v),
          removeProperty: (k: string) => void vars.delete(k),
        },
      },
    };
  }

  it("sets and clears the data-accent hook with --accent-hue", () => {
    const { attrs, vars, root } = fakeRoot();
    vi.stubGlobal("document", { documentElement: root });
    applyAccentHue("200");
    expect(attrs.has("data-accent")).toBe(true);
    expect(vars.get("--accent-hue")).toBe("200");
    applyAccentHue("");
    expect(attrs.has("data-accent")).toBe(false);
    expect(vars.has("--accent-hue")).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("first paint accent", () => {
  let origin = 0;
  async function bootstrap(accent: unknown) {
    const next = async () => new Response(html, { headers: { "Content-Type": "text/html" } });
    const request = new Request(`https://accent-${origin++}.example.test/`, { headers: { "Sec-Fetch-Dest": "document" } });
    const response = await withSiteTheme({
      request,
      next,
      env: { API: { fetch: async () => Response.json({ site_theme_mode: "dark", site_theme_design: "apple", site_theme_accent: accent }) } },
    } as unknown as Parameters<typeof withSiteTheme>[0]);
    const attrs = new Map<string, string>();
    const vars = new Map<string, string>();
    const scope = {
      window: { matchMedia: () => ({ matches: false }) },
      document: {
        cookie: "",
        documentElement: {
          setAttribute: (k: string, v: string) => void attrs.set(k, v),
          removeAttribute() {},
          classList: { remove() {} },
          style: { setProperty: (k: string, v: string) => void vars.set(k, v) },
        },
        querySelector: () => null,
      },
      localStorage: { removeItem() {}, getItem: () => null },
    };
    for (const script of (await response.text()).matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
      runInNewContext(script[1], scope);
    }
    return { attrs, vars };
  }

  it("applies a valid saved accent before React starts", async () => {
    const { attrs, vars } = await bootstrap("200");
    expect(attrs.get("data-theme")).toBe("apple");
    expect(attrs.has("data-accent")).toBe(true);
    expect(vars.get("--accent-hue")).toBe("200");
  });

  it("ignores an empty or invalid accent", async () => {
    for (const value of ["", "oops", "999"]) {
      const { attrs, vars } = await bootstrap(value);
      expect(attrs.has("data-accent")).toBe(false);
      expect(vars.size).toBe(0);
    }
  });
});

describe("accent palette WCAG AA invariant across 0..359°", () => {
  const signaturePath = path.resolve(import.meta.dirname, "../src/lib/theme/signature.css");
  const signatureCss = fs.readFileSync(signaturePath, "utf8");
  function oklchToLinearRgb(L: number, C: number, hDeg: number): [number, number, number] {
    const h = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(h);
    const b = C * Math.sin(h);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    const clip = (x: number) => Math.min(1, Math.max(0, x));
    return [
      clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      clip(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }

  function luminance([r, g, b]: [number, number, number]): number {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(c1: [number, number, number], c2: [number, number, number]): number {
    const a = luminance(c1);
    const b = luminance(c2);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  function blend(
    top: [number, number, number],
    alpha: number,
    bot: [number, number, number],
  ): [number, number, number] {
    return [
      top[0] * alpha + bot[0] * (1 - alpha),
      top[1] * alpha + bot[1] * (1 - alpha),
      top[2] * alpha + bot[2] * (1 - alpha),
    ];
  }

  function parseBlock(selector: string): Record<string, { L: number; C: number; alpha: number }> {
    const idx = signatureCss.indexOf(selector);
    expect(idx).toBeGreaterThanOrEqual(0);
    const end = signatureCss.indexOf("}", idx);
    const body = signatureCss.slice(idx, end);
    const out: Record<string, { L: number; C: number; alpha: number }> = {};
    for (const line of body.split("\n")) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const key = line.slice(0, colon).trim();
      const val = line.slice(colon + 1);
      if (!key.startsWith("--") || !val.includes("var(--accent-hue)")) continue;
      const start = val.indexOf("oklch(");
      const endParen = val.lastIndexOf(")");
      if (start < 0 || endParen < 0) continue;
      const parts = val.slice(start + 6, endParen).replaceAll("/", " ").trim().split(/\s+/);
      const L = Number(parts[0]);
      const C = Number(parts[1]);
      const alphaPart = parts[3];
      const alpha = alphaPart && alphaPart.endsWith("%") ? Number(alphaPart.slice(0, -1)) / 100 : 1;
      if (Number.isFinite(L) && Number.isFinite(C)) out[key] = { L, C, alpha };
    }
    return out;
  }

  it("keeps foreground, links, and container text >= 4.5:1 across all 360 hues", () => {
    const specs: Array<{
      label: string;
      selector: string;
      bg: [number, number, number];
      surface: [number, number, number];
      primaryFg?: [number, number];
    }> = [
      {
        label: "apple/dark",
        selector: ':root[data-accent][data-theme="apple"][data-mode="dark"]',
        bg: [0, 0, 0],
        surface: [0.226, 0.002, 286],
        primaryFg: [0.14, 0.02],
      },
      {
        label: "apple/light",
        selector: ':root[data-accent][data-theme="apple"][data-mode="light"]',
        bg: [0.953, 0.006, 286],
        surface: [1, 0, 0],
        primaryFg: [0.99, 0.002],
      },
      {
        label: "pixel/dark",
        selector: ':root[data-accent][data-theme="pixel"][data-mode="dark"]',
        bg: [0.145, 0.008, 272],
        surface: [0.21, 0.010, 272],
        primaryFg: [0.20, 0.04],
      },
      {
        label: "pixel/light",
        selector: ':root[data-accent][data-theme="pixel"][data-mode="light"]',
        bg: [0.958, 0.006, 272],
        surface: [1, 0, 0],
        primaryFg: [0.99, 0.002],
      },
      {
        label: "voxel/dark",
        selector: ':root[data-accent][data-theme="voxel"][data-mode="dark"]',
        bg: [0.205, 0.012, 268],
        surface: [0.275, 0.016, 268],
        primaryFg: [0.16, 0.02],
      },
      {
        label: "voxel/light",
        selector: ':root[data-accent][data-theme="voxel"][data-mode="light"]',
        bg: [0.90, 0.004, 260],
        surface: [0.827, 0, 0],
        primaryFg: [0.99, 0.002],
      },
      {
        label: "classic/dark",
        selector: ':root[data-accent][data-mode="dark"]:not([data-theme="apple"]):not([data-theme="pixel"]):not([data-theme="voxel"])',
        bg: [0.17, 0.014, 258],
        surface: [0.21, 0.016, 258],
      },
      {
        label: "classic/light",
        selector: ':root[data-accent][data-mode="light"]:not([data-theme="apple"]):not([data-theme="pixel"]):not([data-theme="voxel"])',
        bg: [0.976, 0.004, 250],
        surface: [1, 0, 0],
      },
    ];

    for (const spec of specs) {
      const tokens = parseBlock(spec.selector);
      const bg = oklchToLinearRgb(...spec.bg);
      const surface = oklchToLinearRgb(...spec.surface);
      for (let h = 0; h < 360; h++) {
        if (spec.primaryFg && tokens["--primary"]) {
          const p = oklchToLinearRgb(tokens["--primary"].L, tokens["--primary"].C, h);
          const fg = oklchToLinearRgb(spec.primaryFg[0], spec.primaryFg[1], h);
          expect(contrast(p, fg), `${spec.label} primary-fg h=${h}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(p, bg), `${spec.label} primary on bg h=${h}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(p, surface), `${spec.label} primary on surface h=${h}`).toBeGreaterThanOrEqual(4.5);
        }
        if (tokens["--prose-link"]) {
          const link = oklchToLinearRgb(tokens["--prose-link"].L, tokens["--prose-link"].C, h);
          expect(contrast(link, bg), `${spec.label} link on bg h=${h}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(link, surface), `${spec.label} link on surface h=${h}`).toBeGreaterThanOrEqual(4.5);
        }
        if (tokens["--prose-link-hover"]) {
          const hover = oklchToLinearRgb(tokens["--prose-link-hover"].L, tokens["--prose-link-hover"].C, h);
          expect(contrast(hover, bg), `${spec.label} link-hover on bg h=${h}`).toBeGreaterThanOrEqual(4.5);
        }
        if (tokens["--primary-container"] && tokens["--primary-container-foreground"]) {
          const cont = oklchToLinearRgb(tokens["--primary-container"].L, tokens["--primary-container"].C, h);
          const contBg = blend(cont, tokens["--primary-container"].alpha, surface);
          const contFg = oklchToLinearRgb(tokens["--primary-container-foreground"].L, tokens["--primary-container-foreground"].C, h);
          expect(contrast(contFg, contBg), `${spec.label} container-fg h=${h}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
