import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CalendarEntry } from "../types";
import { fromDateAndTime } from "../lib/date";
import { MonthCalendar } from "./MonthCalendar";

function entry(overrides: Partial<CalendarEntry>): CalendarEntry {
  return {
    id: "entry-1",
    title: "每日复盘",
    startAt: fromDateAndTime("2026-07-30", "09:00"),
    endAt: fromDateAndTime("2026-07-30", "10:00"),
    notes: "",
    color: "#208bee",
    status: "scheduled",
    source: "schedule_series",
    isPreview: true,
    previewKind: "scheduleSeries",
    seriesId: "series-1",
    originalStartAt: fromDateAndTime("2026-07-30", "09:00"),
    ...overrides,
  };
}

describe("月历未来投影", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("显示重复日程与无固定时间日常计划，并保持条目可点击", () => {
    const onEntrySelect = vi.fn();
    render(
      <MonthCalendar
        viewDate={new Date(2026, 6, 1)}
        selectedDate={new Date(2026, 6, 30)}
        entries={[
          entry({}),
          entry({
            id: "routine-1",
            title: "工作日计划",
            startAt: fromDateAndTime("2026-07-31", "00:00"),
            endAt: fromDateAndTime("2026-07-31", "00:01"),
            source: "routine",
            previewKind: "routineFloating",
            seriesId: null,
            originalStartAt: null,
            templateId: "template-1",
          }),
        ]}
        pointReminders={[]}
        pointOccurrences={[]}
        onViewDateChange={vi.fn()}
        onDateSelect={vi.fn()}
        onCreate={vi.fn()}
        onEntrySelect={onEntrySelect}
        onReminderSelect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTitle("09:00 每日复盘"));
    expect(onEntrySelect).toHaveBeenCalledWith(expect.objectContaining({ seriesId: "series-1" }));
    expect(screen.getByTitle("工作日计划 · 待当天安排")).toHaveTextContent("待当天安排");
  });

  it("按本地自然日隐藏昨天内容，并保留今天已经结束的内容", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 23, 18, 0));

    render(
      <MonthCalendar
        viewDate={new Date(2026, 6, 1)}
        selectedDate={new Date(2026, 6, 23)}
        entries={[
          entry({
            id: "past-entry",
            title: "昨天的待办",
            startAt: fromDateAndTime("2026-07-22", "09:00"),
            endAt: fromDateAndTime("2026-07-22", "10:00"),
          }),
          entry({
            id: "today-entry",
            title: "今天已结束",
            startAt: fromDateAndTime("2026-07-23", "09:00"),
            endAt: fromDateAndTime("2026-07-23", "10:00"),
          }),
          entry({
            id: "future-entry",
            title: "明天的待办",
            startAt: fromDateAndTime("2026-07-24", "09:00"),
            endAt: fromDateAndTime("2026-07-24", "10:00"),
          }),
        ]}
        pointReminders={[]}
        pointOccurrences={[]}
        onViewDateChange={vi.fn()}
        onDateSelect={vi.fn()}
        onCreate={vi.fn()}
        onEntrySelect={vi.fn()}
        onReminderSelect={vi.fn()}
      />,
    );

    expect(screen.queryByTitle("09:00 昨天的待办")).not.toBeInTheDocument();
    expect(screen.getByTitle("09:00 今天已结束")).toBeInTheDocument();
    expect(screen.getByTitle("09:00 明天的待办")).toBeInTheDocument();
  });
});
