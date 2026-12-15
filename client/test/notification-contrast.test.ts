import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  INLINE_ERROR_TEXT_CLASS,
  LoadErrorNotice,
  REQUIRED_MARK_CLASS,
  StatusBanner,
} from "../src/components/status-notice";

const CLIENT_SRC_DIR = path.resolve(import.meta.dirname, "../src");

function readClientFile(relativePath: string): string {
  const fullPath = path.resolve(CLIENT_SRC_DIR, relativePath);
  if (!fullPath.startsWith(CLIENT_SRC_DIR + path.sep)) {
    throw new Error(`Unexpected path outside client/src: ${relativePath}`);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fullPath 已校验位于 CLIENT_SRC_DIR 内
  return fs.readFileSync(fullPath, "utf8");
}

function extractClasses(html: string): string[] {
  const tokens: string[] = [];
  for (const match of html.matchAll(/class="([^"]+)"/g)) {
    tokens.push(...match[1].split(/\s+/).filter(Boolean));
  }
  return tokens;
}

describe("public notification contrast regression guard", () => {
  it("renders accessible light and dark text classes on load error notices", () => {
    const html = renderToStaticMarkup(
      createElement(LoadErrorNotice, { message: "加载失败", onRetry: () => {} }),
    );
    const classes = extractClasses(html);

    expect(html).toContain('role="alert"');
    expect(classes).toContain("text-red-700");
    expect(classes).toContain("dark:text-red-300");
    expect(classes).toContain("dark:border-red-500/25");
    expect(classes).not.toContain("text-red-500/80");
    expect(classes).not.toContain("text-red-500");
    expect(classes).not.toContain("text-red-400");
    expect(classes).toContain("min-h-[44px]");
    expect(classes).not.toContain("h-[38px]");
  });

  it("renders accessible light and dark classes on success and error status banners", () => {
    const successHtml = renderToStaticMarkup(
      createElement(StatusBanner, { tone: "success", children: "提交成功" }),
    );
    const successClasses = extractClasses(successHtml);
    expect(successClasses).toContain("text-emerald-700");
    expect(successClasses).toContain("dark:text-emerald-300");
    expect(successClasses).toContain("dark:border-emerald-500/20");
    expect(successClasses).not.toContain("text-emerald-500");
    expect(successClasses).not.toContain("text-emerald-600");

    const errorHtml = renderToStaticMarkup(
      createElement(StatusBanner, { tone: "error", children: "提交失败" }),
    );
    const errorClasses = extractClasses(errorHtml);
    expect(errorClasses).toContain("text-red-700");
    expect(errorClasses).toContain("dark:text-red-300");
    expect(errorClasses).toContain("dark:border-red-500/25");
    expect(errorClasses).not.toContain("text-red-500");
    expect(errorClasses).not.toContain("text-red-400");

    expect(INLINE_ERROR_TEXT_CLASS.split(/\s+/)).toEqual(["text-red-700", "dark:text-red-300"]);
    expect(REQUIRED_MARK_CLASS.split(/\s+/)).toEqual(["text-red-700", "dark:text-red-400"]);
  });

function hasLegacyLowContrastClass(source: string, tokens: string[]): boolean {
  return tokens.some((token) => source.includes(token));
}

  it("wires friends, guestbook, and comments pages to shared contrast-safe notice primitives", () => {
    const friendsSource = readClientFile("pages/friends.tsx");
    expect(friendsSource).toContain("<LoadErrorNotice");
    expect(friendsSource).toContain("<StatusBanner");
    expect(
      hasLegacyLowContrastClass(friendsSource, ["text-red-400", "text-red-500", "text-emerald-400", "text-emerald-500"]),
    ).toBe(false);

    const guestbookSource = readClientFile("pages/guestbook.tsx");
    expect(guestbookSource).toContain("INLINE_ERROR_TEXT_CLASS");
    expect(guestbookSource).toContain("<StatusBanner");
    expect(
      hasLegacyLowContrastClass(guestbookSource, [
        "text-red-400",
        "text-red-500",
        "text-red-600",
        "text-emerald-400",
        "text-emerald-500",
        "text-emerald-600",
      ]),
    ).toBe(false);

    const commentsSource = readClientFile("components/comments.tsx");
    expect(commentsSource).toContain("REQUIRED_MARK_CLASS");
    expect(commentsSource).toContain("<StatusBanner");
    expect(hasLegacyLowContrastClass(commentsSource, ["text-red-400", "text-red-500"])).toBe(false);
  });
});
