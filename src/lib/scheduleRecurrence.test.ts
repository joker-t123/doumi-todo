import { describe, expect, it } from "vitest";
import { fromDateAndTime } from "./date";
import {
  previewScheduleOccurrences,
  repeatPresetToRule,
  ruleToRepeatPreset,
  scheduleOccurrencesForRange,
  validateScheduleSeries,
} from "./scheduleRecurrence";

describe("schedule recurrence", () => {
  it("每天规则跨月投影且保留本地时间", () => {
    const source = {
      startAt: fromDateAndTime("2026-07-30", "09:00"),
      endAt: fromDateAndTime("2026-07-30", "10:00"),
      repeat: { kind: "daily" as const },
      endDate: "2026-08-02",
    };
    const result = scheduleOccurrencesForRange(
      source,
      fromDateAndTime("2026-07-01", "00:00"),
      fromDateAndTime("2026-08-05", "00:00"),
    );
    expect(result.map((value) => new Date(value).getHours())).toEqual([9, 9, 9, 9]);
  });

  it("区分工作日、周末和任意星期组合", () => {
    const common = {
      startAt: fromDateAndTime("2026-07-20", "09:00"),
      endAt: fromDateAndTime("2026-07-20", "10:00"),
    };
    const after = fromDateAndTime("2026-07-20", "00:00");
    expect(
      previewScheduleOccurrences({ ...common, repeat: { kind: "weekdays" } }, after),
    ).toHaveLength(3);
    expect(
      previewScheduleOccurrences(
        { ...common, repeat: { kind: "weekdays", weekdays: [2, 4] } },
        after,
      ).map((value) => new Date(value).getDay()),
    ).toEqual([2, 4, 2]);
    expect(
      previewScheduleOccurrences({ ...common, repeat: { kind: "weekends" } }, after).map((value) =>
        new Date(value).getDay(),
      ),
    ).toEqual([6, 0, 6]);
    expect(
      previewScheduleOccurrences(
        { ...common, repeat: { kind: "custom", weekdays: [2, 4] } },
        after,
      ).map((value) => new Date(value).getDay()),
    ).toEqual([2, 4, 2]);
  });

  it("自定义工作日保存后可恢复，旧工作日规则回退到周一至周五", () => {
    expect(repeatPresetToRule("weekdays", [6, 2, 6])).toEqual({
      kind: "weekdays",
      weekdays: [2, 6],
    });
    expect(ruleToRepeatPreset({ kind: "weekdays", weekdays: [2, 6] })).toEqual({
      preset: "weekdays",
      weekdays: [2, 6],
    });
    expect(ruleToRepeatPreset({ kind: "weekdays" }).weekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it("拒绝空自定义星期、反向结束日期和超过一天的时段", () => {
    const startAt = fromDateAndTime("2026-07-30", "09:00");
    expect(
      validateScheduleSeries({
        startAt,
        endAt: startAt + 60_000,
        repeat: { kind: "custom", weekdays: [] },
      }),
    ).toBe("请至少选择一个适用星期");
    expect(
      validateScheduleSeries({
        startAt,
        endAt: startAt + 60_000,
        repeat: { kind: "daily" },
        endDate: "2026-07-29",
      }),
    ).toBe("结束日期不能早于开始日期");
    expect(
      validateScheduleSeries({
        startAt,
        endAt: startAt + 25 * 60 * 60_000,
        repeat: { kind: "daily" },
      }),
    ).toBe("重复日程最长不能超过 24 小时");
  });
});
