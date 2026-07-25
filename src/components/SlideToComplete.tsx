import { Check, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";

interface SlideToCompleteProps {
  disabled?: boolean;
  reducedMotion?: boolean;
  label?: string;
  ariaLabel?: string;
  onInteraction: (active: boolean) => void;
  onComplete: () => Promise<void>;
}

/** 提醒窗口的主操作滑块，采用 Pointer Capture 保证拖动始终 1:1 跟手。 */
export function SlideToComplete({
  disabled = false,
  reducedMotion = false,
  label = "向右滑动完成",
  ariaLabel = "向右滑动完成提醒",
  onInteraction,
  onComplete,
}: SlideToCompleteProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [available, setAvailable] = useState(0);
  const [dragging, setDragging] = useState(false);
  const pointerId = useRef<number | null>(null);
  const progressRef = useRef(0);
  const committingRef = useRef(false);

  /** 根据指针位置更新滑块进度，并限制在有效轨道范围内。 */
  const updateProgress = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const thumbSize = 46;
    const nextAvailable = Math.max(1, rect.width - thumbSize - 12);
    setAvailable(nextAvailable);
    const nextProgress = Math.max(
      0,
      Math.min(1, (clientX - rect.left - thumbSize / 2 - 6) / nextAvailable),
    );
    progressRef.current = nextProgress;
    setProgress(nextProgress);
  };

  /** 提交滑块动作；保存成功前保持交互态，避免倒计时与完成请求竞争。 */
  const commit = async () => {
    if (committingRef.current) return false;
    committingRef.current = true;
    progressRef.current = 1;
    setProgress(1);
    try {
      await onComplete();
      return true;
    } catch {
      progressRef.current = 0;
      setProgress(0);
      return false;
    } finally {
      committingRef.current = false;
    }
  };

  /** 结束拖动：达到阈值时提交，否则回弹到起点。 */
  const release = async () => {
    if (!dragging) return;
    setDragging(false);
    pointerId.current = null;
    if (progressRef.current >= 0.8) {
      await commit();
      onInteraction(false);
    } else {
      progressRef.current = 0;
      setProgress(0);
      onInteraction(false);
    }
  };

  /** 开始拖动并捕获当前指针，使越出轨道后仍能连续跟随。 */
  const beginDrag = (clientX: number, nextPointerId: number, capture?: () => void) => {
    if (disabled || pointerId.current !== null) return;
    pointerId.current = nextPointerId;
    try {
      capture?.();
    } catch {
      // jsdom 等测试环境未实现 Pointer Capture，不影响桌面端行为。
    }
    setDragging(true);
    onInteraction(true);
    updateProgress(clientX);
  };

  /** 只响应当前已捕获指针的移动，防止多指针互相干扰。 */
  const moveDrag = (clientX: number, nextPointerId: number) => {
    if (pointerId.current !== nextPointerId) return;
    updateProgress(clientX);
  };

  return (
    <div
      ref={trackRef}
      className={`slide-complete ${dragging ? "is-dragging" : ""} ${reducedMotion ? "reduce-motion" : ""}`}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onInteraction(true);
          void commit().then(() => {
            onInteraction(false);
          });
        }
      }}
      onPointerDown={(event) => {
        const nextPointerId = event.pointerId ?? 0;
        beginDrag(event.clientX, nextPointerId, () =>
          event.currentTarget.setPointerCapture?.(nextPointerId),
        );
      }}
      onPointerMove={(event) => {
        moveDrag(event.clientX, event.pointerId ?? 0);
      }}
      onPointerUp={(event) => {
        if (pointerId.current !== (event.pointerId ?? 0)) return;
        void release();
      }}
      onPointerCancel={() => void release()}
      onMouseDown={(event) => beginDrag(event.clientX, -1)}
      onMouseMove={(event) => moveDrag(event.clientX, -1)}
      onMouseUp={() => {
        if (pointerId.current === -1) void release();
      }}
    >
      <span className="slide-complete-fill" style={{ transform: `scaleX(${progress})` }} />
      <span className="slide-complete-label">
        <span>{label}</span>
        <ChevronRight size={15} />
      </span>
      <span
        className="slide-complete-thumb"
        style={{ transform: `translateX(${progress * available}px)` }}
      >
        <Check size={18} />
      </span>
    </div>
  );
}
