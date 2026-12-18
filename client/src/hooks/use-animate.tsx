import { useEffect, useRef, useState } from "react";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 滚动进入视口时触发动画
 * - 尊重 prefers-reduced-motion（直接可见）
 * - 快速滚动、锚点跳转或已滚过视口的元素立即显现，并取消交错延迟避免长久透明滞留
 */
export function useInView(threshold = 0, once = true) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ isVisible: boolean; immediate: boolean }>(() => ({
    isVisible: prefersReducedMotion(),
    immediate: prefersReducedMotion(),
  }));

  useEffect(() => {
    if (state.isVisible && once) return;
    const el = ref.current;
    if (!el) return;

    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setState({ isVisible: true, immediate: true });
      return;
    }

    const revealIfReached = (immediate: boolean) => {
      const rect = el.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 160) {
        setState({ isVisible: true, immediate });
        return true;
      }
      return false;
    };

    // 若用户已经向下滚动过，再挂载的卡片直接快速显现不叠加长延迟
    if (revealIfReached(window.scrollY > 80)) return;

    let done = false;
    const finish = (immediate: boolean) => {
      if (done && once) return;
      done = true;
      setState({ isVisible: true, immediate });
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight + 160) {
          finish(true);
          if (once) observer.disconnect();
        } else if (!once) {
          setState({ isVisible: false, immediate: false });
        }
      },
      { threshold, rootMargin: "160px 0px 160px 0px" }
    );

    const onScroll = () => {
      if (revealIfReached(true) && once) {
        observer.disconnect();
        window.removeEventListener("scroll", onScroll);
      }
    };

    observer.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [threshold, once, state.isVisible]);

  return { ref, isVisible: state.isVisible, immediate: state.immediate };
}

/**
 * 动画入场组件
 * 包裹任意内容，进入或经过视口时触发 CSS 动画
 */
export function AnimateIn({
  children,
  animation = "animate-fade-in-up",
  delay = "",
  className = "",
  as: Tag = "div",
}: {
  children: React.ReactNode;
  animation?: string;
  delay?: string;
  className?: string;
  as?: React.ElementType;
}) {
  const { ref, isVisible, immediate } = useInView(0);
  const appliedDelay = immediate ? "" : delay;

  return (
    <Tag
      ref={ref}
      className={`${isVisible ? `${animation} ${appliedDelay}` : "opacity-0"} ${className}`}
      style={{ willChange: isVisible ? "auto" : "transform, opacity" }}
    >
      {children}
    </Tag>
  );
}
