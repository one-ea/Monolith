import { describe, expect, it } from "vitest";
import {
  collectStaticPostAuditIssues,
  extractAuditUrls,
  isAuditDomainIgnored,
  parseIgnoredAuditDomains,
} from "./content-audit";

describe("content-audit helpers", () => {
  it("extracts links and images linearly while skipping code fences, inline code, data URIs, and relative links", () => {
    const markdown = [
      "Intro [Docs](https://example.com/docs \"title\") and [Home](/posts/local) and [Mail](mailto:a@b.com) and [Legacy](vbscript:msgbox(1)).",
      "Inline code `[skip](https://code.example.com)` and `![skip](https://code.example.com/a.png)`.",
      "```md",
      "[fence](https://fence.example.com)",
      "![fence](https://fence.example.com/b.png)",
      "```",
      "Real image ![cover](https://cdn.example.com/cover.webp) and ![](https://cdn.example.com/no-alt.png).",
      "Inline data ![](data:image/png;base64,aaaa) should be ignored.",
      "Duplicate [Again](https://example.com/docs) and paren link [Wiki](https://en.wikipedia.org/wiki/Foo_(bar)).",
    ].join("\n");

    const extracted = extractAuditUrls(markdown);
    expect(extracted.links).toEqual([
      "https://example.com/docs",
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
    expect(extracted.images).toEqual([
      { url: "https://cdn.example.com/cover.webp", alt: "cover" },
      { url: "https://cdn.example.com/no-alt.png", alt: "" },
    ]);
  });

  it("parses and matches ignored domains with wildcards, trailing dots, and cap of 100", () => {
    const raw = "  *.Example.COM. , bad host, http://no, foo.bar, example.com, sub..bad ";
    const domains = parseIgnoredAuditDomains(raw);
    expect(domains).toEqual(["example.com", "foo.bar"]);
    expect(isAuditDomainIgnored("https://docs.example.com/page", domains)).toBe(true);
    expect(isAuditDomainIgnored("https://example.com", domains)).toBe(true);
    expect(isAuditDomainIgnored("https://notexample.com", domains)).toBe(false);

    const many = Array.from({ length: 130 }, (_, idx) => `d${idx}.example.org`).join("\n");
    expect(parseIgnoredAuditDomains(many)).toHaveLength(100);
  });

  it("collects stale_post, missing_excerpt, up to 3 missing_image_alt, and broken_wikilink while excluding drafts", () => {
    const now = Date.parse("2026-12-28T00:00:00Z");
    const issues = collectStaticPostAuditIssues(
      [
        {
          slug: "old-post",
          title: "Old Post",
          published: true,
          excerpt: "",
          updatedAt: "2025-10-01 00:00:00",
          content: [
            "![](https://img.example.com/1.png)",
            "![](https://img.example.com/2.png)",
            "![](https://img.example.com/3.png)",
            "![](https://img.example.com/4.png)",
            "See [[fresh-post]] and [[missing-slug]] and [[draft-post]].",
          ].join("\n"),
        },
        {
          slug: "fresh-post",
          title: "Fresh",
          published: true,
          excerpt: "Has excerpt",
          updatedAt: "2026-12-20T00:00:00Z",
          content: "![ok](https://img.example.com/ok.png)",
        },
        {
          slug: "draft-post",
          title: "Draft",
          published: false,
          excerpt: "",
          updatedAt: "2020-01-01T00:00:00Z",
          content: "[[nowhere]]",
        },
      ],
      { staleDays: 365, now },
    );

    expect(issues.filter((i) => i.postSlug === "draft-post")).toHaveLength(0);
    expect(issues.filter((i) => i.type === "stale_post").map((i) => i.postSlug)).toEqual(["old-post"]);
    expect(issues.filter((i) => i.type === "missing_excerpt").map((i) => i.postSlug)).toEqual(["old-post"]);
    expect(issues.filter((i) => i.type === "missing_image_alt")).toHaveLength(3);
    expect(issues.filter((i) => i.type === "broken_wikilink").map((i) => i.target)).toEqual([
      "missing-slug",
      "draft-post",
    ]);
  });
});
