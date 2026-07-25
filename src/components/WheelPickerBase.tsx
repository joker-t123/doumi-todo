import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

const VIEWPORT_GAP = 8;

interface WheelColumnProps {
  label: string;
  value: number;
  options: number[];
  suffix: string;
  onChange: (value: number) => void;
  onConfirm: () => void;
  cyclic?: boolean;
  format?: (value: number) => string;
  focusRef?: RefObject<HTMLDivElement | null>;
}

interface WheelPopoverProps {
  open: boolean;
  label: string;
  width: number;
  height: number;
  anchorRef: RefObject<HTMLButtonElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
  className?: string;
  onClose: (restoreFocus: boolean) => void;
  children: ReactNode;
}

function wrap(value: number, range: number) {
  return ((value % range) + range) % range;
}

function defaultFormat(value: number) {
  return String(value).padStart(2, "0");
}

export function WheelColumn({
  label,
  value,
  options,
  suffix,
  onChange,
  onConfirm,
  cyclic = true,
  format = defaultFormat,
  focusRef,
}: WheelColumnProps) {
  const selectedIndex = Math.max(0, options.indexOf(value));

  const optionAt = (offset: number) => {
    if (options.length === 1) return offset === 0 ? options[0] : null;
    const nextIndex = selectedIndex + offset;
    if (cyclic) return options[wrap(nextIndex, options.length)];
    return options[nextIndex] ?? null;
  };

  const visibleOptions = [-2, -1, 0, 1, 2].map(optionAt);

  const move = (amount: number) => {
    if (options.length <= 1) return;
    const nextIndex = cyclic
      ? wrap(selectedIndex + amount, options.length)
      : Math.min(options.length - 1, Math.max(0, selectedIndex + amount));
    onChange(options[nextIndex]);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const changes: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageUp: -5,
      PageDown: 5,
    };
    if (event.key in changes) {
      event.preventDefault();
      move(changes[event.key]);
    } else if (event.key === "Home") {
      event.preventDefault();
      onChange(options[0]);
    } else if (event.key === "End") {
      event.preventDefault();
      onChange(options[options.length - 1]);
    } else if (event.key === "Enter") {
      event.preventDefault();
      onConfirm();
    }
  };

  return (
    <div
      ref={focusRef}
      className="wheel-picker-column"
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={options[0]}
      aria-valuemax={options[options.length - 1]}
      aria-valuenow={value}
      aria-valuetext={`${format(value)}${suffix}`}
      aria-disabled={options.length <= 1 || undefined}
      onKeyDown={handleKeyDown}
      onWheel={(event) => {
        event.preventDefault();
        if (event.deltaY !== 0) move(event.deltaY > 0 ? 1 : -1);
      }}
    >
      {visibleOptions.map((option, index) => {
        const selected = index === 2;
        if (option === null) {
          return <span key={`empty-${index}`} className="wheel-picker-placeholder" aria-hidden />;
        }
        return (
          <button
            key={`${option}-${index}`}
            type="button"
            className={selected ? "wheel-picker-option selected" : "wheel-picker-option"}
            aria-label={`${label} ${format(option)}`}
            aria-current={selected ? "true" : undefined}
            tabIndex={-1}
            onClick={() => onChange(option)}
          >
            {format(option)}
            {selected ? <small>{suffix}</small> : null}
          </button>
        );
      })}
    </div>
  );
}

export function WheelPopover({
  open,
  label,
  width,
  height,
  anchorRef,
  initialFocusRef,
  className = "",
  onClose,
  children,
}: WheelPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const below = anchor.bottom + 6;
      const top =
        below + height <= window.innerHeight - VIEWPORT_GAP
          ? below
          : Math.max(VIEWPORT_GAP, anchor.top - height - 6);
      const left = Math.min(
        Math.max(VIEWPORT_GAP, anchor.right - width),
        Math.max(VIEWPORT_GAP, window.innerWidth - width - VIEWPORT_GAP),
      );
      setPosition({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchorRef, height, open, width]);

  useEffect(() => {
    if (!open) return;
    const focusFrame = requestAnimationFrame(() => initialFocusRef.current?.focus());
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!anchorRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        onClose(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [anchorRef, initialFocusRef, onClose, open]);

  if (!open) return null;

  return createPortal(
    <div
      ref={popoverRef}
      className={`wheel-picker-popover liquid-glass ${className}`.trim()}
      role="dialog"
      aria-label={`${label}选择器`}
      style={{ top: position.top, left: position.left, width, height }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
