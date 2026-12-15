import { describe, expect, it, vi } from "vitest";
import adminGateSource from "../src/components/admin-gate.tsx?raw";
import {
  ADMIN_GATE_FOCUSABLE_SELECTOR,
  DEFAULT_ADMIN_LOGIN_ERROR,
  canSubmitAdminLogin,
  classifyAdminLoginError,
  createAdminGateSession,
  createTurnstileScriptLoader,
  executeAdminGateSubmit,
  fetchPublicSettingsWithTimeout,
  focusAdminGateBoundary,
  resolveTurnstileSitekey,
  runAdminGateInit,
  type FocusContainerLike,
  type FocusableElementLike,
  type PublicTurnstileSettings,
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("AdminGate session lifecycle & submit", () => {
  function createHarness() {
    const state = {
      loading: false,
      error: "",
      password: "secret",
      turnstileSitekey: "0x4AAA",
      turnstileToken: "tok-1",
      resetCount: 0,
      focusCount: 0,
      successCount: 0,
    };
    const callbacks = {
      login: vi.fn<(...args: [string, string?]) => Promise<unknown>>().mockResolvedValue("jwt"),
      fetchPublicSettings: vi.fn<() => Promise<PublicTurnstileSettings | null>>().mockResolvedValue(null),
      setLoading: (loading: boolean) => {
        state.loading = loading;
      },
      setError: (error: string) => {
        state.error = error;
      },
      setPassword: (password: string) => {
        state.password = password;
      },
      setTurnstileSitekey: (sitekey: string) => {
        state.turnstileSitekey = sitekey;
      },
      setTurnstileToken: (token: string) => {
        state.turnstileToken = token;
      },
      resetTurnstile: () => {
        state.resetCount += 1;
      },
      focusPassword: () => {
        state.focusCount += 1;
      },
      onSuccess: () => {
        state.successCount += 1;
      },
    };
    return { state, callbacks };
  }

  it("completes normal submit and invokes the latest callback even after a simulated parent rerender", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { state, callbacks } = createHarness();
    const pendingLogin = deferred<string>();
    callbacks.login.mockReturnValueOnce(pendingLogin.promise);

    // 模拟父组件在请求期间重渲染并替换了 onSuccess 引用（session 不变，不递增代际）
    let latestCloseInvoked = 0;
    let currentOnClose = () => {
      latestCloseInvoked = 1;
    };
    callbacks.onSuccess = () => currentOnClose();

    const submitPromise = executeAdminGateSubmit(
      session,
      {
        password: state.password,
        loading: state.loading,
        turnstileRequired: true,
        turnstileToken: "  tok-1  ",
        turnstileSitekey: state.turnstileSitekey,
      },
      callbacks,
    );
    expect(state.loading).toBe(true);
    expect(callbacks.login).toHaveBeenCalledWith("secret", "tok-1");

    currentOnClose = () => {
      latestCloseInvoked = 2;
    };
    pendingLogin.resolve("jwt");
    await submitPromise;

    expect(latestCloseInvoked).toBe(2);
    expect(state.loading).toBe(false);
    expect(state.error).toBe("");
  });

  it("prompts for password or Turnstile verification when invoked in aria-disabled state", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { state, callbacks } = createHarness();

    await executeAdminGateSubmit(
      session,
      {
        password: "",
        loading: false,
        turnstileRequired: true,
        turnstileToken: "",
        turnstileSitekey: "0x4AAA",
      },
      callbacks,
    );
    expect(callbacks.login).not.toHaveBeenCalled();
    expect(state.error).toBe("请输入管理密码");
    expect(state.focusCount).toBe(1);

    await executeAdminGateSubmit(
      session,
      {
        password: "secret",
        loading: false,
        turnstileRequired: true,
        turnstileToken: "   ",
        turnstileSitekey: "0x4AAA",
      },
      callbacks,
    );
    expect(callbacks.login).not.toHaveBeenCalled();
    expect(state.error).toBe("请先完成人机验证");
  });

  it("ignores duplicate submissions while already loading", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { callbacks } = createHarness();

    await executeAdminGateSubmit(
      session,
      {
        password: "secret",
        loading: true,
        turnstileRequired: false,
        turnstileToken: "",
        turnstileSitekey: "",
      },
      callbacks,
    );

    expect(callbacks.login).not.toHaveBeenCalled();
  });

  it("ignores stale rejection after close and reopen without touching new session state", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { state, callbacks } = createHarness();
    const pendingLogin = deferred<string>();
    callbacks.login.mockReturnValueOnce(pendingLogin.promise);

    const oldSubmit = executeAdminGateSubmit(
      session,
      {
        password: "old-password",
        loading: false,
        turnstileRequired: true,
        turnstileToken: "old-token",
        turnstileSitekey: "0x4AAA",
      },
      callbacks,
    );
    expect(state.loading).toBe(true);

    // 1. 关闭弹窗并重新打开，设置新周期的输入状态
    session.advance();
    session.advance();
    state.loading = false;
    state.error = "";
    state.password = "new-password";
    state.turnstileToken = "new-token";
    state.resetCount = 0;
    state.focusCount = 0;

    // 2. 旧请求最终失败返回
    pendingLogin.reject(new Error("密码错误"));
    await oldSubmit;

    expect(state.error).toBe("");
    expect(state.password).toBe("new-password");
    expect(state.turnstileToken).toBe("new-token");
    expect(state.resetCount).toBe(0);
    expect(state.focusCount).toBe(0);
    expect(state.loading).toBe(false);
  });

  it("ignores stale resolution after close and reopen without calling onSuccess", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { state, callbacks } = createHarness();
    const pendingLogin = deferred<string>();
    callbacks.login.mockReturnValueOnce(pendingLogin.promise);

    const oldSubmit = executeAdminGateSubmit(
      session,
      {
        password: "old-password",
        loading: false,
        turnstileRequired: false,
        turnstileToken: "",
        turnstileSitekey: "",
      },
      callbacks,
    );

    session.advance();
    session.advance();
    state.loading = false;

    pendingLogin.resolve("jwt");
    await oldSubmit;

    expect(state.successCount).toBe(0);
    expect(state.loading).toBe(false);
  });

  it("handles current-session errors and drops stale settings reload after close", async () => {
    const session = createAdminGateSession();
    session.advance();
    const { state, callbacks } = createHarness();

    // 1. Turnstile 失败：保留密码、重置 token
    callbacks.login.mockRejectedValueOnce(Object.assign(new Error("人机验证未通过，请重试"), { code: "turnstile_invalid" }));
    await executeAdminGateSubmit(
      session,
      {
        password: state.password,
        loading: false,
        turnstileRequired: true,
        turnstileToken: state.turnstileToken,
        turnstileSitekey: state.turnstileSitekey,
      },
      callbacks,
    );
    expect(state.error).toBe("人机验证未通过，请重试");
    expect(state.password).toBe("secret");
    expect(state.turnstileToken).toBe("");
    expect(state.resetCount).toBe(1);
    expect(state.focusCount).toBe(0);

    // 2. 密码错误：清空密码、聚焦输入框、重置已提交 token
    state.turnstileToken = "tok-2";
    callbacks.login.mockRejectedValueOnce(new Error("密码错误"));
    await executeAdminGateSubmit(
      session,
      {
        password: state.password,
        loading: false,
        turnstileRequired: true,
        turnstileToken: state.turnstileToken,
        turnstileSitekey: state.turnstileSitekey,
      },
      callbacks,
    );
    expect(state.error).toBe("密码错误");
    expect(state.password).toBe("");
    expect(state.turnstileToken).toBe("");
    expect(state.resetCount).toBe(2);
    expect(state.focusCount).toBe(1);

    // 3. turnstile_required 触发延迟重拉站点配置；关闭后再返回则丢弃结果
    const pendingSettings = deferred<PublicTurnstileSettings | null>();
    callbacks.fetchPublicSettings.mockReturnValueOnce(pendingSettings.promise);
    callbacks.login.mockRejectedValueOnce(Object.assign(new Error("请先完成人机验证"), { code: "turnstile_required" }));
    state.turnstileSitekey = "";
    await executeAdminGateSubmit(
      session,
      {
        password: "secret",
        loading: false,
        turnstileRequired: false,
        turnstileToken: "",
        turnstileSitekey: "",
      },
      callbacks,
    );
    expect(callbacks.fetchPublicSettings).toHaveBeenCalledTimes(1);

    session.advance();
    pendingSettings.resolve({ turnstile_enabled: "true", turnstile_sitekey: "0xNEW" });
    await Promise.resolve();
    expect(state.turnstileSitekey).toBe("");
  });
});

