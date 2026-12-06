import { describe, expect, it } from "vitest";
import { secretEquals } from "./secret-compare";

describe("secretEquals", () => {
  it("accepts an identical secret", async () => {
    await expect(secretEquals("hunter2", "hunter2")).resolves.toBe(true);
  });

  it("rejects a different secret, including prefixes and different lengths", async () => {
    await expect(secretEquals("hunter2", "hunter3")).resolves.toBe(false);
    await expect(secretEquals("hunter2", "hunter")).resolves.toBe(false);
    await expect(secretEquals("hunter", "hunter2")).resolves.toBe(false);
    await expect(secretEquals("", "hunter2")).resolves.toBe(false);
  });

  it("handles non-ASCII secrets", async () => {
    await expect(secretEquals("密码✓", "密码✓")).resolves.toBe(true);
    await expect(secretEquals("密码✓", "密码✗")).resolves.toBe(false);
  });
});
