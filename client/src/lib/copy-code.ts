/**
 * 「复制代码」按钮的点击处理。`renderMarkdown` 会给每个代码块生成 `.copy-code-btn`，
 * 任何渲染 Markdown 的容器（文章正文、修订对比面板等）都应把点击事件交给这里，
 * 否则按钮点了没有反应。
 *
 * 用事件委托：容器只需要 `onClick={handleCopyCodeClick}`，不需要知道内部结构。
 */
export function handleCopyCodeClick(event: React.MouseEvent<HTMLElement>): void {
  const target = event.target as HTMLElement | null;
  const button = target?.closest(".copy-code-btn");
  if (!(button instanceof HTMLElement)) return;

  const wrapper = button.closest(".code-block-wrapper");
  const codeNode = wrapper?.querySelector("code");
  if (!codeNode?.textContent) return;

  // 固定 SVG 常量（避免从 DOM 属性读取后设 innerHTML 的 XSS 风险）
  const COPY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
  const CHECK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-green-400"><path d="M20 6 9 17l-5-5"/></svg>';

  navigator.clipboard
    .writeText(codeNode.textContent)
    .then(() => {
      button.innerHTML = CHECK_SVG;
      window.setTimeout(() => {
        button.innerHTML = COPY_SVG;
      }, 2000);
    })
    .catch((error: unknown) => {
      console.error("复制代码失败", error);
    });
}
