import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PointReminderOccurrence } from "../types";
import { TodayOverview } from "./TodayOverview";

/** 创建首页测试使用的 occurrence，允许只覆盖关心的字段。 */
function occurrence(
  id: string,
  title: string,
  dueAt: number,
  status: PointReminderOccurrence["status"],
): PointReminderOccurrence {
  return {
    id,
    reminderId: "reminder-1",
    title,
    notes: "",
    color: "#208bee",
    dueAt,
    deliverAt: dueAt,
    status,
  };
}

describe("今日总览", () => {
  it("忽略已过去的 pending occurrence，并只统计待确认提醒", () => {
    const now = Date.now();
    render(
      <TodayOverview
        date={new Date(now)}
        entries={[]}
        occurrences={[
          occurrence("past", "过去提醒", now - 60 * 60_000, "pending"),
          occurrence("future", "未来提醒", now + 60 * 60_000, "pending"),
        ]}
        onEditEntry={vi.fn()}
        onCompleteEntry={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByRole("status", { name: "待确认 0 项" })).toBeInTheDocument();
    const banner = screen.getByText("下一次提醒").closest(".next-reminder-banner");
    expect(banner).not.toBeNull();
    expect(within(banner as HTMLElement).getByText("未来提醒")).toBeInTheDocument();
  });

  it("正在显示的 occurrence 会进入待确认计数", () => {
    const now = Date.now();
    render(
      <TodayOverview
        date={new Date(now)}
        entries={[]}
        occurrences={[occurrence("showing", "正在提醒", now - 5_000, "showing")]}
        onEditEntry={vi.fn()}
        onCompleteEntry={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByRole("status", { name: "待确认 1 项" })).toBeInTheDocument();
  });
});
