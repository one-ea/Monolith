import { useEffect, type RefObject } from "react";
import { renderMermaidBlocks } from "@/lib/mermaid-renderer";

/**
 * 在文章 / 文档 / 编辑器预览容器中按需渲染 Mermaid 围栏块，
 * 并在切换明暗主题（html[data-mode]）或打印（beforeprint / afterprint）时自动重绘。
 */
export function useMermaidRenderer(
  containerRef: RefObject<HTMLElement | null>,
  htmlContent: string,
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !htmlContent.includes("data-mermaid-block")) return;

    let controller = new AbortController();
    const triggerRender = (forceMode?: "light" | "dark") => {
      controller.abort();
      controller = new AbortController();
      void renderMermaidBlocks(container, { signal: controller.signal, forceMode }).catch(() => {});
    };

    triggerRender();

    const observer = new MutationObserver(() => {
      triggerRender();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-mode"],
    });

    const handleBeforePrint = () => triggerRender("light");
    const handleAfterPrint = () => triggerRender();
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);

    return () => {
      controller.abort();
      observer.disconnect();
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [containerRef, htmlContent]);
}
