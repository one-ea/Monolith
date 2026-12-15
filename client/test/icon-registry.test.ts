import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const CLIENT_SRC_DIR = path.resolve(import.meta.dirname, "../src");
const UI_COMPONENTS_DIR = path.resolve(CLIENT_SRC_DIR, "components/ui");
const ICON_REGISTRY_FILE = path.resolve(UI_COMPONENTS_DIR, "icon.tsx");

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 仅扫描固定 client/src 目录下的受控源码
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("client icon registry enforcement", () => {
  it("disallows direct lucide-react imports outside components/ui", () => {
    const violations: string[] = [];
    for (const filePath of walkSourceFiles(CLIENT_SRC_DIR)) {
      const normalized = filePath.replace(/\\/g, "/");
      if (normalized.startsWith(UI_COMPONENTS_DIR.replace(/\\/g, "/") + "/")) {
        continue;
      }
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- filePath 仅来自 walkSourceFiles 遍历的 client/src
      const source = fs.readFileSync(filePath, "utf8");
      if (/from\s+["']lucide-react["']/.test(source)) {
        violations.push(path.relative(CLIENT_SRC_DIR, filePath).replace(/\\/g, "/"));
      }
    }
    expect(violations).toEqual([]);
  });

  it("registers every static <Icon name=... /> key referenced across client/src", () => {
    const iconSource = fs.readFileSync(ICON_REGISTRY_FILE, "utf8");
    const registryMatch = iconSource.match(/const ICON_REGISTRY = \{([\s\S]*?)\} as const/);
    expect(registryMatch).not.toBeNull();

    const registeredKeys = new Set<string>();
    for (const line of registryMatch![1].split("\n")) {
      const match = line.match(/^\s*["']?([a-z0-9-]+)["']?\s*:/);
      if (match) registeredKeys.add(match[1]);
    }
    expect(registeredKeys.size).toBeGreaterThanOrEqual(49);

    const missingKeys: string[] = [];
    for (const filePath of walkSourceFiles(CLIENT_SRC_DIR)) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- filePath 仅来自 walkSourceFiles 遍历的 client/src
      const source = fs.readFileSync(filePath, "utf8");
      const matches = source.matchAll(/<Icon\b[^>]*\bname=["']([^"']+)["']/g);
      for (const match of matches) {
        if (!registeredKeys.has(match[1])) {
          missingKeys.push(`${path.relative(CLIENT_SRC_DIR, filePath).replace(/\\/g, "/")}:${match[1]}`);
        }
      }
    }
    expect(missingKeys).toEqual([]);
  });
});
