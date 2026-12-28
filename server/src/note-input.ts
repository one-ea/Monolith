import type { CreateNoteInput, UpdateNoteInput } from "./storage/interfaces";

export const MAX_NOTE_CONTENT_LENGTH = 1000;
export const MAX_NOTE_MEDIA_COUNT = 9;
export const MAX_NOTE_TAGS_COUNT = 8;

function isSafeNoteUrl(raw: string, allowRelativeCdn: boolean): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (allowRelativeCdn && value.startsWith("/cdn/")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeStringArray(raw: unknown, maxCount: number, mapper?: (item: string) => string | null): string[] | null {
  if (!Array.isArray(raw)) return null;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") return null;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const normalized = mapper ? mapper(trimmed) : trimmed;
    if (normalized === null) return null;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= maxCount) break;
  }
  return result;
}

export function parseCreateNoteInput(
  body: Record<string, unknown>,
): { ok: true; data: CreateNoteInput } | { ok: false; error: string } {
  if (typeof body.content !== "string") {
    return { ok: false, error: "content 必须为字符串" };
  }
  const content = body.content.trim();
  if (!content) {
    return { ok: false, error: "碎碎念内容不能为空" };
  }
  if (Array.from(content).length > MAX_NOTE_CONTENT_LENGTH) {
    return { ok: false, error: `碎碎念内容不能超过 ${MAX_NOTE_CONTENT_LENGTH} 字` };
  }

  let mediaUrls: string[] = [];
  if (body.mediaUrls !== undefined) {
    const parsed = normalizeStringArray(body.mediaUrls, MAX_NOTE_MEDIA_COUNT, (url) =>
      isSafeNoteUrl(url, true) ? url : null,
    );
    if (!parsed) return { ok: false, error: "mediaUrls 包含无效或不支持的图片地址" };
    mediaUrls = parsed;
  }

  let linkUrl = "";
  if (body.linkUrl !== undefined && body.linkUrl !== "") {
    if (typeof body.linkUrl !== "string" || !isSafeNoteUrl(body.linkUrl, false)) {
      return { ok: false, error: "linkUrl 仅支持有效的 http/https 链接" };
    }
    linkUrl = body.linkUrl.trim();
  }

  const linkTitle = typeof body.linkTitle === "string" ? body.linkTitle.trim().slice(0, 120) : "";

  let tags: string[] = [];
  if (body.tags !== undefined) {
    const parsed = normalizeStringArray(body.tags, MAX_NOTE_TAGS_COUNT, (tag) => tag.slice(0, 32));
    if (!parsed) return { ok: false, error: "tags 必须为字符串数组" };
    tags = parsed;
  }

  return {
    ok: true,
    data: {
      content,
      mediaUrls,
      linkUrl,
      linkTitle,
      tags,
      pinned: typeof body.pinned === "boolean" ? body.pinned : false,
      published: typeof body.published === "boolean" ? body.published : true,
    },
  };
}

export function parseUpdateNoteInput(
  body: Record<string, unknown>,
): { ok: true; data: UpdateNoteInput } | { ok: false; error: string } {
  const data: UpdateNoteInput = {};

  if (body.content !== undefined) {
    if (typeof body.content !== "string") return { ok: false, error: "content 必须为字符串" };
    const trimmed = body.content.trim();
    if (!trimmed) return { ok: false, error: "碎碎念内容不能为空" };
    if (Array.from(trimmed).length > MAX_NOTE_CONTENT_LENGTH) {
      return { ok: false, error: `碎碎念内容不能超过 ${MAX_NOTE_CONTENT_LENGTH} 字` };
    }
    data.content = trimmed;
  }
  if (body.mediaUrls !== undefined) {
    const parsed = normalizeStringArray(body.mediaUrls, MAX_NOTE_MEDIA_COUNT, (url) =>
      isSafeNoteUrl(url, true) ? url : null,
    );
    if (!parsed) return { ok: false, error: "mediaUrls 包含无效或不支持的图片地址" };
    data.mediaUrls = parsed;
  }
  if (body.linkUrl !== undefined) {
    if (body.linkUrl === "") {
      data.linkUrl = "";
    } else if (typeof body.linkUrl === "string" && isSafeNoteUrl(body.linkUrl, false)) {
      data.linkUrl = body.linkUrl.trim();
    } else {
      return { ok: false, error: "linkUrl 仅支持有效的 http/https 链接" };
    }
  }
  if (body.linkTitle !== undefined) {
    if (typeof body.linkTitle !== "string") return { ok: false, error: "linkTitle 必须为字符串" };
    data.linkTitle = body.linkTitle.trim().slice(0, 120);
  }
  if (body.tags !== undefined) {
    const parsed = normalizeStringArray(body.tags, MAX_NOTE_TAGS_COUNT, (tag) => tag.slice(0, 32));
    if (!parsed) return { ok: false, error: "tags 必须为字符串数组" };
    data.tags = parsed;
  }
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== "boolean") return { ok: false, error: "pinned 必须为布尔值" };
    data.pinned = body.pinned;
  }
  if (body.published !== undefined) {
    if (typeof body.published !== "boolean") return { ok: false, error: "published 必须为布尔值" };
    data.published = body.published;
  }

  return { ok: true, data };
}
