import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const requiredBins = ["node", "npm"];
const optionalBins = ["rg", "gh", "sqlite3", "psql", "turso"];
const workspaceBins = ["tsc", "eslint", "vite", "wrangler"];
const devVarsPath = "server/.dev.vars";
const DEFAULT_MIN_NODE = "22.19.0";

export function parseSemverTuple(rawVersion) {
  const match = String(rawVersion || "").trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

export function extractMinNodeVersion(engineRange) {
  const match = String(engineRange || "").match(/(\d+(?:\.\d+){0,2})/);
  return match ? match[1] : DEFAULT_MIN_NODE;
}

export function satisfiesMinNodeVersion(currentVersion, minVersion) {
  const current = parseSemverTuple(currentVersion);
  const minimum = parseSemverTuple(minVersion);
  if (!current || !minimum) return false;
  for (let i = 0; i < 3; i += 1) {
    if (current[i] > minimum[i]) return true;
    if (current[i] < minimum[i]) return false;
  }
  return true;
}

export function readEngineNodeConstraint(pkgPath = "package.json") {
  if (!existsSync(pkgPath)) return `>=${DEFAULT_MIN_NODE}`;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    return pkg?.engines?.node || `>=${DEFAULT_MIN_NODE}`;
  } catch {
    return `>=${DEFAULT_MIN_NODE}`;
  }
}

function run(command, args = []) {
  return spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: process.platform === "win32",
  });
}

function commandOutput(command, args = []) {
  const result = run(command, args);
  return result.status === 0 ? (result.stdout || result.stderr || "").trim() : "";
}

function hasCommand(command) {
  const probe = process.platform === "win32"
    ? run("where", [command])
    : run("which", [command]);
  return probe.status === 0;
}

function checkBinFile(name) {
  const binPath = `node_modules/.bin/${name}`;
  const isWin = process.platform === "win32";
  const effectivePath = isWin && existsSync(`${binPath}.cmd`) ? `${binPath}.cmd` : binPath;
  if (!existsSync(effectivePath)) return { name, status: "missing", detail: binPath };

  const stat = lstatSync(effectivePath);
  if (stat.isSymbolicLink()) return { name, status: "ok", detail: "symlink" };
  if (stat.size === 0) return { name, status: "broken", detail: "0-byte shim" };
  if (isWin || (stat.mode & 0o111)) return { name, status: "ok", detail: "executable" };
  return { name, status: "broken", detail: "not executable" };
}

function readNvmrc() {
  return existsSync(".nvmrc") ? readFileSync(".nvmrc", "utf8").trim() : "";
}

function hasDevVar(name) {
  if (!existsSync(devVarsPath)) return false;
  const content = readFileSync(devVarsPath, "utf8");
  return new RegExp(`^${name}=.+`, "m").test(content);
}

function main() {
  const problems = [];
  const warnings = [];

  for (const bin of requiredBins) {
    if (!hasCommand(bin)) problems.push(`缺少必需命令: ${bin}`);
  }

  const nodeVersion = commandOutput("node", ["--version"]);
  const npmVersion = commandOutput("npm", ["--version"]);
  const nvmrc = readNvmrc();
  const engineConstraint = readEngineNodeConstraint();
  const minNodeVersion = extractMinNodeVersion(engineConstraint);

  if (nodeVersion && !satisfiesMinNodeVersion(nodeVersion, minNodeVersion)) {
    problems.push(
      `当前 Node ${nodeVersion} 低于 package.json engines.node (${engineConstraint})，Wrangler 等工具要求 Node >= ${minNodeVersion}`,
    );
  }

  if (nodeVersion && nvmrc && !nodeVersion.startsWith(`v${nvmrc}.`)) {
    warnings.push(`当前 Node ${nodeVersion} 与 .nvmrc (${nvmrc}) 不一致，建议执行 nvm use`);
  }

  if (!existsSync("node_modules")) {
    problems.push("缺少 node_modules，请执行 npm ci");
  } else {
    for (const bin of workspaceBins) {
      const result = checkBinFile(bin);
      if (result.status === "missing") problems.push(`缺少本地 CLI: ${result.detail}`);
      if (result.status === "broken") problems.push(`本地 CLI 异常: ${result.name} (${result.detail})，请执行 npm ci`);
    }
  }

  if (!existsSync(devVarsPath)) {
    problems.push(`缺少 ${devVarsPath}`);
  } else {
    for (const key of ["ADMIN_PASSWORD", "JWT_SECRET"]) {
      if (!hasDevVar(key)) problems.push(`${devVarsPath} 缺少 ${key}`);
    }
  }

  for (const bin of optionalBins) {
    if (!hasCommand(bin)) warnings.push(`可选命令未安装: ${bin}`);
  }

  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  if (accountId && !/^[0-9a-f]{32}$/i.test(accountId)) {
    problems.push("CLOUDFLARE_ACCOUNT_ID 格式无效：需要 32 位十六进制 Account ID");
  }

  const cloudflareTokenReady = Boolean(process.env.CLOUDFLARE_API_TOKEN);
  const wranglerConfigCandidates = [
    `${process.env.HOME || process.env.USERPROFILE || ""}/.config/.wrangler/config/default.toml`,
    `${process.env.APPDATA || ""}/xdg.config/.wrangler/config/default.toml`,
    `${process.env.XDG_CONFIG_HOME || ""}/.wrangler/config/default.toml`,
  ].filter(Boolean);
  const wranglerOAuthReady = wranglerConfigCandidates.some((candidate) => existsSync(candidate));
  if (!cloudflareTokenReady && !wranglerOAuthReady) {
    warnings.push("Cloudflare 认证未就绪；本地开发可先跳过，部署前需 wrangler login 或配置 CLOUDFLARE_API_TOKEN");
  } else if (!accountId) {
    warnings.push("未设置 CLOUDFLARE_ACCOUNT_ID；部署脚本会从 wrangler 登录态自动识别，多账户时需显式指定");
  }

  console.log("Monolith local environment");
  console.log(`Node: ${nodeVersion || "missing"}${nvmrc ? ` (.nvmrc: ${nvmrc})` : ""} · required: ${engineConstraint}`);
  console.log(`npm:  ${npmVersion || "missing"}`);
  console.log("");

  if (problems.length === 0) {
    console.log("[ok] 本地开发必需项已就绪。");
  } else {
    console.log("[fail] 本地开发必需项缺失或异常:");
    for (const problem of problems) console.log(`- ${problem}`);
  }

  if (warnings.length > 0) {
    console.log("");
    console.log("[warn] 可选项或环境提示:");
    for (const warning of warnings) console.log(`- ${warning}`);
  }

  process.exit(problems.length === 0 ? 0 : 1);
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
