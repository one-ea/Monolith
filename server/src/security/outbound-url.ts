/**
 * Outbound URL validation helpers to prevent SSRF on server-side fetches
 * (WebDAV backups, external image localization, and Webhook notifications).
 */

export function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

export function isBlockedIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const bytes = parts.map((part) => Number(part));
  if (bytes.some((byte, index) => !/^\d+$/.test(parts[index]) || !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    return false;
  }
  const [a, b] = bytes;
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 0 || b === 168))
    || (a === 198 && (b === 18 || b === 19))
    || a >= 224;
}

function extractMappedIpv4Tail(host: string): string | null {
  if (host.startsWith("::ffff:")) return host.slice("::ffff:".length);
  const marker = ":ffff:";
  const idx = host.indexOf(marker);
  if (idx === -1) return null;
  const prefixParts = host.slice(0, idx).split(":");
  if (prefixParts.length === 5 && prefixParts.every((p) => p.length > 0 && p.length <= 4 && /^0+$/.test(p))) {
    return host.slice(idx + marker.length);
  }
  return null;
}

export function isBlockedIpv6(hostname: string): boolean {
  if (!hostname.includes(":")) return false;
  const host = hostname.toLowerCase();
  if (host === "::" || host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  if (host.startsWith("fc") || host.startsWith("fd") || /^fe[89ab]/.test(host) || host.startsWith("ff")) return true;

  // Handle IPv4-mapped IPv6 addresses in both dotted-decimal (::ffff:127.0.0.1)
  // and WHATWG URL-normalized hex-pair form (::ffff:7f00:1 / 0:0:0:0:0:ffff:7f00:1).
  const tail = extractMappedIpv4Tail(host);
  if (tail !== null) {
    if (tail.includes(".")) return isBlockedIpv4(tail);
    const hexParts = tail.split(":");
    if (hexParts.length === 2 && hexParts.every((p) => /^[0-9a-f]{1,4}$/.test(p))) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      return isBlockedIpv4(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    return true;
  }

  return false;
}

export function isBlockedOutboundHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host || host === "localhost" || host.endsWith(".localhost")) return true;
  return isBlockedIpv4(host) || isBlockedIpv6(host);
}

/** Validates HTTPS-only public outbound URLs for image fetching and webhooks. */
export function isSafeOutboundHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return !isBlockedOutboundHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateWebdavTarget(url: string): { ok: true; baseUrl: string } | { ok: false; error: string } {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      return { ok: false, error: "仅允许 HTTPS 协议的 WebDAV 地址" };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "WebDAV 地址不允许包含用户名或密码" };
    }
    if (parsed.search || parsed.hash) {
      return { ok: false, error: "WebDAV 地址不允许包含查询参数或锚点" };
    }
    if (isBlockedOutboundHostname(parsed.hostname)) {
      return { ok: false, error: "不允许内网地址" };
    }
    return { ok: true, baseUrl: `${parsed.origin}${parsed.pathname.replace(/\/$/, "")}` };
  } catch {
    return { ok: false, error: "无效的 WebDAV 地址" };
  }
}
