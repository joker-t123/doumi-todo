import { TimerReset } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { durationLabel } from "../lib/date";
import { WheelColumn, WheelPopover } from "./WheelPickerBase";

interface IntervalWheelPickerProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}

const POPOVER_WIDTH = 224;
const POPOVER_HEIGHT = 198;

function range(start: number, end: number) {
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => start + index);
}

export function IntervalWheelPicker({
  label,
  value,
  onChange,
  min = 5,
  max = 720,
  disabled = false,
}: IntervalWheelPickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hourRef = useRef<HTMLDivElement>(null);
  const safeValue = Math.min(max, Math.max(min, Math.trunc(value)));
  const hours = Math.floor(safeValue / 60);
  const minutes = safeValue % 60;
  const hourOptions = range(Math.floor(min / 60), Math.floor(max / 60));
  const minuteFloor = hours === Math.floor(min / 60) ? min % 60 : 0;
  const minuteCeiling = hours === Math.floor(max / 60) ? max % 60 : 59;
  const minuteOptions = range(minuteFloor, minuteCeiling);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const update = (nextHours: number, nextMinutes: number) => {
    onChange(Math.min(max, Math.max(min, nextHours * 60 + nextMinutes)));
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="wheel-picker-trigger interval-wheel-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{durationLabel(safeValue)}</span>
        <TimerReset size={14} aria-hidden="true" />
      </button>
      <WheelPopover
        open={open}
        label={label}
        width={POPOVER_WIDTH}
        height={POPOVER_HEIGHT}
        anchorRef={triggerRef}
        initialFocusRef={hourRef}
        className="interval-wheel-popover"
        onClose={close}
      >
        <WheelColumn
          label="间隔小时"
          value={hours}
          options={hourOptions}
          suffix="时"
          onChange={(nextHours) => {
            const nextMinuteFloor = nextHours === Math.floor(min / 60) ? min % 60 : 0;
            const nextMinuteCeiling = nextHours === Math.floor(max / 60) ? max % 60 : 59;
            update(nextHours, Math.min(nextMinuteCeiling, Math.max(nextMinuteFloor, minutes)));
          }}
          onConfirm={() => close(true)}
          focusRef={hourRef}
        />
        <WheelColumn
          label="间隔分钟"
          value={minutes}
          options={minuteOptions}
          suffix="分"
          onChange={(nextMinutes) => update(hours, nextMinutes)}
          onConfirm={() => close(true)}
        />
      </WheelPopover>
    </>
  );
}
