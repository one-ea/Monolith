import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

/**
 * 解析单条 SARIF 2.1.0 结果的有效 severity 级别：
 * 1. 优先读取结果自身的 `res.level`；
 * 2. 若省略，则按 `rule.toolComponent.index`（driver 或 extension）+ `rule.index`/`ruleIndex`/`rule.id`/`ruleId`
 *    查找规则的 `defaultConfiguration.level`；
 * 3. 若均未定义，按 SARIF 2.1.0 规范回退为 `"warning"`。
 */
export function resolveSarifResultLevel(result, run) {
  if (typeof result?.level === "string" && result.level.length > 0) {
    return result.level;
  }

  const ruleRef = result?.rule;
  const driverRules = Array.isArray(run?.tool?.driver?.rules) ? run.tool.driver.rules : [];
  const extensions = Array.isArray(run?.tool?.extensions) ? run.tool.extensions : [];

  let matchedRule = null;
  const componentIdx = ruleRef?.toolComponent?.index;
  const candidateRules =
    typeof componentIdx === "number" && componentIdx >= 0
      ? extensions[componentIdx]?.rules
      : driverRules;

  const ruleIndex =
    typeof ruleRef?.index === "number"
      ? ruleRef.index
      : typeof result?.ruleIndex === "number"
        ? result.ruleIndex
        : null;

  if (Array.isArray(candidateRules) && ruleIndex !== null && candidateRules[ruleIndex]) {
    matchedRule = candidateRules[ruleIndex];
  }

  const ruleId = typeof ruleRef?.id === "string" && ruleRef.id ? ruleRef.id : result?.ruleId;
  if (!matchedRule && typeof ruleId === "string" && ruleId.length > 0) {
    const pools = Array.isArray(candidateRules) && typeof componentIdx === "number"
      ? [candidateRules]
      : [driverRules, ...extensions.map((ext) => ext?.rules)];

    for (const rules of pools) {
      if (!Array.isArray(rules)) continue;
      const found = rules.find((item) => item?.id === ruleId);
      if (found) {
        matchedRule = found;
        break;
      }
    }
  }

  const defaultLevel = matchedRule?.defaultConfiguration?.level;
  if (typeof defaultLevel === "string" && defaultLevel.length > 0) {
    return defaultLevel;
  }

  return "warning";
}

/**
 * 统计目录下的 SARIF 结果，返回 `{ fileCount, totalCount, errors }`。
 */
export function evaluateCodeqlSarifDir(resultsDir) {
  const resolvedDir = path.resolve(resultsDir);
  if (!fs.existsSync(resolvedDir)) {
    return { fileCount: 0, totalCount: 0, errors: [] };
  }

  const sarifFiles = fs
    .readdirSync(resolvedDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sarif"))
    .map((entry) => entry.name)
    .sort();

  const errors = [];
  let totalCount = 0;

  for (const fileName of sarifFiles) {
    const filePath = path.join(resolvedDir, fileName);
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    for (const run of doc?.runs || []) {
      for (const result of run?.results || []) {
        totalCount += 1;
        const level = resolveSarifResultLevel(result, run);
        if (level === "error") {
          const loc = result?.locations?.[0]?.physicalLocation?.artifactLocation?.uri || "unknown";
          const line = result?.locations?.[0]?.physicalLocation?.region?.startLine || 0;
          const ruleId = result?.rule?.id || result?.ruleId || "unknown-rule";
          const message = result?.message?.text || "";
          errors.push({ file: fileName, ruleId, loc, line, message });
        }
      }
    }
  }

  return { fileCount: sarifFiles.length, totalCount, errors };
}

function main() {
  const targetDir = process.argv[2] || "../results";
  const summary = evaluateCodeqlSarifDir(targetDir);
  for (const err of summary.errors) {
    console.error(`[CodeQL error] ${err.ruleId} at ${err.loc}:${err.line}: ${err.message}`);
  }
  console.log(
    `CodeQL fork PR summary (${summary.fileCount} sarif files): ${summary.totalCount} total results, ${summary.errors.length} error-level results.`,
  );
  if (summary.errors.length > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main();
}
