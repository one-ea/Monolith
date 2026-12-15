export const DEFAULT_ADMIN_LOGIN_ERROR = "登录失败，请重试";
export const TURNSTILE_API_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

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
