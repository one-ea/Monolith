import { describe, expect, it } from "vitest";
import {
  extractTargetPostSlug,
  extractWebmentionMetadata,
  parseWebmentionEndpoint,
  verifySourceLinksTarget,
} from "./webmention";

describe("webmention helpers", () => {
  it("discovers endpoints with Link header precedence and ignores HTML comments", () => {
    const html = `
      <!-- <link rel="webmention" href="https://evil.example/comment"> -->
      <html><head>
        <link rel="stylesheet" href="/app.css">
        <link rel='alternate webmention' href="/wm/endpoint">
      </head><body><a rel="webmention" href="https://other.example/wm">wm</a></body></html>
    `;

    expect(
      parseWebmentionEndpoint({
        linkHeader: '<https://header.example/wm>; rel="webmention"',
        html,
        baseUrl: "https://site.example/post",
      }),
    ).toBe("https://header.example/wm");

    expect(
      parseWebmentionEndpoint({
        linkHeader: '<https://other.example/hub>; rel="hub"',
        html,
        baseUrl: "https://site.example/post",
      }),
    ).toBe("https://site.example/wm/endpoint");

    expect(
      parseWebmentionEndpoint({
        html: '<!-- comment --><a rel="webmention" href="https://a.example/wm">WM</a>',
        baseUrl: "https://site.example/post",
      }),
    ).toBe("https://a.example/wm");
  });

  it("verifies outbound links ignoring fragments, trailing slashes, and decoding &amp;", () => {
    const html = `
      <!-- <a href="https://blog.example.com/posts/hidden">no</a> -->
      <p>Read <a href="https://blog.example.com/posts/edge-stele/?ref=1&amp;src=wm#top">this</a>.</p>
    `;
    expect(verifySourceLinksTarget(html, "https://blog.example.com/posts/edge-stele?ref=1&src=wm")).toBe(true);
    expect(verifySourceLinksTarget(html, "https://blog.example.com/posts/hidden")).toBe(false);
    expect(verifySourceLinksTarget(html, "https://blog.example.com/posts/other")).toBe(false);
  });

  it("extracts plain-text metadata and strips HTML tags", () => {
    const html = `
      <html><head>
        <title><b>Hello</b> &amp; World &amp;lt;safe&amp;gt;</title>
        <meta name="author" content="Alice &lt;Dev&gt;">
        <meta property="og:description" content="Great &quot;edge&quot; article">
      </head></html>
    `;
    expect(extractWebmentionMetadata(html, "https://alice.example.com/post-1")).toEqual({
      sourceTitle: "Hello & World &lt;safe&gt;",
      authorName: "Alice",
      excerpt: 'Great "edge" article',
    });
  });

  it("extracts target post slug only from same-origin /posts/<slug>", () => {
    expect(extractTargetPostSlug("https://blog.example.com/posts/edge-stele/", "https://blog.example.com")).toBe("edge-stele");
    expect(extractTargetPostSlug("https://other.example.com/posts/edge-stele", "https://blog.example.com")).toBeNull();
    expect(extractTargetPostSlug("https://blog.example.com/posts/a/b", "https://blog.example.com")).toBeNull();
    expect(extractTargetPostSlug("https://blog.example.com/notes", "https://blog.example.com")).toBeNull();
  });
});
