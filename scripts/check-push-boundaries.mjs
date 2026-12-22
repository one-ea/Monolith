import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

export const ALLOWED_TOP_LEVEL_DIRS = new Set([
  ".github",
  "client",
  "docs",
  "packages",
  "scripts",
  "server",
]);

export const ALLOWED_ROOT_FILES = new Set([
  ".coderabbit.yaml",
  ".editorconfig",
  ".gitignore",
  ".gitleaks.toml",
  ".nvmrc",
  ".release-please-manifest.json",
  "CHANGELOG.md",
  "CODE_OF_CONDUCT.md",
  "CONTRIBUTING.md",
  "LICENSE",
  "PRIVACY.md",
  "README.md",
  "SECURITY.md",
  "package-lock.json",
  "package.json",
  "release-please-config.json",
  "skills-lock.json",
  "vitest.config.mts",
]);

export const FORBIDDEN_RULES = [
  {
    id: "env-secret",
    reason: "环境变量文件（.env*，含 .envrc 等）可能包含密钥（仅允许 .env.example）",
    test: (p) => /(?:^|\/)\.env[^/]*$/i.test(p) && !/(?:^|\/)\.env\.example$/i.test(p),
  },
  {
    id: "dev-vars",
    reason: "Wrangler 本地密钥文件禁止入库",
    test: (p) => /(?:^|\/)\.dev\.vars(?:\..+)?$/i.test(p),
  },
  {
    id: "private-cert-key",
    reason: "私钥或证书文件禁止入库",
    test: (p) => /\.(?:pem|key|p12|pfx|jks)$/i.test(p),
  },
  {
    id: "ai-context-dir",
    reason: "本机 AI 代理上下文目录禁止入库",
    test: (p) =>
      /(?:^|\/)\.(?:agents|claude|codex|cursor|windsurf|serena|impeccable)(?:\/|$)/i.test(p),
  },
  {
    id: "ai-context-file",
    reason: "本机 AI 入口与维护脚本禁止入库",
    test: (p) =>
      /^(?:AGENTS|CLAUDE|GEMINI)\.md$/i.test(p) ||
      /^opencode\.json$/i.test(p) ||
      /^scripts\/maintain-(?:agent|codex)-context\.mjs$/i.test(p),
  },
  {
    id: "ide-os-clutter",
    reason: "IDE 配置与操作系统临时文件禁止入库",
    test: (p) =>
      /(?:^|\/)\.(?:vscode|idea)(?:\/|$)/i.test(p) ||
      /(?:^|\/)(?:\.DS_Store|Thumbs\.db)$/i.test(p) ||
      /\.(?:code-workspace|swp|swo)$/i.test(p) ||
      /~$/.test(p),
  },
  {
    id: "non-npm-lockfile",
    reason: "仓库使用 npm workspaces，仅保留 package-lock.json",
    test: (p) => /(?:^|\/)(?:pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i.test(p),
  },
  {
    id: "node-modules",
    reason: "node_modules 依赖目录禁止入库",
    test: (p) => /(?:^|\/)node_modules(?:\/|$)/i.test(p),
  },
  {
    id: "build-and-runtime-artifacts",
    reason: "构建产物、Wrangler 运行态、覆盖率或 SARIF 扫描产物禁止入库",
    test: (p) =>
      /(?:^|\/)(?:dist|build|\.wrangler|\.vite|\.cache|coverage|playwright-report|test-results)(?:\/|$)/i.test(
        p,
      ) ||
      /(?:^|\/)eslint-[^/]+\.sarif$/i.test(p) ||
      /\.(?:sqlite[^/]*|db)$/i.test(p),
  },
  {
    id: "temp-and-worktree",
    reason: "临时验证产物、日志与 worktree 目录禁止入库",
    test: (p) =>
      /(?:^|\/)(?:tmp|tmp-pages-state|\.playwright-mcp|\.wiki-tmp|\.worktrees)(?:\/|$)/i.test(p) ||
      /^tests\/output(?:\/|$)/i.test(p) ||
      /\.(?:log|bak|orig)$/i.test(p),
  },
];

export function normalizeRepoPath(rawPath) {
  // Git 在各平台内部统一使用 "/" 作为目录分隔符；保留字面反斜杠，防止 POSIX 根目录文件（如 "docs\\note.md"）被误判为允许目录路径。
  return String(rawPath).replace(/^\.\//, "").trim();
}

export function normalizeWindowsInputPath(rawPath) {
  return normalizeRepoPath(String(rawPath).replaceAll("\\", "/"));
}

export function evaluateTrackedPaths(paths) {
  const violations = [];
  const seen = new Set();

  for (const raw of paths) {
    const p = normalizeRepoPath(raw);
    if (!p || seen.has(p)) continue;
    seen.add(p);

    let matchedForbidden = false;
    for (const rule of FORBIDDEN_RULES) {
      if (rule.test(p)) {
        violations.push({ path: p, rule: rule.id, reason: rule.reason });
        matchedForbidden = true;
        break;
      }
    }
    if (matchedForbidden) continue;

    const slashIndex = p.indexOf("/");
    if (slashIndex === -1) {
      if (!ALLOWED_ROOT_FILES.has(p)) {
        violations.push({
          path: p,
          rule: "unregistered-root-file",
          reason:
            "根目录未登记文件：若为正式根配置请同步登记到 scripts/check-push-boundaries.mjs，否则请移除或加入 .gitignore",
        });
      }
    } else {
      const topDir = p.slice(0, slashIndex);
      if (!ALLOWED_TOP_LEVEL_DIRS.has(topDir)) {
        violations.push({
          path: p,
          rule: "unregistered-top-level-dir",
          reason: `未登记的顶层目录 "${topDir}/"：仅允许 ${[...ALLOWED_TOP_LEVEL_DIRS].join(", ")}`,
        });
      }
    }
  }

  return violations;
}

export function findEmptyDirectories(rootDir, readDir = readdirSync) {
  const empty = [];
  const skipTop = new Set([".git", "node_modules"]);

  function walk(dir, relPrefix) {
    const entries = readDir(dir, { withFileTypes: true });
    let hasFiles = false;
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!relPrefix && skipTop.has(entry.name)) continue;
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        const childHasFiles = walk(path.join(dir, entry.name), rel);
        if (childHasFiles) hasFiles = true;
      } else {
        hasFiles = true;
      }
    }
    if (!hasFiles && relPrefix) {
      empty.push(relPrefix);
    }
    return hasFiles;
  }

  walk(rootDir, "");
  return empty;
}

