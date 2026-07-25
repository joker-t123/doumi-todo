import { CalendarDays } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { WheelColumn, WheelPopover } from "./WheelPickerBase";

interface DateWheelPickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  allowEmpty?: boolean;
  disabled?: boolean;
}

interface DateParts {
  year: number;
  month: number;
  day: number;
}

const YEAR_MIN = 1900;
const YEAR_MAX = 2199;
const POPOVER_WIDTH = 300;
const POPOVER_HEIGHT = 232;

function range(start: number, end: number) {
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => start + index);
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function parseDate(value?: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const date = new Date(parts.year, parts.month - 1, parts.day);
  return date.getFullYear() === parts.year &&
    date.getMonth() + 1 === parts.month &&
    date.getDate() === parts.day
    ? parts
    : null;
}

function formatDate(parts: DateParts) {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function compareDate(left: DateParts, right: DateParts) {
  return formatDate(left).localeCompare(formatDate(right));
}

function clampParts(parts: DateParts, min: DateParts | null): DateParts {
  const yearFloor = Math.max(YEAR_MIN, min?.year ?? YEAR_MIN);
  const year = Math.min(YEAR_MAX, Math.max(yearFloor, parts.year));
  const monthFloor = min && year === min.year ? min.month : 1;
  const month = Math.min(12, Math.max(monthFloor, parts.month));
  const dayFloor = min && year === min.year && month === min.month ? min.day : 1;
  const day = Math.min(daysInMonth(year, month), Math.max(dayFloor, parts.day));
  const next = { year, month, day };
  return min && compareDate(next, min) < 0 ? { ...min } : next;
}

function todayParts(): DateParts {
  const today = new Date();
  return { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() };
}

export function DateWheelPicker({
  label,
  value,
  onChange,
  min,
  allowEmpty = false,
  disabled = false,
}: DateWheelPickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const yearRef = useRef<HTMLDivElement>(null);
  const minParts = parseDate(min);
  const selected = clampParts(parseDate(value) ?? minParts ?? todayParts(), minParts);
  const yearOptions = useMemo(
    () => range(Math.max(YEAR_MIN, minParts?.year ?? YEAR_MIN), YEAR_MAX),
    [minParts?.year],
  );
  const monthOptions = range(minParts && selected.year === minParts.year ? minParts.month : 1, 12);
  const dayOptions = range(
    minParts && selected.year === minParts.year && selected.month === minParts.month
      ? minParts.day
      : 1,
    daysInMonth(selected.year, selected.month),
  );

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const update = (next: DateParts) => onChange(formatDate(clampParts(next, minParts)));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="wheel-picker-trigger date-wheel-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{value ? value.replaceAll("-", "/") : "不设置"}</span>
        <CalendarDays size={14} aria-hidden="true" />
      </button>
      <WheelPopover
        open={open}
        label={label}
        width={POPOVER_WIDTH}
        height={POPOVER_HEIGHT}
        anchorRef={triggerRef}
        initialFocusRef={yearRef}
        className="date-wheel-popover"
        onClose={close}
      >
        <div className="date-wheel-columns">
          <WheelColumn
            label="年份"
            value={selected.year}
            options={yearOptions}
            suffix="年"
            cyclic={false}
            format={String}
            onChange={(year) => update({ ...selected, year })}
            onConfirm={() => close(true)}
            focusRef={yearRef}
          />
          <WheelColumn
            label="月份"
            value={selected.month}
            options={monthOptions}
            suffix="月"
            onChange={(month) => update({ ...selected, month })}
            onConfirm={() => close(true)}
          />
          <WheelColumn
            label="日期"
            value={selected.day}
            options={dayOptions}
            suffix="日"
            onChange={(day) => update({ ...selected, day })}
            onConfirm={() => close(true)}
          />
        </div>
        {allowEmpty ? (
          <button
            type="button"
            className="date-wheel-clear text-action"
            disabled={!value}
            onClick={() => {
              onChange("");
              close(true);
            }}
          >
            不设置结束日期
          </button>
        ) : null}
      </WheelPopover>
    </>
  );
}
