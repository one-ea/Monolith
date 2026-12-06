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

  it("does not merge lone surrogates into U+FFFD collisions", async () => {
    // TextEncoder 会把两个都编码成 U+FFFD 字节序列，导致不同的字符串比较相等。
    await expect(secretEquals("Admin-\uD800-2026!", "Admin-\uFFFD-2026!")).resolves.toBe(false);
    await expect(secretEquals("Admin-\uD800-2026!", "Admin-\uD800-2026!")).resolves.toBe(true);
  });
});
