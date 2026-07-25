import { describe, expect, it } from "vitest";
import type { PointReminderSchedule } from "../types";
import {
  nextPointOccurrence,
  previewPointOccurrences,
  validatePointReminder,
} from "./pointReminderSchedule";

describe("时间点提醒规则", () => {
  it("生成每天 09:00–21:00 每两小时的触发序列", () => {
    const schedule: PointReminderSchedule = {
      kind: "interval",
      startDate: "2026-07-23",
      windowStart: "09:00",
      windowEnd: "21:00",
      intervalMinutes: 120,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      endDate: null,
    };
    const start = new Date(2026, 6, 23, 8, 59).getTime();
    const preview = previewPointOccurrences(schedule, start, 7).map((value) =>
      new Date(value).getHours(),
    );
    expect(preview).toEqual([9, 11, 13, 15, 17, 19, 21]);
  });

  it("工作日规则会跳过周末", () => {
    const schedule: PointReminderSchedule = {
      kind: "weekdays",
      startDate: "2026-07-24",
      time: "09:00",
      weekdays: [1, 2, 3, 4, 5],
      endDate: null,
    };
    const after = new Date(2026, 6, 24, 10).getTime();
    expect(new Date(nextPointOccurrence(schedule, after)!).getDay()).toBe(1);
  });

  it("会阻止过去的一次性时间点提醒", () => {
    const input = {
      title: "喝水",
      notes: "",
      color: "#208bee",
      enabled: true,
      soundMode: "inherit" as const,
      schedule: { kind: "once" as const, at: Date.now() - 1_000 },
    };
    expect(validatePointReminder(input)).toContain("晚于现在");
  });
});
