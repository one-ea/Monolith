export const DEFAULT_ADMIN_LOGIN_ERROR = "登录失败，请重试";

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
