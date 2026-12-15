export const DEFAULT_ADMIN_LOGIN_ERROR = "登录失败，请重试";
export const PUBLIC_SETTINGS_TIMEOUT_MS = 4000;
export const TURNSTILE_API_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const ADMIN_GATE_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([data-focus-guard])';

export interface PublicTurnstileSettings {
  turnstile_enabled?: string;
  turnstile_sitekey?: string;
}

export interface AdminLoginSubmitState {
  password: string;
  loading: boolean;
  turnstileRequired: boolean;
  turnstileToken: string;
}

export interface AdminLoginErrorClassification {
  message: string;
  shouldResetTurnstile: boolean;
  shouldReloadSettings: boolean;
  shouldClearPassword: boolean;
}

export interface ScriptElementLike {
  src: string;
  async: boolean;
  dataset: Record<string, string | undefined>;
  addEventListener: (type: "load" | "error", listener: () => void, options?: { once?: boolean }) => void;
  remove?: () => void;
}

export interface TurnstileScriptLoaderHost {
  findScript: () => ScriptElementLike | null;
  createScript: () => ScriptElementLike;
  appendScript: (script: ScriptElementLike) => void;
  hasApi: () => boolean;
}

/**
 * 创建与组件生命周期解耦的 Turnstile 脚本加载器：
 * - 由共享加载器持有脚本终态监听，组件卸载仅取消自身订阅，不破坏失败终态记录；
 * - 若上一次加载失败，下次调用自动移除失败标签并重新发起加载。
 */
export function createTurnstileScriptLoader(
  host: TurnstileScriptLoaderHost,
  scriptUrl = TURNSTILE_API_SCRIPT_URL,
): () => Promise<void> {
  let inflight: Promise<void> | null = null;

  return () => {
    if (host.hasApi()) {
      return Promise.resolve();
    }
    if (inflight) {
      return inflight;
    }

    const existing = host.findScript();
    if (
      existing
      && (existing.dataset.turnstileState === "error" || existing.dataset.turnstileState === "loaded")
    ) {
      existing.remove?.();
    }

    const activeExisting = host.findScript();
    const script = activeExisting ?? host.createScript();
    const isNewScript = !activeExisting;
    script.dataset.turnstileState = "loading";

    const promise = new Promise<void>((resolve, reject) => {
      const handleLoad = () => {
        inflight = null;
        if (host.hasApi()) {
          script.dataset.turnstileState = "loaded";
          resolve();
          return;
        }
        script.dataset.turnstileState = "error";
        reject(new Error("Turnstile API unavailable after script load"));
      };

      const handleError = () => {
        inflight = null;
        script.dataset.turnstileState = "error";
        reject(new Error("Failed to load Turnstile script"));
      };

      script.addEventListener("load", handleLoad, { once: true });
      script.addEventListener("error", handleError, { once: true });

      if (isNewScript) {
        script.src = scriptUrl;
        script.async = true;
        script.dataset.turnstileApi = "true";
        host.appendScript(script);
      }
    });

    // 防止调用方卸载忽略订阅后在加载失败时产生未捕获 Promise 拒绝
    promise.catch(() => {});
    inflight = promise;
    return promise;
  };
}

export type PublicSettingsOutcome =
  | { status: "ok"; settings: PublicTurnstileSettings | null | undefined }
  | { status: "timeout" | "error" };

/**
 * 为公开设置请求提供有界超时，避免挂载或验证弹窗长期停留在 loading 状态。
 */
