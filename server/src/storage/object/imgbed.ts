/* ──────────────────────────────────────────────
   图床适配器 — 通用 Image Bed 存储实现
   支持：CloudFlare-ImgBed / 兰空图床 Lsky Pro / SM.MS / Chevereto
   等一切「上传接口 + 直链」型图床服务

   与 r2/s3 的关键差异：
   - put 上传后返回图床直链，正文引用直链而非 /cdn/:key
     （key 仅作为应用侧标识，媒体库删除等操作仍走它）
   - get 不可用：内容不走 /cdn/:key 读路径，恒返回 null
   - list/delete 依赖可选的管理 API（IMGBED_MANAGE_API）
   - 仅承载 uploads/ 媒体对象；backups/ 等内部对象由
     路由层通过 supportsInternalObjects 提前拒绝

   配置示例（CloudFlare-ImgBed）：
     STORAGE_PROVIDER=imgbed
     IMGBED_UPLOAD_URL=https://img.example.com/upload
     IMGBED_AUTH_QUERY=authCode=<authCode>       # query 型鉴权走这里
     # 或 API Token：IMGBED_TOKEN=<token> + IMGBED_AUTH_STYLE=bearer（默认）
     IMGBED_MANAGE_API=imgbed
   ────────────────────────────────────────────── */

import type { IObjectStorage, StorageListItem, StorageObject, StoragePutResult } from "../interfaces";

export type ImgbedAuthStyle = "bearer" | "header" | "basic";

export type ImgbedManageApi = "imgbed" | "lsky" | "none";

export type ImgbedConfig = {
  /** 上传端点完整 URL，如 https://img.example.com/upload 或 https://host/api/v1/upload */
  uploadUrl: string;
  /** 鉴权样式：bearer → Authorization: Bearer <token>；header → Authorization: <token>；basic → Basic base64(token) */
  authStyle?: ImgbedAuthStyle;
  /** 鉴权凭据：token（bearer/header）或 user:pass（basic） */
  token?: string;
  /** 追加到上传 URL 的自由 query 片段，如 authCode=xxx 或 key=xxx */
  authQuery?: string;
  /** multipart 文件字段名，默认 file（SM.MS 为 smfile） */
  fileField?: string;
  /** 响应类型：json（默认）或 text（整个响应体即直链/src） */
  responseType?: "json" | "text";
  /** JSON path（如 0.src / data.links.url / image.url）；缺省时按常见图床响应依次探测 */
  jsonPath?: string;
  /** 直链模板：响应只返回裸 src（无协议无路径）时必填，如 https://img.example.com/file/{src} */
  urlTemplate?: string;
  /** 附加的 multipart 表单字段，如 Lsky strategy_id、ImgBed uploadFolder */
  extraFields?: Record<string, string>;
  /** 管理 API 类型：imgbed（CloudFlare-ImgBed）| lsky（兰空）| none（默认，禁用 list/delete） */
  manageApi?: ImgbedManageApi;
  /** 可选：对外公开直链源站（如 https://cdn.example.com），用于上传域名与访问域名分离时的 ownsUrl 去重判定 */
  publicOrigin?: string;
};

/** 常见图床响应中直链/src 的 JSON path 探测顺序 */
const DEFAULT_JSON_PATHS = ["0.src", "src", "data.links.url", "data.url", "image.url", "url"];

/** 上传/管理请求超时 */
const REQUEST_TIMEOUT_MS = 30_000;

/** 单次上传累计大小上限：Workers isolate 内存有限（128MB），超限立即失败而不是 OOM */
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function resolveJsonPath(root: unknown, path: string): string | null {
  let current: unknown = root;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return null;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return null;
      current = current[index];
    } else if (typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return null;
    }
  }
  return typeof current === "string" && current.length > 0 ? current : null;
}

export class ImgbedAdapter implements IObjectStorage {
  /** 图床仅承载 uploads/ 媒体对象，backups/ 等内部对象由此被路由层显式拒绝 */
  readonly supportsInternalObjects = false;

