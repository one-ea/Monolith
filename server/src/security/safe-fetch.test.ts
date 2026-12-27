import { describe, expect, it } from "vitest";
import { safeOutboundFetch } from "./safe-fetch";

describe("safeOutboundFetch SSRF & quota guard", () => {
  it("blocks private initial URLs before invoking fetch", async () => {
    let called = false;
    const res = await safeOutboundFetch("https://[::ffff:127.0.0.1]/feed.xml", {
      fetchImpl: async () => {
        called = true;
        return new Response("bad");
      },
    });
    expect(called).toBe(false);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("blocked_url");
  });

  it("blocks 302 redirects pointing to private or HTTP targets", async () => {
    const res = await safeOutboundFetch("https://example.com/start", {
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { Location: "http://169.254.169.254/latest/meta-data/" },
        }),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("blocked_url");
  });

  it("follows safe HTTPS redirects and returns decoded UTF-8 body", async () => {
    const seen: string[] = [];
    const res = await safeOutboundFetch("https://a.example.com/feed", {
      allowedContentTypes: ["application/rss+xml", "text/xml"],
      fetchImpl: async (input) => {
        const url = String(input);
        seen.push(url);
        if (url === "https://a.example.com/feed") {
          return new Response(null, { status: 301, headers: { Location: "https://b.example.com/rss.xml" } });
        }
        return new Response("<rss>你好</rss>", {
          status: 200,
          headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
        });
      },
    });
    expect(seen).toEqual(["https://a.example.com/feed", "https://b.example.com/rss.xml"]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.finalUrl).toBe("https://b.example.com/rss.xml");
      expect(res.text()).toBe("<rss>你好</rss>");
    }
  });

  it("rejects responses exceeding maxRedirects, maxBytes, or contentType", async () => {
    const tooMany = await safeOutboundFetch("https://loop.example.com/0", {
      maxRedirects: 2,
      fetchImpl: async (input) => {
        const n = Number(String(input).split("/").pop()) + 1;
        return new Response(null, { status: 302, headers: { Location: `https://loop.example.com/${n}` } });
      },
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.reason).toBe("too_many_redirects");

    const tooLarge = await safeOutboundFetch("https://big.example.com/feed", {
      maxBytes: 10,
      fetchImpl: async () => new Response("0123456789ABCDEF", { status: 200 }),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.reason).toBe("body_too_large");

    const badType = await safeOutboundFetch("https://html.example.com/page", {
      allowedContentTypes: ["xml"],
      fetchImpl: async () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } }),
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.reason).toBe("unsupported_content_type");
  });

  it("handles POST 307 redirects safely and rejects 302 downgrades or SSRF hops", async () => {
    const downgrade = await safeOutboundFetch("https://wm.example.com/inbox", {
      method: "POST",
      body: "source=a&target=b",
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { Location: "https://wm.example.com/new" } }),
    });
    expect(downgrade.ok).toBe(false);
    if (!downgrade.ok) expect(downgrade.reason).toBe("invalid_redirect");

    const ssrfHop = await safeOutboundFetch("https://wm.example.com/inbox", {
      method: "POST",
      body: "source=a&target=b",
      fetchImpl: async () =>
        new Response(null, { status: 307, headers: { Location: "https://127.0.0.1/internal" } }),
    });
    expect(ssrfHop.ok).toBe(false);
    if (!ssrfHop.ok) expect(ssrfHop.reason).toBe("blocked_url");

    const methods: string[] = [];
    const bodies: string[] = [];
    const ok = await safeOutboundFetch("https://wm.example.com/old", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "source=a&target=b",
      fetchImpl: async (input, init) => {
        methods.push(init?.method || "GET");
        bodies.push(String(init?.body || ""));
        if (String(input) === "https://wm.example.com/old") {
          return new Response(null, { status: 307, headers: { Location: "https://wm.example.com/new" } });
        }
        return new Response("accepted", { status: 202 });
      },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.status).toBe(202);
    expect(methods).toEqual(["POST", "POST"]);
    expect(bodies).toEqual(["source=a&target=b", "source=a&target=b"]);
  });
});
