import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_ROOT_FILES,
  ALLOWED_TOP_LEVEL_DIRS,
  evaluateTrackedPaths,
  findEmptyDirectories,
  normalizeRepoPath,
  normalizeWindowsInputPath,
  parseGitNullSeparatedPaths,
} from "../../scripts/check-push-boundaries.mjs";

describe("check-push-boundaries", () => {
  it("accepts all registered root files and allowed top-level directories", () => {
    const validPaths = [
      ...ALLOWED_ROOT_FILES,
      "client/src/App.tsx",
      "client/functions/_middleware.ts",
      "client/public/favicon.svg",
      "server/src/index.ts",
      "server/src/migrations/0001_init.sql",
      "server/test/search.test.ts",
      "packages/seo-core/src/index.ts",
      "scripts/check-push-boundaries.mjs",
      "docs/brand.md",
      ".github/workflows/ci.yml",
      "server/.env.example",
    ];

    expect(evaluateTrackedPaths(validPaths)).toEqual([]);
    expect(ALLOWED_ROOT_FILES.has("CODE_OF_CONDUCT.md")).toBe(true);
    expect(ALLOWED_TOP_LEVEL_DIRS.has("client")).toBe(true);
    expect(ALLOWED_TOP_LEVEL_DIRS.has("server")).toBe(true);
  });

  it("preserves literal backslashes in Git paths while offering explicit Windows path normalization", () => {
    expect(normalizeRepoPath("./client/src/App.tsx")).toBe("client/src/App.tsx");
    expect(normalizeWindowsInputPath(".\\client\\src\\App.tsx")).toBe("client/src/App.tsx");
    expect(evaluateTrackedPaths([normalizeWindowsInputPath("client\\src\\App.tsx")])).toEqual([]);

    // POSIX 下根目录中含字面反斜杠的文件名（如 docs\note.md）不得被误判为 docs/ 下的合法路径
    const literalBackslash = evaluateTrackedPaths(["docs\\note.md"]);
    expect(literalBackslash).toEqual([
      expect.objectContaining({ path: "docs\\note.md", rule: "unregistered-root-file" }),
    ]);

    const normalizedIde = evaluateTrackedPaths([normalizeWindowsInputPath(".vscode\\settings.json")]);
    expect(normalizedIde).toHaveLength(1);
    expect(normalizedIde[0]?.rule).toBe("ide-os-clutter");
  });

  it("blocks secrets, certs, AI local contexts, IDE files, and non-npm lockfiles", () => {
    const cases: Array<[string, string]> = [
      [".env", "env-secret"],
      ["server/.env.production", "env-secret"],
      ["server/.env.local", "env-secret"],
      ["server/.envrc", "env-secret"],
      ["server/.dev.vars", "dev-vars"],
      ["server/.dev.vars.local", "dev-vars"],
      ["certs/server.pem", "private-cert-key"],
      ["server/private.key", "private-cert-key"],
      [".agents/rules/08-security-and-push.md", "ai-context-dir"],
      [".claude/settings.json", "ai-context-dir"],
      [".codex/rules/01.md", "ai-context-dir"],
      [".cursor/rules/foo.mdc", "ai-context-dir"],
      [".windsurf/rules.md", "ai-context-dir"],
      [".impeccable/hook.cache.json", "ai-context-dir"],
      ["AGENTS.md", "ai-context-file"],
      ["CLAUDE.md", "ai-context-file"],
      ["GEMINI.md", "ai-context-file"],
      ["opencode.json", "ai-context-file"],
      ["skills-lock.json", "ai-context-file"],
      ["scripts/maintain-agent-context.mjs", "ai-context-file"],
      ["scripts/maintain-codex-context.mjs", "ai-context-file"],
      [".vscode/settings.json", "ide-os-clutter"],
      [".idea/workspace.xml", "ide-os-clutter"],
      ["monolith.code-workspace", "ide-os-clutter"],
      ["client/.DS_Store", "ide-os-clutter"],
      ["pnpm-lock.yaml", "non-npm-lockfile"],
      ["yarn.lock", "non-npm-lockfile"],
      ["bun.lockb", "non-npm-lockfile"],
      ["client/node_modules/react/index.js", "node-modules"],
      ["client/dist/index.html", "build-and-runtime-artifacts"],
      ["client/.wrangler/tmp/a.js", "build-and-runtime-artifacts"],
      ["eslint-client.sarif", "build-and-runtime-artifacts"],
      ["server/local.sqlite", "build-and-runtime-artifacts"],
      ["server/local.sqlite3", "build-and-runtime-artifacts"],
      ["server/local.sqlite3-wal", "build-and-runtime-artifacts"],
      ["tmp/probe.mjs", "temp-and-worktree"],
      ["tmp-pages-state/d1.json", "temp-and-worktree"],
      ["tests/output/report.json", "temp-and-worktree"],
      [".worktrees/pr-1/README.md", "temp-and-worktree"],
      ["debug.log", "temp-and-worktree"],
    ];

    for (const [samplePath, expectedRule] of cases) {
      const result = evaluateTrackedPaths([samplePath]);
      expect(result, `Expected ${samplePath} to match ${expectedRule}`).toHaveLength(1);
      expect(result[0]?.rule).toBe(expectedRule);
    }
  });

  it("parses NUL-delimited git output including non-ASCII filenames without quoting issues", () => {
    const rawGitOutput = "docs/说明.md\0client/src/App.tsx\0server/.envrc\0";
    const parsed = parseGitNullSeparatedPaths(rawGitOutput);
    expect(parsed).toEqual(["docs/说明.md", "client/src/App.tsx", "server/.envrc"]);

    const violations = evaluateTrackedPaths(parsed);
    expect(violations).toEqual([
      expect.objectContaining({ path: "server/.envrc", rule: "env-secret" }),
    ]);
  });

  it("blocks unregistered top-level directories and stray root files", () => {
    const violations = evaluateTrackedPaths(["scratch/demo.ts", "random-notes.txt"]);
    expect(violations).toEqual([
      expect.objectContaining({ path: "scratch/demo.ts", rule: "unregistered-top-level-dir" }),
      expect.objectContaining({ path: "random-notes.txt", rule: "unregistered-root-file" }),
    ]);
  });

  it("detects empty leaf and cascading empty parent directories while ignoring .git and node_modules", () => {
    const root = path.resolve("virtual-repo");
    const tree = new Map<string, Array<{ name: string; isDirectory: () => boolean }>>([
      [
        root,
        [
          { name: ".git", isDirectory: () => true },
          { name: "node_modules", isDirectory: () => true },
          { name: "client", isDirectory: () => true },
          { name: "server", isDirectory: () => true },
        ],
      ],
      [
        path.join(root, "client"),
        [
          { name: "src", isDirectory: () => true },
          { name: ".wrangler", isDirectory: () => true },
        ],
      ],
      [path.join(root, "client", "src"), [{ name: "App.tsx", isDirectory: () => false }]],
      [path.join(root, "client", ".wrangler"), [{ name: "tmp", isDirectory: () => true }]],
      [path.join(root, "client", ".wrangler", "tmp"), []],
      [path.join(root, "server"), [{ name: "empty-sub", isDirectory: () => true }]],
      [path.join(root, "server", "empty-sub"), []],
    ]);

    const mockReadDir = (dir: string) => tree.get(dir) ?? [];
    const empty = findEmptyDirectories(root, mockReadDir as never);

    expect(empty).toEqual(["client/.wrangler/tmp", "client/.wrangler", "server/empty-sub", "server"]);
  });
});
