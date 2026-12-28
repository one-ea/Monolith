import { describe, expect, it } from "vitest";
import { parseFriendFeedXml } from "./feed-parser";

describe("parseFriendFeedXml", () => {
  it("parses RSS 2.0 items, strips HTML, decodes CDATA and drops unsafe links", () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Friend Blog</title>
        <item>
          <guid>post-1</guid>
          <title><![CDATA[边缘计算 &amp; 设计]]></title>
          <link>https://friend.example.com/posts/1</link>
          <description><![CDATA[<p>你好 <b>世界</b></p><script>alert(1)</script ><style>body{color:red}</style foo="x"><script>dropped]]></description>
          <pubDate>Sun, 27 Dec 2026 08:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Bad Link</title>
          <link>javascript:alert(1)</link>
        </item>
      </channel></rss>`;

    const items = parseFriendFeedXml(rss);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      guid: "post-1",
      title: "边缘计算 & 设计",
      url: "https://friend.example.com/posts/1",
      summary: "你好 世界",
      publishedAt: "2026-12-27T08:00:00.000Z",
    });
  });

  it("parses Atom 1.0 feeds and prefers alternate link", () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>urn:uuid:abc</id>
          <title>Atom Note</title>
          <link rel="self" href="https://atom.example.com/feed.xml"/>
          <link rel="alternate" href="https://atom.example.com/posts/atom-note"/>
          <summary type="html">&lt;div&gt;摘要内容&lt;/div&gt;</summary>
          <updated>2026-12-28T01:00:00Z</updated>
        </entry>
      </feed>`;

    const items = parseFriendFeedXml(atom);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      guid: "urn:uuid:abc",
      title: "Atom Note",
      url: "https://atom.example.com/posts/atom-note",
      summary: "摘要内容",
      publishedAt: "2026-12-28T01:00:00.000Z",
    });
  });

  it("enforces maxItems limit and deduplicates repeated guid", () => {
    const rss = `<rss><channel>
      <item><guid>dup</guid><title>A</title><link>https://a.test/1</link></item>
      <item><guid>dup</guid><title>B</title><link>https://a.test/2</link></item>
      <item><guid>u2</guid><title>C</title><link>https://a.test/3</link></item>
    </channel></rss>`;
    const items = parseFriendFeedXml(rss, 1);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("A");
  });
});
