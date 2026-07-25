import { Clock3 } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { WheelColumn, WheelPopover } from "./WheelPickerBase";

interface TimeWheelPickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

const POPOVER_WIDTH = 224;
const POPOVER_HEIGHT = 198;
const HOURS = Array.from({ length: 24 }, (_, index) => index);
const MINUTES = Array.from({ length: 60 }, (_, index) => index);

function padded(value: number) {
  return String(value).padStart(2, "0");
}

function parseTime(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : { hour: 0, minute: 0 };
}

export function TimeWheelPicker({
  label,
  value,
  onChange,
  disabled = false,
}: TimeWheelPickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hourRef = useRef<HTMLDivElement>(null);
  const { hour, minute } = parseTime(value);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const update = (nextHour: number, nextMinute: number) => {
    onChange(`${padded(nextHour)}:${padded(nextMinute)}`);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="wheel-picker-trigger time-wheel-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{value}</span>
        <Clock3 size={14} aria-hidden="true" />
      </button>
      <WheelPopover
        open={open}
        label={label}
        width={POPOVER_WIDTH}
        height={POPOVER_HEIGHT}
        anchorRef={triggerRef}
        initialFocusRef={hourRef}
        className="time-wheel-popover"
        onClose={close}
      >
        <WheelColumn
          label="小时"
          value={hour}
          options={HOURS}
          suffix="时"
          onChange={(nextHour) => update(nextHour, minute)}
          onConfirm={() => close(true)}
          focusRef={hourRef}
        />
        <WheelColumn
          label="分钟"
          value={minute}
          options={MINUTES}
          suffix="分"
          onChange={(nextMinute) => update(hour, nextMinute)}
          onConfirm={() => close(true)}
        />
      </WheelPopover>
    </>
  );
}
