import type { PointReminderSchedule, SavePointReminderInput } from "../types";
import { addDays, dateKey, fromDateAndTime, startOfDay, timeKey } from "./date";

/** 在本地系统时区中计算规则在指定时刻之后的下一次触发点。 */
export function nextPointOccurrence(schedule: PointReminderSchedule, after: number): number | null {
  if (schedule.kind === "once") return schedule.at > after ? schedule.at : null;

  const startDate = parseDate(schedule.startDate);
  const endDate = schedule.endDate ? parseDate(schedule.endDate) : null;
  if (!startDate || (schedule.endDate && !endDate)) return null;
  const localAfter = startOfDay(new Date(after));
  let day = startDate > localAfter ? startDate : localAfter;

  for (let offset = 0; offset <= 370; offset += 1) {
    if (endDate && day > endDate) return null;
    const weekdayMatches =
      schedule.kind === "daily" ||
      ("weekdays" in schedule && schedule.weekdays.includes(day.getDay()));
    if (weekdayMatches) {
      if (schedule.kind === "interval") {
        const first = fromDateAndTime(dateKey(day), schedule.windowStart);
        const end = fromDateAndTime(dateKey(day), schedule.windowEnd);
        for (
          let candidate = first;
          candidate <= end;
          candidate += Math.max(1, schedule.intervalMinutes) * 60_000
        ) {
          if (candidate > after) return candidate;
        }
      } else {
        const candidate = fromDateAndTime(dateKey(day), schedule.time);
        if (candidate > after) return candidate;
      }
    }
    day = addDays(day, 1);
  }
  return null;
}

/** 生成保存前预览使用的未来若干个触发点。 */
export function previewPointOccurrences(
  schedule: PointReminderSchedule,
  after = Date.now(),
  count = 3,
): number[] {
  const result: number[] = [];
  let cursor = after;
  while (result.length < count) {
    const next = nextPointOccurrence(schedule, cursor);
    if (next === null) break;
    result.push(next);
    cursor = next;
  }
  return result;
}

/** 生成月历标记使用的时间点触发集合，限制数量避免大量重复规则阻塞渲染。 */
export function pointOccurrencesForRange(
  schedule: PointReminderSchedule,
  rangeStart: number,
  rangeEnd: number,
  limit = 64,
): number[] {
  const result: number[] = [];
  let cursor = rangeStart - 1;
  while (result.length < limit) {
    const next = nextPointOccurrence(schedule, cursor);
    if (next === null || next >= rangeEnd) break;
    result.push(next);
    cursor = next;
  }
  return result;
}

/** 校验提醒编辑器输入，返回首条可以直接展示给用户的错误。 */
export function validatePointReminder(input: SavePointReminderInput): string {
  if (!input.title.trim()) return "请输入提醒标题";
  if (input.title.trim().length > 80) return "提醒标题不能超过 80 个字符";
  const schedule = input.schedule;
  if (schedule.kind === "once") {
    return schedule.at <= Date.now() ? "首次提醒时间需要晚于现在" : "";
  }
  if (!parseDate(schedule.startDate)) return "请选择有效的开始日期";
  if (schedule.endDate) {
    const endDate = parseDate(schedule.endDate);
    const startDate = parseDate(schedule.startDate);
    if (!endDate || (startDate && endDate < startDate)) return "结束日期不能早于开始日期";
  }
  if (schedule.kind === "interval") {
    if (!isTime(schedule.windowStart) || !isTime(schedule.windowEnd)) {
      return "请选择有效的提醒时间段";
    }
    if (schedule.windowEnd <= schedule.windowStart) return "结束时间需要晚于开始时间";
    if (schedule.intervalMinutes < 5 || schedule.intervalMinutes > 720) {
      return "提醒间隔需要在 5 到 720 分钟之间";
    }
    if (!schedule.weekdays.length) return "请至少选择一个适用星期";
  } else {
    if (!isTime(schedule.time)) return "请选择有效的提醒时间";
    if ((schedule.kind === "weekdays" || schedule.kind === "weekly") && !schedule.weekdays.length) {
      return "请至少选择一个适用星期";
    }
  }
  return previewPointOccurrences(schedule, Date.now(), 1).length
    ? ""
    : "当前规则没有可触发的未来时间";
}

/** 为编辑器提供贴近当前时刻的默认首次提醒时间。 */
export function defaultPointReminderMoment(date: Date): { date: string; time: string } {
  const now = new Date();
  const candidate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    dateKey(date) === dateKey(now) ? now.getHours() + 1 : 9,
    0,
    0,
    0,
  );
  return { date: dateKey(candidate), time: timeKey(candidate) };
}

/** 解析 YYYY-MM-DD 为无时区漂移的本地日期。 */
function parseDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dateKey(date) === value ? date : null;
}

/** 判断时间字符串是否为 24 小时制 HH:MM。 */
function isTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
