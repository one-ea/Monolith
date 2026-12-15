import { describe, expect, it } from "vitest";
import {
  extractMinNodeVersion,
  parseSemverTuple,
  readEngineNodeConstraint,
  satisfiesMinNodeVersion,
} from "../../scripts/check-local-env.mjs";

describe("check-local-env Node semver enforcement", () => {
  it("extracts minimum version from root package.json engines.node", () => {
    const constraint = readEngineNodeConstraint();
    expect(constraint).toBe(">=22.19.0");
    expect(extractMinNodeVersion(constraint)).toBe("22.19.0");
  });

  it("parses semver versions and rejects Node below 22.19.0 while allowing 22.19.0+", () => {
    expect(parseSemverTuple("v22.18.0")).toEqual([22, 18, 0]);
    expect(satisfiesMinNodeVersion("v22.18.0", "22.19.0")).toBe(false);
    expect(satisfiesMinNodeVersion("v22.18.9", "22.19.0")).toBe(false);
    expect(satisfiesMinNodeVersion("v20.19.5", "22.19.0")).toBe(false);
    expect(satisfiesMinNodeVersion("v22.19.0", "22.19.0")).toBe(true);
    expect(satisfiesMinNodeVersion("v22.20.1", "22.19.0")).toBe(true);
    expect(satisfiesMinNodeVersion("v26.13.1", "22.19.0")).toBe(true);
  });
});
