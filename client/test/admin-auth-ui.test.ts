import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADMIN_LOGIN_ERROR,
  canSubmitAdminLogin,
  classifyAdminLoginError,
  resolveTurnstileSitekey,
} from "../src/lib/admin-auth-ui";

describe("admin-auth-ui helpers", () => {
  it("resolves Turnstile sitekey only when enabled and non-empty", () => {
    expect(resolveTurnstileSitekey(null)).toBe("");
    expect(resolveTurnstileSitekey({ turnstile_enabled: "false", turnstile_sitekey: "0x123" })).toBe("");
    expect(resolveTurnstileSitekey({ turnstile_enabled: "true", turnstile_sitekey: "   " })).toBe("");
    expect(resolveTurnstileSitekey({ turnstile_enabled: "true", turnstile_sitekey: "  0x4AAA  " })).toBe("0x4AAA");
  });

  it("gates submission on non-empty password and Turnstile token when required", () => {
    expect(canSubmitAdminLogin({ password: "", loading: false, turnstileRequired: false, turnstileToken: "" })).toBe(false);
    expect(canSubmitAdminLogin({ password: "   ", loading: false, turnstileRequired: false, turnstileToken: "" })).toBe(true);
    expect(canSubmitAdminLogin({ password: "secret", loading: true, turnstileRequired: false, turnstileToken: "" })).toBe(false);
    expect(canSubmitAdminLogin({ password: "secret", loading: false, turnstileRequired: true, turnstileToken: "" })).toBe(false);
    expect(canSubmitAdminLogin({ password: "secret", loading: false, turnstileRequired: true, turnstileToken: "tok" })).toBe(true);
  });

  it("preserves Turnstile errors without falsely reporting wrong password or wiping input", () => {
    const reqErr = Object.assign(new Error("请先完成人机验证"), { code: "turnstile_required" });
    expect(classifyAdminLoginError(reqErr, { turnstileRequired: false, sentTurnstileToken: false })).toEqual({
      message: "请先完成人机验证",
      shouldResetTurnstile: true,
      shouldReloadSettings: true,
      shouldClearPassword: false,
    });

    const invalidErr = Object.assign(new Error("人机验证未通过，请重试"), { code: "turnstile_invalid" });
    expect(classifyAdminLoginError(invalidErr, { turnstileRequired: true, sentTurnstileToken: true })).toEqual({
      message: "人机验证未通过，请重试",
      shouldResetTurnstile: true,
      shouldReloadSettings: false,
      shouldClearPassword: false,
    });
  });

  it("resets single-use Turnstile token on wrong password when Turnstile was submitted", () => {
    const wrongPass = new Error("密码错误");
    expect(classifyAdminLoginError(wrongPass, { turnstileRequired: true, sentTurnstileToken: true })).toEqual({
      message: "密码错误",
      shouldResetTurnstile: true,
      shouldReloadSettings: false,
      shouldClearPassword: true,
    });

    expect(classifyAdminLoginError(wrongPass, { turnstileRequired: false, sentTurnstileToken: false })).toEqual({
      message: "密码错误",
      shouldResetTurnstile: false,
      shouldReloadSettings: false,
      shouldClearPassword: true,
    });
  });

  it("surfaces rate-limit, server-config, and unknown errors without wiping password", () => {
    const rateLimit = new Error("尝试次数过多，请稍后再试");
    expect(classifyAdminLoginError(rateLimit, { turnstileRequired: false, sentTurnstileToken: false })).toEqual({
      message: "尝试次数过多，请稍后再试",
      shouldResetTurnstile: false,
      shouldReloadSettings: false,
      shouldClearPassword: false,
    });

    const secretMissing = Object.assign(new Error("已开启登录人机验证，但 Workers 未配置 TURNSTILE_SECRET"), {
      code: "turnstile_secret_missing",
    });
    expect(classifyAdminLoginError(secretMissing, { turnstileRequired: true, sentTurnstileToken: true })).toEqual({
      message: "已开启登录人机验证，但 Workers 未配置 TURNSTILE_SECRET",
      shouldResetTurnstile: true,
      shouldReloadSettings: false,
      shouldClearPassword: false,
    });

    expect(classifyAdminLoginError(new Error(""), { turnstileRequired: false, sentTurnstileToken: false })).toEqual({
      message: DEFAULT_ADMIN_LOGIN_ERROR,
      shouldResetTurnstile: false,
      shouldReloadSettings: false,
      shouldClearPassword: false,
    });
  });
});
