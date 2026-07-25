import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AllSchedulePanel } from "./AllSchedulePanel";
import type { CalendarEntry, PointReminderOccurrence } from "../types";

const date = new Date(2026, 6, 25, 12, 0);
const reminder: PointReminderOccurrence = {
  id: "reminder-occurrence",
  reminderId: "reminder",
  title: "喝水",
  notes: "",
  color: "#208bee",
  dueAt: new Date(2026, 6, 25, 9, 0).getTime(),
  deliverAt: new Date(2026, 6, 25, 9, 0).getTime(),
  status: "pending",
};
const entry: CalendarEntry = {
  id: "entry",
  itemId: "item",
  title: "整理文档",
  startAt: new Date(2026, 6, 25, 10, 0).getTime(),
  endAt: new Date(2026, 6, 25, 11, 0).getTime(),
  notes: "",
  color: "#34b27b",
  status: "scheduled",
  source: "one_off",
  isPreview: false,
};

function props() {
  return {
    date,
    reminders: [reminder],
    entries: [entry],
    onPreviousDay: vi.fn(),
    onToday: vi.fn(),
    onNextDay: vi.fn(),
    onEditReminder: vi.fn(),
    onEditEntry: vi.fn(),
    onCompleteEntry: vi.fn(),
    onSkipReminder: vi.fn(),
    onSkipEntry: vi.fn(),
  };
}

describe("全部日程", () => {
  it("renders reminder and todo columns without a create button", () => {
    render(<AllSchedulePanel {...props()} />);

    expect(screen.getByRole("heading", { name: "全部日程" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "全部提醒" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "全部待办" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /新建/ })).not.toBeInTheDocument();
  });

  it("navigates dates and dispatches skip actions once", () => {
    const handlers = props();
    render(<AllSchedulePanel {...handlers} />);

    fireEvent.click(screen.getByRole("button", { name: "前一天" }));
    fireEvent.click(screen.getByRole("button", { name: "后一天" }));
    const skipButtons = screen.getAllByRole("button", { name: /^跳过/ });
    fireEvent.click(skipButtons[0]);
    fireEvent.click(skipButtons[1]);

    expect(handlers.onPreviousDay).toHaveBeenCalledTimes(1);
    expect(handlers.onNextDay).toHaveBeenCalledTimes(1);
    expect(handlers.onSkipReminder).toHaveBeenCalledWith(reminder);
    expect(handlers.onSkipEntry).toHaveBeenCalledWith(entry);
  });

  it("keeps terminal rows visible without action buttons", () => {
    render(
      <AllSchedulePanel
        {...props()}
        reminders={[{ ...reminder, status: "skipped" }]}
        entries={[{ ...entry, status: "completed" }]}
      />,
    );

    expect(screen.getByRole("button", { name: "喝水 时间点提醒 · 已跳过" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "整理文档 单次待办 · 已完成" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^跳过/ })).not.toBeInTheDocument();
  });
});
