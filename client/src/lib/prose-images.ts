export interface LightboxImageItem {
  src: string;
  alt: string;
}

const MIN_LIGHTBOX_DIMENSION = 40;

function getImageSrc(img: HTMLImageElement): string {
  return (img.currentSrc || img.getAttribute("src") || "").trim();
}

export function isEligibleLightboxImage(img: HTMLImageElement): boolean {
  if (img.getAttribute("aria-hidden") === "true") return false;
  if (img.classList.contains("no-lightbox")) return false;
  if (img.closest(".no-lightbox, .katex, .code-block-wrapper")) return false;
  if (!getImageSrc(img)) return false;

  // 若图片已加载且尺寸明显是内联小图标，则不拉起全屏灯箱
  if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
    if (img.naturalWidth < MIN_LIGHTBOX_DIMENSION && img.naturalHeight < MIN_LIGHTBOX_DIMENSION) {
      return false;
    }
  }
  return true;
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif", "svg"]);

function isImageHref(href: string): boolean {
  try {
    const parsed = new URL(href, "https://monolith.local");
    const lastSegment = parsed.pathname.split("/").pop() || "";
    const dotIndex = lastSegment.lastIndexOf(".");
    if (dotIndex < 0) return false;
    return IMAGE_EXTENSIONS.has(lastSegment.slice(dotIndex + 1).toLowerCase());
  } catch {
    return false;
  }
}

/**
 * 收集正文容器内所有支持灯箱预览的图片，并定位被点击图片的下标。
 * 若点击目标位于外链 `<a>` 内（且该链接不是指向图片自身），交由浏览器跳转。
 */
export function resolveLightboxClick(
  container: HTMLElement | null,
  target: EventTarget | null,
): { images: LightboxImageItem[]; index: number } | null {
  if (!container || !(target instanceof Element)) return null;
  const img = target.closest("img");
  if (!(img instanceof HTMLImageElement) || !container.contains(img)) return null;
  if (!isEligibleLightboxImage(img)) return null;

  const anchor = img.closest("a");
  if (anchor && container.contains(anchor)) {
    const href = (anchor.getAttribute("href") || "").trim();
    const src = getImageSrc(img);
    const linksToImage = href === src || isImageHref(href);
    if (!linksToImage) return null;
  }

  const allImgs = Array.from(container.querySelectorAll<HTMLImageElement>("img"))
    .filter(isEligibleLightboxImage);

  const index = allImgs.indexOf(img);
  if (index === -1) return null;

  const images: LightboxImageItem[] = allImgs.map((node) => ({
    src: getImageSrc(node),
    alt: (node.getAttribute("alt") || "").trim(),
  }));

  return { images, index };
}

export function stepLightboxIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return (current + delta + total) % total;
}