export function parseGitNullSeparatedPaths(stdout) {
  return String(stdout)
    .split("\0")
    .filter((entry) => entry.length > 0);
}

function runGitNullSeparated(args, cwd) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    shell: false,
  });
  if (result.error) {
    if (result.error.code === "ENOENT") {
      console.error("[error] 未找到 git 命令，请确认 Git 已安装并加入 PATH。");
    } else {
      console.error(`[error] 执行 git 失败：${result.error.message}`);
    }
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[error] git ${args.join(" ")} 失败：${(result.stderr || "").trim()}`);
    process.exit(result.status ?? 1);
  }
  return parseGitNullSeparatedPaths(result.stdout || "");
}

function main() {
  const cwd = process.cwd();
  const checkEmpty = process.argv.includes("--check-empty");

  const tracked = runGitNullSeparated(["ls-files", "-z"], cwd);
  const staged = runGitNullSeparated(
    ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
    cwd,
  );
  const allPaths = [...new Set([...tracked, ...staged])];

  const violations = evaluateTrackedPaths(allPaths);
  const emptyDirs = checkEmpty ? findEmptyDirectories(cwd) : [];

  if (violations.length > 0) {
    console.error(`[push-boundaries] 发现 ${violations.length} 处违规入库/暂存路径：`);
    for (const v of violations) {
      console.error(`  - [${v.rule}] ${v.path} -> ${v.reason}`);
    }
    process.exit(1);
  }

  if (emptyDirs.length > 0) {
    console.error(`[push-boundaries] 发现 ${emptyDirs.length} 个空目录（--check-empty）：`);
    for (const d of emptyDirs) {
      console.error(`  - ${d}/`);
    }
    process.exit(1);
  }

  console.log(
    `[push-boundaries] OK：已校验 ${allPaths.length} 个跟踪/暂存路径，全部符合推送白/黑名单规则${checkEmpty ? "，且无空目录" : ""}。`,
  );
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
