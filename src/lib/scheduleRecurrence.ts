import type { RepeatPreset, ScheduleRepeatRule } from "../types";
import { addDays, dateKey, fromDateAndTime, startOfDay, timeKey } from "./date";

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const WORK_WEEKDAYS = [1, 2, 3, 4, 5] as const;
export const WEEKEND_DAYS = [0, 6] as const;

/** 将界面上的重复快捷选项转换成持久化规则。 */
export function repeatPresetToRule(
  preset: Exclude<RepeatPreset, "once">,
  weekdays: number[],
): ScheduleRepeatRule {
  if (preset === "weekdays") {
    return { kind: "weekdays", weekdays: [...new Set(weekdays)].sort((a, b) => a - b) };
  }
  return preset === "custom" || preset === "single_weekend"
    ? { kind: "custom", weekdays: [...new Set(weekdays)].sort((a, b) => a - b) }
    : { kind: preset };
}

/** 从持久化规则恢复界面快捷选项和自定义星期。 */
export function ruleToRepeatPreset(rule: ScheduleRepeatRule): {
  preset: Exclude<RepeatPreset, "once">;
  weekdays: number[];
} {
  const weekdays =
    rule.kind === "custom" || rule.kind === "weekdays"
      ? [...(rule.weekdays ?? presetWeekdays(rule.kind))]
      : presetWeekdays(rule.kind);
  return {
    preset:
      rule.kind === "custom" && weekdays.length === 1 && (weekdays[0] === 0 || weekdays[0] === 6)
        ? "single_weekend"
        : rule.kind,
    weekdays,
  };
}

/** 返回某个重复快捷选项实际覆盖的星期。 */
export function presetWeekdays(preset: Exclude<RepeatPreset, "once">): number[] {
  if (preset === "weekdays") return [...WORK_WEEKDAYS];
  if (preset === "weekends") return [...WEEKEND_DAYS];
  if (preset === "daily") return [...ALL_WEEKDAYS];
  return [];
}

/** 判断指定日期是否命中重复规则。 */
export function dateMatchesScheduleRule(date: Date, rule: ScheduleRepeatRule): boolean {
  if (rule.kind === "daily") return true;
  if (rule.kind === "weekdays") {
    return (rule.weekdays ?? [...WORK_WEEKDAYS]).includes(date.getDay());
  }
  if (rule.kind === "weekends") return date.getDay() === 0 || date.getDay() === 6;
  return (rule.weekdays ?? []).includes(date.getDay());
}

interface ScheduleOccurrenceSource {
  startAt: number;
  endAt: number;
  repeat: ScheduleRepeatRule;
  endDate?: string | null;
}

/** 在本地时区中投影一个系列在给定区间内的开始时间，不写入数据库。 */
export function scheduleOccurrencesForRange(
  source: ScheduleOccurrenceSource,
  rangeStart: number,
  rangeEnd: number,
): number[] {
  if (rangeEnd <= rangeStart || source.endAt <= source.startAt) return [];
  const sourceDay = startOfDay(new Date(source.startAt));
  const firstDay = startOfDay(new Date(Math.max(rangeStart, sourceDay.getTime())));
  const finalDate = source.endDate || null;
  const occurrences: number[] = [];
  for (let day = firstDay; day.getTime() < rangeEnd; day = addDays(day, 1)) {
    const key = dateKey(day);
    if (finalDate && key > finalDate) break;
    if (!dateMatchesScheduleRule(day, source.repeat)) continue;
    const at = fromDateAndTime(key, timeKey(source.startAt));
    if (at >= source.startAt && at >= rangeStart && at < rangeEnd) occurrences.push(at);
  }
  return occurrences;
}

/** 生成保存前展示的未来发生时间。 */
export function previewScheduleOccurrences(
  source: ScheduleOccurrenceSource,
  after: number,
  count = 3,
): number[] {
  if (count <= 0) return [];
  const horizon = addDays(new Date(after), 370 * 5).getTime();
  return scheduleOccurrencesForRange(source, after, horizon).slice(0, count);
}

/** 校验日程重复规则和时间范围，返回可直接显示的中文错误。 */
export function validateScheduleSeries(source: ScheduleOccurrenceSource): string | null {
  const duration = source.endAt - source.startAt;
  if (duration <= 0) return "结束时间需要晚于开始时间";
  if (duration > 24 * 60 * 60_000) return "重复日程最长不能超过 24 小时";
  if (
    (source.repeat.kind === "custom" || source.repeat.kind === "weekdays") &&
    !(source.repeat.weekdays?.length ?? 0)
  ) {
    return "请至少选择一个适用星期";
  }
  if (source.endDate && source.endDate < dateKey(source.startAt)) {
    return "结束日期不能早于开始日期";
  }
  return null;
}
