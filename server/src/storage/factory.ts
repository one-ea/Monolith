/* ──────────────────────────────────────────────
   存储工厂 — 根据环境变量创建适配器实例
   切换后端只需修改 DB_PROVIDER / STORAGE_PROVIDER

   注意：Turso 和 PostgreSQL 使用动态 import()，
   避免在默认 D1 模式下引入 Node.js 依赖导致
   Workers 编译失败。
   ────────────────────────────────────────────── */

import type { IDatabase } from "./interfaces";
import type { IObjectStorage } from "./interfaces";
import { D1Adapter } from "./db/d1";
import { R2Adapter } from "./object/r2";
import { S3Adapter } from "./object/s3";
import { ImgbedAdapter, type ImgbedAuthStyle, type ImgbedManageApi } from "./object/imgbed";

/**
 * 从环境变量构造 imgbed 图床适配器。
 * 存储工厂（STORAGE_PROVIDER=imgbed）与 admin 转存路由共用；
 * 转存场景下 IMGBED_* 可独立于 STORAGE_PROVIDER 配置。
 *
 * 配置走 Workers env 而非后台 settings 键值：IObjectStorage 在请求中间件里
 * 构造，凭据/端点属基础设施机密（与 S3_* 同层，secret 管理走 wrangler /
 * Dashboard，不进 D1 明文）；接入 DB settings 会引入 storage → DB 反向依赖。
 * 行为微调项（jsonPath / urlTemplate 等）先以 env 落地，控制台管理留作后续提案。
 */
export function createImgbedAdapter(env: Record<string, unknown>): ImgbedAdapter {
  const uploadUrl = env.IMGBED_UPLOAD_URL as string;

  if (!uploadUrl) {
    throw new Error(
      "imgbed 配置不完整，需要设置: IMGBED_UPLOAD_URL（可选: IMGBED_TOKEN, IMGBED_AUTH_STYLE, " +
      "IMGBED_AUTH_QUERY, IMGBED_FILE_FIELD, IMGBED_RESPONSE_TYPE, IMGBED_JSON_PATH, " +
      "IMGBED_URL_TEMPLATE, IMGBED_UPLOAD_FIELDS, IMGBED_MANAGE_API, IMGBED_PUBLIC_ORIGIN）"
    );
  }

  let extraFields: Record<string, string> | undefined;
  const rawFields = env.IMGBED_UPLOAD_FIELDS as string | undefined;
  if (rawFields) {
    try {
      extraFields = JSON.parse(rawFields) as Record<string, string>;
    } catch {
      throw new Error('IMGBED_UPLOAD_FIELDS 必须是 JSON 对象，如 {"strategy_id":"1"}');
    }
  }

  return new ImgbedAdapter({
    uploadUrl,
    token: env.IMGBED_TOKEN as string | undefined,
    authStyle: env.IMGBED_AUTH_STYLE as ImgbedAuthStyle | undefined,
    authQuery: env.IMGBED_AUTH_QUERY as string | undefined,
    fileField: env.IMGBED_FILE_FIELD as string | undefined,
    responseType: env.IMGBED_RESPONSE_TYPE as "json" | "text" | undefined,
    jsonPath: env.IMGBED_JSON_PATH as string | undefined,
    urlTemplate: env.IMGBED_URL_TEMPLATE as string | undefined,
    extraFields,
    manageApi: env.IMGBED_MANAGE_API as ImgbedManageApi | undefined,
    publicOrigin: env.IMGBED_PUBLIC_ORIGIN as string | undefined,
  });
}

// 只缓存已通过基线校验的 D1 binding 引用，绝不跨请求缓存 Promise：
// Cloudflare Workers 的 handle_cross_request_promise_resolution 禁止不同请求
// await 另一请求创建的 I/O Promise，否则原请求结束后会抛出 500。
const verifiedD1Baselines = new WeakSet<D1Database>();

async function ensureD1BaselineCached(d1: D1Database, adapter: D1Adapter): Promise<void> {
  if (verifiedD1Baselines.has(d1)) return;
  await adapter.ensureSchemaBaseline();
  verifiedD1Baselines.add(d1);
}

/**
 * 创建数据库适配器
 * 支持的 DB_PROVIDER: 'd1' (默认) | 'turso' | 'postgres'
 */
