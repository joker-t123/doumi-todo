const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "long",
});

const fullDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  weekday: "long",
});

const shortDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "short",
  day: "numeric",
});

export const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
export const WEEKDAY_LONG_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, -1);
}

export function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

export function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

export function startOfWeekMonday(date: Date): Date {
  const day = date.getDay();
  const distance = day === 0 ? -6 : 1 - day;
  return addDays(startOfDay(date), distance);
}

export function monthGrid(viewDate: Date): Date[] {
  const first = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
  const gridStart = startOfWeekMonday(first);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

export function monthRange(viewDate: Date): { start: number; end: number } {
  const days = monthGrid(viewDate);
  return {
    start: startOfDay(days[0]).getTime(),
    end: addDays(startOfDay(days[days.length - 1]), 1).getTime(),
  };
}

export function dateKey(input: Date | number): string {
  const date = typeof input === "number" ? new Date(input) : input;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function timeKey(input: Date | number): string {
  const date = typeof input === "number" ? new Date(input) : input;
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function fromDateAndTime(date: string, time: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

export function formatMonth(date: Date): string {
  return dateFormatter.format(date);
}

export function formatFullDate(input: Date | number): string {
  const date = typeof input === "number" ? new Date(input) : input;
  return fullDateFormatter.format(date);
}

export function formatShortDate(input: Date | number): string {
  const date = typeof input === "number" ? new Date(input) : input;
  return shortDateFormatter.format(date);
}

export function formatTime(input: Date | number): string {
  return timeKey(input);
}

export function formatTimeRange(startAt: number, endAt: number): string {
  return `${formatTime(startAt)} – ${formatTime(endAt)}`;
}

export interface SystemClockDisplay {
  time: string;
  date: string;
  zone: string;
  timeZone: string;
}

export function getSystemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function formatSystemClock(
  input: Date | number,
  timeZone = getSystemTimeZone(),
): SystemClockDisplay {
  const date = typeof input === "number" ? new Date(input) : input;
  const time = new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
  const localDate = new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
    timeZone,
  }).format(date);
  const zoneParts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    timeZoneName: "short",
  }).formatToParts(date);

  return {
    time,
    date: localDate,
    zone: zoneParts.find((part) => part.type === "timeZoneName")?.value ?? timeZone,
    timeZone,
  };
}

export function isSameDay(a: Date | number, b: Date | number): boolean {
  return dateKey(a) === dateKey(b);
}

export function isToday(date: Date | number): boolean {
  return isSameDay(date, new Date());
}

export function minutesSinceMidnight(timestamp: number): number {
  const date = new Date(timestamp);
  return date.getHours() * 60 + date.getMinutes();
}

export function roundMinutes(timestamp: number, step = 15): number {
  const date = new Date(timestamp);
  date.setMinutes(Math.round(date.getMinutes() / step) * step, 0, 0);
  return date.getTime();
}

export function defaultEventTimes(date: Date): { startAt: number; endAt: number } {
  const now = new Date();
  const selectedIsToday = isSameDay(date, now);
  const base = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    selectedIsToday ? now.getHours() + 1 : 9,
    0,
  );
  const startAt = roundMinutes(base.getTime(), 15);
  return { startAt, endAt: startAt + 60 * 60 * 1000 };
}

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

export function relativeDateLabel(timestamp: number): string {
  if (isToday(timestamp)) return "今天";
  const tomorrow = addDays(new Date(), 1);
  if (isSameDay(timestamp, tomorrow)) return "明天";
  return formatShortDate(timestamp);
}
