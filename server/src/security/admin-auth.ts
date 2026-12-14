import { verify } from "hono/jwt";
import { secretEquals } from "./secret-compare";

export type AdminJwtPayload = {
  sub: string;
  scope?: string;
  exp?: number;
};

export type AdminAuthResult =
  | { ok: true; method: "service_token" | "jwt"; payload: AdminJwtPayload }
  | { ok: false; reason: "missing_header" | "invalid_token" };

/**
 * 校验管理端 `Authorization: Bearer <token>` 请求头：
 * 1. 若配置了非空的 `MCP_API_TOKEN`（Workers secret），先走恒时比较 `secretEquals`；
 * 2. 否则回退到基于 `JWT_SECRET` 的 HS256 JWT 验签。
 */
export async function authenticateAdminBearer(
  authHeader: string | undefined,
  env: { JWT_SECRET?: string; MCP_API_TOKEN?: string },
): Promise<AdminAuthResult> {
  if (!authHeader?.startsWith("Bearer ")) {
    return { ok: false, reason: "missing_header" };
  }

  const token = authHeader.slice(7);
  if (!token) {
    return { ok: false, reason: "invalid_token" };
  }

  const configuredServiceToken = typeof env.MCP_API_TOKEN === "string"
    ? env.MCP_API_TOKEN.trim()
    : "";
  if (configuredServiceToken.length > 0 && await secretEquals(token, configuredServiceToken)) {
    return {
      ok: true,
      method: "service_token",
      payload: { sub: "admin", scope: "admin" },
    };
  }

  if (typeof env.JWT_SECRET !== "string" || env.JWT_SECRET.length === 0) {
    return { ok: false, reason: "invalid_token" };
  }

  try {
    const payload = await verify(token, env.JWT_SECRET, "HS256");
    if (payload.sub !== "admin") {
      return { ok: false, reason: "invalid_token" };
    }
    if (payload.scope !== undefined && payload.scope !== "admin") {
      return { ok: false, reason: "invalid_token" };
    }
    return {
      ok: true,
      method: "jwt",
      payload: payload as AdminJwtPayload,
    };
  } catch {
    return { ok: false, reason: "invalid_token" };
  }
}