  private readonly config: Required<Pick<ImgbedConfig, "uploadUrl" | "fileField" | "responseType" | "manageApi">> & ImgbedConfig;
  private readonly origin: string;
  private readonly publicOrigin: string | null;

  constructor(config: ImgbedConfig) {
    let origin = "";
    try {
      origin = new URL(config.uploadUrl).origin;
    } catch {
      throw new Error(`IMGBED_UPLOAD_URL 不是合法 URL: ${config.uploadUrl}`);
    }
    const parsedUrl = new URL(config.uploadUrl);
    const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsedUrl.hostname);
    if (!parsedUrl.protocol.startsWith("https") && !isLocalHost) {
      // 生产图床必须是 https；仅本地回环地址放行 http 用于开发联调
      throw new Error("IMGBED_UPLOAD_URL 必须是 https:// 地址（本地回环地址可用 http）");
    }
    // 校验 authStyle：query 型鉴权走 IMGBED_AUTH_QUERY，不认识样式直接报配置错误，
    // 避免未知值静默落入 Basic 分支
    if (config.authStyle !== undefined && !["bearer", "header", "basic"].includes(config.authStyle)) {
      throw new Error(`IMGBED_AUTH_STYLE 只支持 bearer / header / basic，收到: ${config.authStyle}（query 型鉴权请改用 IMGBED_AUTH_QUERY）`);
    }
    let publicOrigin: string | null = null;
    const rawPublicOrigin = config.publicOrigin?.trim();
    if (rawPublicOrigin) {
      let parsedPublic: URL;
      try {
        parsedPublic = new URL(rawPublicOrigin);
      } catch {
        throw new Error(`IMGBED_PUBLIC_ORIGIN 不是合法 URL: ${rawPublicOrigin}`);
      }
      const isLocalPublic = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsedPublic.hostname);
      if (parsedPublic.protocol !== "https:" && !(parsedPublic.protocol === "http:" && isLocalPublic)) {
        throw new Error("IMGBED_PUBLIC_ORIGIN 必须是 https:// 地址（本地回环地址可用 http）");
      }
      publicOrigin = parsedPublic.origin;
    }
    this.origin = origin;
    this.publicOrigin = publicOrigin;
    this.config = {
      ...config,
      uploadUrl: config.uploadUrl,
      fileField: config.fileField || "file",
      responseType: config.responseType || "json",
      manageApi: config.manageApi || "none",
    };
  }

  async put(
    key: string,
    data: ReadableStream | ArrayBuffer | string,
    options?: { contentType?: string; customMetadata?: Record<string, string> }
  ): Promise<StoragePutResult> {
    this.assertMediaKey(key, "上传");

    let body: Uint8Array | string = "";
    if (typeof data === "string") {
      body = data;
    } else if (data instanceof ArrayBuffer) {
      if (data.byteLength > MAX_UPLOAD_BYTES) {
        throw new Error(`图床上传大小超过 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB 限制`);
      }
      body = new Uint8Array(data);
    } else {
      // 流式读取并执行累计大小上限：Workers isolate 内存有限，
      // 无上限缓冲会在请求图床之前 OOM
      const reader = data.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_UPLOAD_BYTES) {
            throw new Error(`图床上传大小超过 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB 限制`);
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      body = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
    }

    const form = new FormData();
    for (const [field, value] of Object.entries(this.config.extraFields || {})) {
      form.append(field, value);
    }
    // multipart 文件名取 key 的末段；图床自行生成 src，应用侧 key 不参与直链
    const filename = key.split("/").pop() || "upload.bin";
    form.append(this.config.fileField, new Blob([body], { type: options?.contentType || "application/octet-stream" }), filename);

    const { ok, status, text } = await this.requestText(this.uploadUrlWithAuth(), {
      method: "POST",
      headers: this.authHeaders(),
      body: form,
    });

    if (!ok) {
      throw new Error(`图床上传失败 (HTTP ${status}): ${snippet(text)}`);
    }

    const directUrl = this.extractDirectUrl(text);
    if (!directUrl) {
      throw new Error(`图床响应中未找到直链，请检查 IMGBED_RESPONSE_TYPE / IMGBED_JSON_PATH 配置。响应片段: ${snippet(text)}`);
    }
    return { url: directUrl };
  }

  /** 判断 URL 是否已属于本图床（外链转存、localize 时跳过，避免重复回传） */
  ownsUrl(url: string): boolean {
    try {
      const origin = new URL(url).origin;
      return origin === this.origin || (this.publicOrigin !== null && origin === this.publicOrigin);
    } catch {
      return false;
    }
  }

  async get(_key: string): Promise<StorageObject | null> {
    // 图床内容引用直链，不经 /cdn/:key 读路径；老键一律按未找到处理
    return null;
  }

  async list(prefix: string, limit = 50): Promise<StorageListItem[]> {
    this.assertMediaKey(prefix, "列出");
    if (this.config.manageApi === "imgbed") return this.listImgbed(Math.max(1, limit));
    if (this.config.manageApi === "lsky") return this.listLsky(Math.max(1, limit));
    throw new Error("图床未配置管理 API (IMGBED_MANAGE_API=imgbed|lsky)，无法列出文件");
  }

  async delete(key: string): Promise<void> {
    this.assertMediaKey(key, "删除");
    const id = key.slice("uploads/".length);
    if (!id) throw new Error("缺少图床文件标识");

    let url: string;
    if (this.config.manageApi === "imgbed") {
      url = this.withAuthQuery(`${this.origin}/api/manage/delete/${id}`);
    } else if (this.config.manageApi === "lsky") {
      url = this.withAuthQuery(`${this.origin}/api/v1/images/${encodeURIComponent(id)}`);
    } else {
      throw new Error("图床未配置管理 API (IMGBED_MANAGE_API=imgbed|lsky)，无法删除文件");
    }

    const { ok, status, text } = await this.requestText(url, {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!ok) {
      throw new Error(`图床删除失败 (HTTP ${status}): ${snippet(text)}`);
    }
  }

  /* ── 内部实现 ─────────────────────────── */

  private assertMediaKey(keyOrPrefix: string, action: string): void {
    if (!keyOrPrefix.startsWith("uploads/")) {
      throw new Error(`图床适配器仅承载 uploads/ 媒体对象，无法${action} "${keyOrPrefix}"；备份等内部对象请使用 R2/S3 提供者`);
    }
  }

  private uploadUrlWithAuth(): string {
    return this.withAuthQuery(this.config.uploadUrl);
  }

  /** authCode/key 等 query 型鉴权对上传与管理接口同样生效 */
  private withAuthQuery(url: string): string {
    if (!this.config.authQuery) return url;
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}${this.config.authQuery}`;
  }

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = { Accept: "application/json" };
    const token = this.config.token;
    if (!token) return headers;
    const style = this.config.authStyle || "bearer";
    if (style === "bearer") {
      headers.Authorization = `Bearer ${token}`;
    } else if (style === "header") {
      headers.Authorization = token;
    } else {
      headers.Authorization = `Basic ${btoa(token)}`;
    }
    return headers;
  }

  private extractDirectUrl(responseText: string): string | null {
    const raw = responseText.trim();
    if (!raw) return null;

    if (this.config.responseType === "text") {
      return this.toDirectUrl(raw);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // 部分图床在 JSON 外层混入告警文本：截取首个 { 到末个 } 再试一次
      const first = raw.indexOf("{");
      const last = raw.lastIndexOf("}");
      if (first < 0 || last <= first) return null;
      try {
        parsed = JSON.parse(raw.slice(first, last + 1));
      } catch {
        return null;
      }
    }

    const candidates = this.config.jsonPath
      ? [this.config.jsonPath]
      : DEFAULT_JSON_PATHS;
    for (const path of candidates) {
      const value = resolveJsonPath(parsed, path);
      if (value) {
        const direct = this.toDirectUrl(value);
        if (direct) return direct;
      }
    }
    return null;
  }

  private toDirectUrl(src: string): string | null {
    if (/^https?:\/\//i.test(src)) return src;
    // 协议相对地址（//cdn.example.com/a.png）按 https 解析，不能拼到本源后面
    if (src.startsWith("//")) return `https:${src}`;
    if (src.startsWith("/")) return `${this.origin}${src}`;
    if (this.config.urlTemplate) {
      return this.config.urlTemplate.replace("{src}", encodeURIComponent(src));
    }
    return null;
  }

  private async listImgbed(limit: number): Promise<StorageListItem[]> {
    // recursive=true：官方默认只列根目录，子目录文件也要对媒体库可见
    const { ok, status, text } = await this.requestText(
      this.withAuthQuery(`${this.origin}/api/manage/list?start=0&count=${limit}&recursive=true`),
      { headers: this.authHeaders() },
    );
    if (!ok) {
      throw new Error(`图床列表获取失败 (HTTP ${status}): ${snippet(text)}`);
    }
    const data = JSON.parse(text) as { files?: { name?: string; metadata?: Record<string, unknown> }[] };
    return (data.files || []).map((file) => {
      const metadata = file.metadata || {};
      // 官方字段为 metadata["File-Size"] 与 metadata.TimeStamp（毫秒时间戳）；
      // 兼容变体字段 size / uploadDate
      const size = readSize(metadata["File-Size"]) ?? readSize(metadata.size) ?? 0;
      const uploaded = readMsDate(metadata.TimeStamp)
        ?? (typeof metadata.uploadDate === "string" && metadata.uploadDate ? metadata.uploadDate : null)
        ?? new Date().toISOString();
      return {
        key: `uploads/${file.name || ""}`,
        size,
        uploaded,
        url: `${this.origin}/file/${file.name || ""}`,
      };
    });
  }

  private async listLsky(limit: number): Promise<StorageListItem[]> {
    const items: StorageListItem[] = [];
    let perPage = 40; // Lsky 默认页长，以首个响应的 per_page 为准
    const maxRequests = 13; // 安全上限：40 条/页 × 13 ≈ 500 条

    for (let page = 1; page <= maxRequests && items.length < limit; page++) {
      const { ok, status, text } = await this.requestText(
        this.withAuthQuery(`${this.origin}/api/v1/images?page=${page}`),
        { headers: this.authHeaders() },
      );
      if (!ok) {
        throw new Error(`图床列表获取失败 (HTTP ${status}): ${snippet(text)}`);
      }
      // 响应是 API 信封包裹的 Laravel 分页器：data.data 为记录数组，data.last_page 为总页数
      const payload = JSON.parse(text) as {
        data?: {
          data?: {
            key?: string;
            size?: number;
            date?: string;
            links?: { url?: string };
          }[];
          per_page?: number;
          last_page?: number;
        };
      };
      const records = payload.data?.data || [];
      if (typeof payload.data?.per_page === "number" && payload.data.per_page > 0) {
        perPage = payload.data.per_page;
      }
      for (const record of records) {
        if (!record.key) continue;
        items.push({
          key: `uploads/${record.key}`,
          size: record.size || 0,
          uploaded: record.date || new Date().toISOString(),
          url: record.links?.url || `${this.origin}/i/${record.key}`,
        });
        if (items.length >= limit) return items;
      }
      if (records.length < perPage || (payload.data?.last_page && page >= payload.data.last_page)) break;
    }
    return items;
  }

  /** fetch 与响应体读取共用同一超时生命周期，防止图床返回响应头后停发响应体导致长时间挂起 */
  private async requestText(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        // 错误信息只带脱敏 URL：query 可能携带 authCode/key 凭据
        throw new Error(`图床请求超时 (${REQUEST_TIMEOUT_MS / 1000}s): ${safeUrlForLog(url)}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 日志与报错用的脱敏 URL：隐藏可能含凭据的 query */
function safeUrlForLog(url: string): string {
  const queryIndex = url.indexOf("?");
  return queryIndex >= 0 ? `${url.slice(0, queryIndex)}?…` : url;
}

/** 读取大小字段：官方响应为字符串形式的字节数 */
function readSize(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** TimeStamp 毫秒时间戳 → ISO 字符串 */
function readMsDate(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value).toISOString();
}

function snippet(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 200)}…` : trimmed;
}
