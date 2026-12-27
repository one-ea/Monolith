import { describe, expect, it, vi } from "vitest";

vi.mock("dompurify", () => ({
  default: {
    sanitize: (html: string) => html,
  },
}));

import { hasMermaidBlock, renderMarkdown } from "../src/lib/markdown";

describe("mermaid markdown placeholder & safety", () => {
  it("detects mermaid fenced blocks without false positives", () => {
    expect(hasMermaidBlock("```mermaid\ngraph TD\nA-->B\n```")).toBe(true);
    expect(hasMermaidBlock("  ~~~mermaid\nsequenceDiagram\nA->>B: hi\n~~~")).toBe(true);
    expect(hasMermaidBlock("inline `mermaid` text")).toBe(false);
    expect(hasMermaidBlock("```ts\nconst mermaid = true;\n```")).toBe(false);
    expect(hasMermaidBlock("")).toBe(false);
  });

  it("renders escaped fallback source with copy button and sanitizes HTML inside mermaid block", () => {
    const html = renderMarkdown("```mermaid\nflowchart LR\n  A[<script>alert(1)</script>] --> B\n```");
    expect(html).toContain("data-mermaid-block");
    expect(html).toContain("data-mermaid-diagram");
    expect(html).toContain("mermaid-source");
    expect(html).toContain("copy-code-btn");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });
});