export async function fetchPublicSettingsWithTimeout(
  fetchPublicSettings: () => Promise<PublicTurnstileSettings | null | undefined>,
  timeoutMs = PUBLIC_SETTINGS_TIMEOUT_MS,
): Promise<PublicSettingsOutcome> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const settingsPromise = Promise.resolve().then(() => fetchPublicSettings());
    const timeoutPromise = new Promise<{ status: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ status: "timeout" }), timeoutMs);
    });
    return await Promise.race([
      settingsPromise.then(
        (settings) => ({ status: "ok" as const, settings }),
        () => ({ status: "error" as const }),
      ),
      timeoutPromise,
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * 初始化暗门弹窗状态：
 * - checkAuth() 命中已登录时立即跳转，不被公开设置请求阻塞；
 * - 未登录分支有界等待公开设置（超时或失败后仍展示表单并提示可重试）。
 */
export async function runAdminGateInit(
  session: AdminGateSession,
  sessionId: number,
  deps: {
    checkAuth: () => Promise<boolean>;
    fetchPublicSettings: () => Promise<PublicTurnstileSettings | null | undefined>;
    onAuthenticated: () => void;
    onUnauthenticated: (result: { turnstileSitekey: string; settingsNotice: string }) => void;
  },
  timeoutMs = PUBLIC_SETTINGS_TIMEOUT_MS,
): Promise<void> {
  const settingsOutcomePromise = fetchPublicSettingsWithTimeout(deps.fetchPublicSettings, timeoutMs);
  let authenticated = false;
  try {
    authenticated = await deps.checkAuth();
  } catch {
    authenticated = false;
  }
  if (!session.isCurrent(sessionId)) return;
  if (authenticated) {
    deps.onAuthenticated();
    return;
  }

  const outcome = await settingsOutcomePromise;
  if (!session.isCurrent(sessionId)) return;
  if (outcome.status === "ok") {
    deps.onUnauthenticated({
      turnstileSitekey: resolveTurnstileSitekey(outcome.settings),
      settingsNotice: "",
    });
    return;
  }

  deps.onUnauthenticated({
    turnstileSitekey: "",
    settingsNotice:
      outcome.status === "timeout"
        ? "安全配置加载超时，可直接尝试登录或点击重试。"
        : "安全配置加载失败，可直接尝试登录或点击重试。",
  });
}

/**
 * 仅当后台明确启用 Turnstile 且 sitekey 非空时返回去空白后的 Site Key。
 */
export function resolveTurnstileSitekey(settings?: PublicTurnstileSettings | null): string {
  if (settings?.turnstile_enabled !== "true") return "";
  return settings.turnstile_sitekey?.trim() || "";
}

/**
 * 判断管理员登录表单是否满足提交条件（保留密码原始空白字符，与服务端恒定时间校验一致）。
 */
export function canSubmitAdminLogin(state: AdminLoginSubmitState): boolean {
  if (state.loading || state.password.length === 0) return false;
  if (state.turnstileRequired && state.turnstileToken.trim().length === 0) return false;
  return true;
}

/**
 * 归类管理员登录失败原因，决定提示文案、Turnstile 重置、设置重拉与是否清空密码。
 */
export function classifyAdminLoginError(
  err: unknown,
  options: { turnstileRequired: boolean; sentTurnstileToken: boolean },
): AdminLoginErrorClassification {
  const record = (typeof err === "object" && err !== null ? err : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const code = typeof record.code === "string" ? record.code : "";
  const rawMessage = typeof record.message === "string" ? record.message.trim() : "";
  const message = rawMessage || DEFAULT_ADMIN_LOGIN_ERROR;

  const isTurnstileError = code === "turnstile_required" || code === "turnstile_invalid";
  const isConfigError = code === "turnstile_secret_missing";

  return {
    message,
    // Turnstile token 为一次性凭证：校验未通过或已随失败登录消费后都需重置
    shouldResetTurnstile: isTurnstileError || (options.turnstileRequired && options.sentTurnstileToken),
    shouldReloadSettings: code === "turnstile_required",
    shouldClearPassword: !isTurnstileError && !isConfigError && message === "密码错误",
  };
}

export interface FocusableElementLike {
  hasAttribute: (name: string) => boolean;
  offsetParent?: unknown;
  focus?: () => void;
}

export interface FocusContainerLike {
  querySelectorAll: (selector: string) => ArrayLike<FocusableElementLike>;
}

/**
 * 聚焦暗门弹窗内可见且未禁用的首个或最后一个可聚焦元素（由首尾哨兵守卫触发）。
 */
export function focusAdminGateBoundary(
  container: FocusContainerLike | null | undefined,
  edge: "first" | "last",
): FocusableElementLike | null {
  if (!container) return null;
  const focusableElements = Array.from(container.querySelectorAll(ADMIN_GATE_FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("disabled")
      && !element.hasAttribute("hidden")
      && element.offsetParent !== null
      && typeof element.focus === "function",
  );
  if (focusableElements.length === 0) return null;
  const target = edge === "first" ? focusableElements[0] : focusableElements[focusableElements.length - 1];
  target.focus?.();
  return target;
}

export interface AdminGateSession {
  readonly currentId: number;
  advance: () => number;
  isCurrent: (sessionId: number) => boolean;
}

/**
 * 创建暗门弹窗会话代际追踪器：每次打开或关闭清理时递增代际，隔离跨周期异步响应。
 */
export function createAdminGateSession(): AdminGateSession {
  let id = 0;
  return {
    get currentId() {
      return id;
    },
    advance() {
      id += 1;
      return id;
    },
    isCurrent(sessionId: number) {
      return id === sessionId;
    },
  };
}

export interface AdminGateSubmitInput {
  password: string;
  loading: boolean;
  turnstileRequired: boolean;
  turnstileToken: string;
  turnstileSitekey: string;
}

export interface AdminGateSubmitCallbacks {
  login: (password: string, turnstileToken?: string) => Promise<unknown>;
  fetchPublicSettings: () => Promise<PublicTurnstileSettings | null | undefined>;
  setLoading: (loading: boolean) => void;
  setError: (error: string) => void;
  setPassword: (password: string) => void;
  setTurnstileSitekey: (sitekey: string) => void;
  setTurnstileToken: (token: string) => void;
  resetTurnstile: () => void;
  focusPassword: () => void;
  onSuccess: () => void;
}

/**
 * 执行暗门弹窗登录提交流程，并以会话代际隔离关闭/重开后的过期异步结果。
 */
export async function executeAdminGateSubmit(
  session: AdminGateSession,
  input: AdminGateSubmitInput,
  callbacks: AdminGateSubmitCallbacks,
): Promise<void> {
  if (input.loading) return;
  if (!input.password) {
    callbacks.setError("请输入管理密码");
    callbacks.focusPassword();
    return;
  }
  const trimmedToken = input.turnstileToken.trim();
  if (input.turnstileRequired && !trimmedToken) {
    callbacks.setError("请先完成人机验证");
    return;
  }

  const submitSessionId = session.currentId;
  callbacks.setLoading(true);
  callbacks.setError("");
  try {
    await callbacks.login(input.password, trimmedToken || undefined);
    if (!session.isCurrent(submitSessionId)) return;
    callbacks.onSuccess();
  } catch (err) {
    if (!session.isCurrent(submitSessionId)) return;
    const classified = classifyAdminLoginError(err, {
      turnstileRequired: input.turnstileRequired,
      sentTurnstileToken: Boolean(trimmedToken),
    });
    callbacks.setError(classified.message);
    if (classified.shouldResetTurnstile) {
      callbacks.setTurnstileToken("");
      callbacks.resetTurnstile();
    }
    if (classified.shouldReloadSettings && !input.turnstileSitekey) {
      callbacks
        .fetchPublicSettings()
        .then((settings) => {
          if (!session.isCurrent(submitSessionId)) return;
          const resolved = resolveTurnstileSitekey(settings);
          if (resolved) callbacks.setTurnstileSitekey(resolved);
        })
        .catch(() => {});
    }
    if (classified.shouldClearPassword) {
      callbacks.setPassword("");
      callbacks.focusPassword();
    }
  } finally {
    if (session.isCurrent(submitSessionId)) {
      callbacks.setLoading(false);
    }
  }
}
