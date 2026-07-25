import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

interface PendingHighlight<T extends HTMLElement> {
  element: T;
  clientX: number;
  clientY: number;
}

/**
 * 将指针位置按动画帧写入按钮局部渐变变量，避免高频 pointermove 触发布局抖动。
 */
export function useGradientPointer<T extends HTMLElement>() {
  const frame = useRef<number | null>(null);
  const pending = useRef<PendingHighlight<T> | null>(null);

  /** 在下一帧统一读取尺寸并更新局部高光坐标。 */
  const flushHighlight = () => {
    frame.current = null;
    const next = pending.current;
    if (!next) return;
    const rect = next.element.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((next.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((next.clientY - rect.top) / rect.height) * 100));
    next.element.style.setProperty("--mx", `${x}%`);
    next.element.style.setProperty("--my", `${y}%`);
  };

  /** 记录最新指针位置，同一渲染帧最多更新一次样式。 */
  const onPointerMove = (event: ReactPointerEvent<T>) => {
    pending.current = {
      element: event.currentTarget,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    if (frame.current === null) frame.current = window.requestAnimationFrame(flushHighlight);
  };

  /** 指针离开后让高光平滑回到按钮中心。 */
  const onPointerLeave = (event: ReactPointerEvent<T>) => {
    pending.current = null;
    event.currentTarget.style.setProperty("--mx", "50%");
    event.currentTarget.style.setProperty("--my", "50%");
  };

  useEffect(
    () => () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    },
    [],
  );

  return { onPointerMove, onPointerLeave };
}
