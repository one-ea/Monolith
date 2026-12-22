import { describe, expect, it } from "vitest";
import {
  isBlockedOutboundHostname,
  isSafeOutboundHttpsUrl,
  validateWebdavTarget,
} from "./outbound-url";

describe("outbound-url SSRF guard", () => {
  it("allows standard public HTTPS URLs for webhooks and images", () => {
    expect(isSafeOutboundHttpsUrl("https://hooks.example.com/notify")).toBe(true);
    expect(isSafeOutboundHttpsUrl("https://cdn.example.com/a/b.png?w=800")).toBe(true);
    expect(isSafeOutboundHttpsUrl("https://discord.com/api/webhooks/123/abc")).toBe(true);
  });

  it("blocks non-HTTPS schemes, embedded credentials, and invalid URLs", () => {
    expect(isSafeOutboundHttpsUrl("http://hooks.example.com/notify")).toBe(false);
    expect(isSafeOutboundHttpsUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeOutboundHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeOutboundHttpsUrl("https://user:pass@hooks.example.com/notify")).toBe(false);
    expect(isSafeOutboundHttpsUrl("not-a-url")).toBe(false);
  });

  it("blocks loopback, RFC1918, link-local, metadata, and private IPv6 hosts", () => {
    const blocked = [
      "https://localhost/hook",
      "https://sub.localhost/hook",
      "https://127.0.0.1/hook",
      "https://10.0.0.1/hook",
      "https://172.16.5.4/hook",
      "https://192.168.1.10/hook",
      "https://169.254.169.254/latest/meta-data/",
      "https://100.64.0.1/hook",
      "https://[::1]/hook",
      "https://[fd00::1]/hook",
      "https://[fe80::1]/hook",
      "https://[::ffff:127.0.0.1]/hook",
      "https://[::ffff:169.254.169.254]/hook",
      "https://[0:0:0:0:0:ffff:7f00:1]/hook",
      "https://[::ffff:a00:1]/hook",
    ];
    for (const url of blocked) {
      expect(isSafeOutboundHttpsUrl(url), `Expected blocked: ${url}`).toBe(false);
    }
    expect(isSafeOutboundHttpsUrl("https://[::ffff:8.8.8.8]/hook")).toBe(true);
    expect(isBlockedOutboundHostname("example.com")).toBe(false);
    expect(isBlockedOutboundHostname("172.32.0.1")).toBe(false);
  });

  it("preserves WebDAV validation constraints", () => {
    expect(validateWebdavTarget("https://dav.example.com/backup/")).toEqual({
      ok: true,
      baseUrl: "https://dav.example.com/backup",
    });
    expect(validateWebdavTarget("https://dav.example.com/backup?token=1").ok).toBe(false);
    expect(validateWebdavTarget("https://192.168.1.1/dav").ok).toBe(false);
    expect(validateWebdavTarget("http://dav.example.com/backup").ok).toBe(false);
  });
});
