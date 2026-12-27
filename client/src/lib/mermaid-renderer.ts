import DOMPurify from "dompurify";

type MermaidModule = typeof import("mermaid")["default"];

let mermaidInstance: MermaidModule | null = null;
let mermaidPromise: Promise<MermaidModule> | null = null;
let renderCounter = 0;

export async function ensureMermaidLoaded(): Promise<MermaidModule> {
  if (mermaidInstance) return mermaidInstance;
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
      .then((mod) => {
        mermaidInstance = mod.default;
        return mermaidInstance;
      })
      .catch((err) => {
        mermaidPromise = null;
        throw err;
      });
  }
  return mermaidPromise;
}

export function getDocumentDiagramMode(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-mode") === "light" ? "light" : "dark";
}

function setMermaidErrorNote(block: HTMLElement, message: string | null): void {
  const existing = block.querySelector<HTMLElement>("[data-mermaid-error]");
  if (!message) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.textContent = message;
    return;
  }
  const note = document.createElement("p");
  note.setAttribute("data-mermaid-error", "1");
  note.className = "mermaid-error-note";
  note.textContent = message;
  block.appendChild(note);
}

/**
 * 在容器内按需渲染所有 `[data-mermaid-block]` 占位块：
 * - 无块时不触发 dynamic import("mermaid")，保持零首屏开销
 * - 强制 `securityLevel: "strict"` 与 `htmlLabels: false`
 * - 输出经 DOMPurify SVG 白名单二次净化，禁用 foreignObject / script / iframe
 * - 渲染失败自动保留原始转义源码并附加简洁提示
 */
export async function renderMermaidBlocks(
  container: HTMLElement,
  options?: { signal?: AbortSignal; forceMode?: "light" | "dark" },
): Promise<{ rendered: number; failed: number }> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>("[data-mermaid-block]"));
  if (blocks.length === 0) return { rendered: 0, failed: 0 };

  const mermaid = await ensureMermaidLoaded();
  if (options?.signal?.aborted) return { rendered: 0, failed: 0 };

  const mode = options?.forceMode ?? getDocumentDiagramMode();
  const theme = mode === "dark" ? "dark" : "default";

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    imageLabels: false,
    darkMode: mode === "dark",
    theme,
  });

  let rendered = 0;
  let failed = 0;

  for (const block of blocks) {
    if (options?.signal?.aborted) break;
    const diagramEl = block.querySelector<HTMLElement>("[data-mermaid-diagram]");
    const codeEl = block.querySelector<HTMLElement>(".mermaid-source code");
    const source = (codeEl?.textContent || "").trim();
    if (!diagramEl || !source) continue;

    if (
      block.dataset.mermaidRenderedMode === mode
      && block.dataset.mermaidSource === source
      && block.classList.contains("is-rendered")
    ) {
      rendered += 1;
      continue;
    }

    try {
      renderCounter += 1;
      const result = await mermaid.render(`monolith-mermaid-${renderCounter}`, source, {
        config: {
          securityLevel: "strict",
          imageLabels: false,
          darkMode: mode === "dark",
          theme,
        },
      });
      if (options?.signal?.aborted) break;

      const safeSvg = DOMPurify.sanitize(result.svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ["foreignObject", "script", "iframe"],
      });
      if (!safeSvg.trim()) {
        throw new Error("图表输出为空");
      }

      diagramEl.innerHTML = safeSvg;
      diagramEl.hidden = false;
      block.classList.add("is-rendered");
      block.dataset.mermaidRenderedMode = mode;
      block.dataset.mermaidSource = source;
      setMermaidErrorNote(block, null);
      rendered += 1;
    } catch {
      if (options?.signal?.aborted) break;
      diagramEl.innerHTML = "";
      diagramEl.hidden = true;
      block.classList.remove("is-rendered");
      delete block.dataset.mermaidRenderedMode;
      setMermaidErrorNote(block, "Mermaid 图表渲染失败，已回退为源码显示。");
      failed += 1;
    }
  }

  return { rendered, failed };
}