export async function createDatabase(env: Record<string, unknown>): Promise<IDatabase> {
  const provider = (env.DB_PROVIDER as string) || "d1";
  const autoSchemaMigration = env.AUTO_SCHEMA_MIGRATION === "true";

  switch (provider) {
    case "d1": {
      if (!env.DB) throw new Error("缺少 D1 数据库绑定 (env.DB)");
      const d1 = env.DB as D1Database;
      const d1Adapter = new D1Adapter(d1, { autoSchemaMigration });
      if (autoSchemaMigration) {
        await d1Adapter.ensureSchema();
      } else {
        await ensureD1BaselineCached(d1, d1Adapter);
      }
      return d1Adapter;
    }

    case "turso": {
      const url = env.TURSO_URL as string;
      const authToken = env.TURSO_AUTH_TOKEN as string;

      if (!url) {
        throw new Error("Turso 配置不完整，需要设置: TURSO_URL（可选: TURSO_AUTH_TOKEN）");
      }

      const { TursoAdapter } = await import("./db/turso");
      const adapter = new TursoAdapter(url, authToken);
      await adapter.ensureCoreTables();
      return adapter;
    }

    case "postgres": {
      const connectionString = env.DATABASE_URL as string;

      if (!connectionString) {
        throw new Error(
          "PostgreSQL 配置不完整，需要设置: DATABASE_URL (如 postgres://user:pass@host:5432/dbname)"
        );
      }

      const { PostgresAdapter } = await import("./db/postgres");
      const adapter = new PostgresAdapter(connectionString);
      await adapter.ensureCoreTables();
      return adapter;
    }

    default:
      throw new Error(`不支持的数据库提供者: ${provider}。可选值: d1, turso, postgres`);
  }
}

/**
 * 创建对象存储适配器
 * 支持的 STORAGE_PROVIDER: 'r2' (默认) | 's3' | 'imgbed'
 *
 * S3 兼容厂商配置示例：
 *  - AWS S3:       S3_ENDPOINT=https://s3.amazonaws.com
 *  - Backblaze B2: S3_ENDPOINT=https://s3.us-west-002.backblazeb2.com
 *  - 阿里云 OSS:   S3_ENDPOINT=https://oss-cn-hangzhou.aliyuncs.com
 *  - 腾讯云 COS:   S3_ENDPOINT=https://cos.ap-guangzhou.myqcloud.com
 *
 * imgbed 通用图床配置示例：
 *  - CloudFlare-ImgBed: IMGBED_UPLOAD_URL=https://img.example.com/upload
 *                       IMGBED_TOKEN=<authCode>（或 IMGBED_AUTH_QUERY=authCode=xxx）
 *                       IMGBED_MANAGE_API=imgbed
 *  - 兰空 Lsky Pro:     IMGBED_UPLOAD_URL=https://host/api/v1/upload
 *                       IMGBED_TOKEN=<Bearer Token>
 *                       IMGBED_MANAGE_API=lsky
 *  - SM.MS:             IMGBED_UPLOAD_URL=https://sm.ms/api/v2/upload
 *                       IMGBED_TOKEN=<Token> IMGBED_AUTH_STYLE=header IMGBED_FILE_FIELD=smfile
 *  - Chevereto:         IMGBED_UPLOAD_URL=https://host/api/1/upload
 *                       IMGBED_AUTH_QUERY=key=<API_KEY>
 * 详细说明见 server/src/storage/object/imgbed.ts 头部注释
 */
export function createObjectStorage(env: Record<string, unknown>): IObjectStorage {
  const provider = (env.STORAGE_PROVIDER as string) || "r2";

  switch (provider) {
    case "r2":
      if (!env.BUCKET) throw new Error("缺少 R2 存储桶绑定 (env.BUCKET)");
      return new R2Adapter(env.BUCKET as R2Bucket);

    case "s3": {
      const endpoint = env.S3_ENDPOINT as string;
      const accessKey = env.S3_ACCESS_KEY as string;
      const secretKey = env.S3_SECRET_KEY as string;
      const bucket = env.S3_BUCKET_NAME as string;

      if (!endpoint || !accessKey || !secretKey || !bucket) {
        throw new Error(
          "S3 配置不完整，需要设置: S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET_NAME"
        );
      }

      return new S3Adapter({
        endpoint,
        accessKey,
        secretKey,
        bucket,
        region: (env.S3_REGION as string) || "auto",
        publicUrl: env.S3_PUBLIC_URL as string | undefined,
      });
    }

    case "imgbed":
      return createImgbedAdapter(env);

    default:
      throw new Error(`不支持的存储提供者: ${provider}。可选值: r2, s3, imgbed`);
  }
}
