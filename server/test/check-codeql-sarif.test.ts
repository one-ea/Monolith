import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateCodeqlSarifDir, resolveSarifResultLevel } from "../../scripts/check-codeql-sarif.mjs";

const tempDirs: string[] = [];

function createTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "monolith-sarif-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-codeql-sarif", () => {
  it("inherits error level from rule defaultConfiguration via ruleIndex and ruleId", () => {
    const run = {
      tool: {
        driver: {
          rules: [
            { id: "js/xss", defaultConfiguration: { level: "error" } },
            { id: "js/sql-injection", defaultConfiguration: { level: "error" } },
          ],
        },
        extensions: [
          {
            rules: [{ id: "actions/unpinned-tag", defaultConfiguration: { level: "error" } }],
          },
        ],
      },
    };

    expect(resolveSarifResultLevel({ ruleId: "js/xss", ruleIndex: 0 }, run)).toBe("error");
    expect(resolveSarifResultLevel({ ruleId: "js/sql-injection" }, run)).toBe("error");
    expect(
      resolveSarifResultLevel({ rule: { id: "actions/unpinned-tag", index: 0, toolComponent: { index: 0 } } }, run),
    ).toBe("error");
  });

  it("prefers explicit result level over rule defaultConfiguration level", () => {
    const run = {
      tool: {
        driver: {
          rules: [
            { id: "js/high", defaultConfiguration: { level: "error" } },
            { id: "js/medium", defaultConfiguration: { level: "warning" } },
          ],
        },
      },
    };

    expect(resolveSarifResultLevel({ ruleId: "js/high", ruleIndex: 0, level: "warning" }, run)).toBe("warning");
    expect(resolveSarifResultLevel({ ruleId: "js/medium", ruleIndex: 1, level: "error" }, run)).toBe("error");
  });

  it("falls back to warning when both result level and rule defaultConfiguration level are omitted", () => {
    const run = {
      tool: {
        driver: {
          rules: [{ id: "js/no-config" }],
        },
      },
    };

    expect(resolveSarifResultLevel({ ruleId: "js/no-config", ruleIndex: 0 }, run)).toBe("warning");
    expect(resolveSarifResultLevel({ ruleId: "js/unknown" }, run)).toBe("warning");
  });

  it("evaluates SARIF files and flags inherited error findings while allowing warning/note findings", () => {
    const dir = createTempDir();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 仅向受控 os.tmpdir 测试目录写入夹具
    fs.writeFileSync(
      path.join(dir, "results.sarif"),
      JSON.stringify({
        runs: [
          {
            tool: {
              driver: {
                rules: [
                  { id: "js/xss", defaultConfiguration: { level: "error" } },
                  { id: "js/info", defaultConfiguration: { level: "note" } },
                  { id: "js/no-level" },
                ],
              },
            },
            results: [
              {
                ruleId: "js/xss",
                ruleIndex: 0,
                message: { text: "Reflected XSS" },
                locations: [{ physicalLocation: { artifactLocation: { uri: "client/src/app.tsx" }, region: { startLine: 42 } } }],
              },
              {
                ruleId: "js/info",
                ruleIndex: 1,
                message: { text: "Note item" },
              },
              {
                ruleId: "js/no-level",
                ruleIndex: 2,
                message: { text: "Fallback warning" },
              },
              {
                ruleId: "js/xss",
                ruleIndex: 0,
                level: "warning",
                message: { text: "Downgraded finding" },
              },
            ],
          },
        ],
      }),
    );

    const summary = evaluateCodeqlSarifDir(dir);
    expect(summary.fileCount).toBe(1);
    expect(summary.totalCount).toBe(4);
    expect(summary.errors).toEqual([
      {
        file: "results.sarif",
        ruleId: "js/xss",
        loc: "client/src/app.tsx",
        line: 42,
        message: "Reflected XSS",
      },
    ]);
  });
});
