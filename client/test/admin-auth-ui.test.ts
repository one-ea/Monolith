import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADMIN_LOGIN_ERROR,
  canSubmitAdminLogin,
  classifyAdminLoginError,
  createTurnstileScriptLoader,
  resolveTurnstileSitekey,
  type ScriptElementLike,
} from "../src/lib/admin-auth-ui";

function createFakeHost() {
  const scripts: FakeScript[] = [];
  let apiReady = false;

  class FakeScript implements ScriptElementLike {
    src = "";
    async = false;
    dataset: Record<string, string | undefined> = {};
    private listeners: Record<"load" | "error", Array<() => void>> = { load: [], error: [] };

    addEventListener(type: "load" | "error", listener: () => void) {
      this.listeners[type].push(listener);
    }

    emit(type: "load" | "error") {
      const list = this.listeners[type].splice(0);
      for (const fn of list) fn();
    }

    remove() {
      const idx = scripts.indexOf(this);
      if (idx >= 0) scripts.splice(idx, 1);
    }
  }

  return {
    scripts,
    setApiReady: (ready: boolean) => {
      apiReady = ready;
    },
    host: {
      findScript: () => scripts[0] ?? null,
      createScript: () => new FakeScript(),
      appendScript: (script: ScriptElementLike) => {
        scripts.push(script as FakeScript);
      },
      hasApi: () => apiReady,
    },
  };
}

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

describe("createTurnstileScriptLoader", () => {
  it("records terminal error even if caller unmounted mid-load, then removes and retries on reopen", async () => {
    const fake = createFakeHost();
    const ensureLoaded = createTurnstileScriptLoader(fake.host);

    // 1. 打开并开始加载，随后组件卸载（不再 await 第一次返回的 Promise）
    void ensureLoaded();
    expect(fake.scripts).toHaveLength(1);
    const firstScript = fake.scripts[0];
    expect(firstScript.dataset.turnstileState).toBe("loading");

    // 2. 卸载期间脚本加载失败
    firstScript.emit("error");
    expect(firstScript.dataset.turnstileState).toBe("error");

    // 3. 重新打开：应清理失败标签、重建新标签并成功解析
    const secondPromise = ensureLoaded();
    expect(fake.scripts).toHaveLength(1);
    expect(fake.scripts[0]).not.toBe(firstScript);
    fake.setApiReady(true);
    fake.scripts[0].emit("load");
    await expect(secondPromise).resolves.toBeUndefined();
    expect(fake.scripts[0].dataset.turnstileState).toBe("loaded");
  });

  it("shares a single script element across concurrent callers and resolves immediately once loaded", async () => {
    const fake = createFakeHost();
    const ensureLoaded = createTurnstileScriptLoader(fake.host);

    const p1 = ensureLoaded();
    const p2 = ensureLoaded();
    expect(fake.scripts).toHaveLength(1);

    fake.setApiReady(true);
    fake.scripts[0].emit("load");
    await expect(Promise.all([p1, p2])).resolves.toEqual([undefined, undefined]);

    // 再次打开时直接成功，不再创建新 script
    await expect(ensureLoaded()).resolves.toBeUndefined();
    expect(fake.scripts).toHaveLength(1);
  });

  it("treats load without window.turnstile as error and allows subsequent retry", async () => {
    const fake = createFakeHost();
    const ensureLoaded = createTurnstileScriptLoader(fake.host);

    const p1 = ensureLoaded();
    fake.scripts[0].emit("load");
    await expect(p1).rejects.toThrow(/Turnstile API unavailable/);
    expect(fake.scripts[0].dataset.turnstileState).toBe("error");

    const p2 = ensureLoaded();
    fake.setApiReady(true);
    fake.scripts[0].emit("load");
    await expect(p2).resolves.toBeUndefined();
  });
});