describe("AdminGate focus boundary guards", () => {
  function createFocusTarget(name: string, options?: { disabled?: boolean; hidden?: boolean; offsetParent?: unknown }) {
    const target: FocusableElementLike & { name: string; focused: number } = {
      name,
      focused: 0,
      offsetParent: options && "offsetParent" in options ? options.offsetParent : {},
      hasAttribute: (attr: string) =>
        (attr === "disabled" && Boolean(options?.disabled))
        || (attr === "hidden" && Boolean(options?.hidden)),
      focus: () => {
        target.focused += 1;
      },
    };
    return target;
  }

  it("keeps aria-disabled submit as the last boundary element so Shift+Tab traverses into Turnstile", () => {
    const closeBtn = createFocusTarget("close");
    const hiddenUsername = createFocusTarget("username", { hidden: true, offsetParent: null });
    const passwordInput = createFocusTarget("password");
    // 未完成 Turnstile 时提交按钮保持可聚焦（aria-disabled="true"），避免 Shift+Tab 从关闭按钮回绕时跳过 closed shadow root
    const ariaDisabledSubmit = createFocusTarget("submit", { disabled: false });

    const container: FocusContainerLike = {
      querySelectorAll: (selector) => {
        expect(selector).toBe(ADMIN_GATE_FOCUSABLE_SELECTOR);
        return [closeBtn, hiddenUsername, passwordInput, ariaDisabledSubmit];
      },
    };

    expect(focusAdminGateBoundary(container, "last")).toBe(ariaDisabledSubmit);
    expect(ariaDisabledSubmit.focused).toBe(1);
    expect(passwordInput.focused).toBe(0);
    expect(hiddenUsername.focused).toBe(0);

    expect(focusAdminGateBoundary(container, "first")).toBe(closeBtn);
    expect(closeBtn.focused).toBe(1);
  });

  it("falls back to password input only when submit is natively disabled during active loading", () => {
    const closeBtn = createFocusTarget("close");
    const passwordInput = createFocusTarget("password");
    const loadingDisabledSubmit = createFocusTarget("submit", { disabled: true });

    const container: FocusContainerLike = {
      querySelectorAll: () => [closeBtn, passwordInput, loadingDisabledSubmit],
    };

    expect(focusAdminGateBoundary(container, "last")).toBe(passwordInput);
    expect(passwordInput.focused).toBe(1);
    expect(loadingDisabledSubmit.focused).toBe(0);
  });

  it("wires sentinel focus guards, non-blocking auth redirect, and aria-disabled submit in admin-gate.tsx", () => {
    expect(adminGateSource).toContain('data-focus-guard="start"');
    expect(adminGateSource).toContain('data-focus-guard="end"');
    expect(adminGateSource).toContain("focusAdminGateBoundary(modalRef.current, edge)");
    expect(adminGateSource).toContain("executeAdminGateSubmit(");
    expect(adminGateSource).toContain("onCloseRef.current");
    expect(adminGateSource).toContain("disabled={loading}");
    expect(adminGateSource).toContain("aria-disabled={!canSubmit}");
    expect(adminGateSource).toContain("runAdminGateInit(session, openSessionId");
    expect(adminGateSource).toContain("fetchPublicSettingsWithTimeout(fetchPublicSettings)");
    expect(adminGateSource).not.toContain("Promise.all([checkAuth()");
    expect(adminGateSource).not.toMatch(/e\.key\s*===\s*["']Tab["']/);
    expect(adminGateSource).toContain("}, [open, session]);");
  });
});

describe("AdminGate init timeout & concurrent auth", () => {
  it("redirects authenticated user immediately even when fetchPublicSettings stays pending", async () => {
    const session = createAdminGateSession();
    const sessionId = session.advance();
    const neverResolvingSettings = new Promise<PublicTurnstileSettings | null>(() => {});
    let authenticated = false;
    let showedForm = false;

    await runAdminGateInit(
      session,
      sessionId,
      {
        checkAuth: async () => true,
        fetchPublicSettings: () => neverResolvingSettings,
        onAuthenticated: () => {
          authenticated = true;
        },
        onUnauthenticated: () => {
          showedForm = true;
        },
      },
      50,
    );

    expect(authenticated).toBe(true);
    expect(showedForm).toBe(false);
  });

  it("recovers from pending fetchPublicSettings via timeout and renders Turnstile when retry succeeds", async () => {
    const session = createAdminGateSession();
    const sessionId = session.advance();
    const neverResolvingSettings = new Promise<PublicTurnstileSettings | null>(() => {});
    const results: Array<{ turnstileSitekey: string; settingsNotice: string }> = [];

    await runAdminGateInit(
      session,
      sessionId,
      {
        checkAuth: async () => false,
        fetchPublicSettings: () => neverResolvingSettings,
        onAuthenticated: () => {},
        onUnauthenticated: (res) => results.push(res),
      },
      25,
    );

    expect(results).toEqual([
      {
        turnstileSitekey: "",
        settingsNotice: "安全配置加载超时，可直接尝试登录或点击重试。",
      },
    ]);

    const retry = await fetchPublicSettingsWithTimeout(
      async () => ({ turnstile_enabled: "true", turnstile_sitekey: "0xRETRY" }),
      25,
    );
    expect(retry).toEqual({
      status: "ok",
      settings: { turnstile_enabled: "true", turnstile_sitekey: "0xRETRY" },
    });
  });

  it("drops late timeout or resolution callbacks once session advances on close/reopen", async () => {
    const session = createAdminGateSession();
    const sessionId = session.advance();
    let unauthenticatedCalled = false;

    const initPromise = runAdminGateInit(
      session,
      sessionId,
      {
        checkAuth: async () => false,
        fetchPublicSettings: () => new Promise<PublicTurnstileSettings | null>(() => {}),
        onAuthenticated: () => {},
        onUnauthenticated: () => {
          unauthenticatedCalled = true;
        },
      },
      25,
    );

    session.advance();
    await initPromise;
    expect(unauthenticatedCalled).toBe(false);
  });
});
