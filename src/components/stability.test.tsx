import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EventEditor } from "./EventEditor";
import { RoutinePanel } from "./RoutinePanel";
import { SettingsPanel } from "./SettingsPanel";
import type { AppSettings, RoutineCycle, RoutineTemplate, ScheduledItem } from "../types";

const template: RoutineTemplate = {
  id: "template-1",
  name: "专注工作日",
  weekdays: [1, 2, 3, 4, 5],
  anchorMode: "manual",
  fixedStart: null,
  enabled: true,
  blocks: [
    {
      id: "block-1",
      title: "深度工作",
      durationMinutes: 60,
      position: 0,
      color: "#208bee",
      notes: "",
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

function cycle(status: RoutineCycle["status"]): RoutineCycle {
  const now = Date.now();
  return {
    id: `cycle-${status}`,
    templateId: template.id,
    serviceDate: new Date(now).toLocaleDateString("en-CA"),
    anchorAt: now,
    endAt: now + 60 * 60_000,
    status,
    itemCount: 1,
    startReason: "manual",
  };
}

const noopDelete = vi.fn().mockResolvedValue(undefined);

describe("routine stability interactions", () => {
  it("opens an active cycle without creating duplicate items", () => {
    const onOpenCycle = vi.fn();
    const activeCycle = cycle("active");
    const onStart = vi.fn();
    render(
      <RoutinePanel
        templates={[template]}
        cycles={[activeCycle]}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onStart={onStart}
        onOpenCycle={onOpenCycle}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /查看今日计划/ }));
    expect(onOpenCycle).toHaveBeenCalledWith(activeCycle);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("shows a visible error when starting a routine fails", async () => {
    const onStart = vi.fn().mockRejectedValue(new Error("数据库正忙"));
    render(
      <RoutinePanel
        templates={[template]}
        cycles={[]}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onStart={onStart}
        onOpenCycle={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /立即开始/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("启动失败：数据库正忙");
  });

  it("does not show start actions for automatic templates before a cycle exists", () => {
    render(
      <RoutinePanel
        templates={[{ ...template, anchorMode: "fixed", fixedStart: "09:00" }]}
        cycles={[]}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onStart={vi.fn()}
        onOpenCycle={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /立即开始|再次开始/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "编辑" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /新建计划/ })).toBeInTheDocument();
  });

  it("keeps view action for an automatic template with a live cycle", () => {
    render(
      <RoutinePanel
        templates={[{ ...template, anchorMode: "first_available" }]}
        cycles={[cycle("active")]}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onStart={vi.fn()}
        onOpenCycle={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /查看今日计划/ })).toBeInTheDocument();
  });

  it("asks for scope before saving a generated routine item", async () => {
    const startAt = new Date(2026, 6, 23, 23, 30).getTime();
    const item: ScheduledItem = {
      id: "routine-item",
      title: "跨午夜工作",
      startAt,
      endAt: startAt + 90 * 60_000,
      notes: "",
      color: "#208bee",
      status: "scheduled",
      source: "routine",
      cycleId: "cycle-1",
      blockId: "block-1",
      createdAt: 1,
      updatedAt: 1,
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EventEditor
        open
        date={new Date(startAt)}
        item={item}
        onClose={vi.fn()}
        onSaveItem={onSave}
        onSaveSeries={vi.fn().mockResolvedValue(undefined)}
        onSaveSeriesOccurrence={vi.fn().mockResolvedValue(undefined)}
        onDeleteItem={noopDelete}
        onDeleteSeriesOccurrence={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByLabelText("结束日期")).toHaveValue("2026-07-24");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("修改应用到哪里");
    fireEvent.click(screen.getByRole("button", { name: /仅本次/ }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ routineUpdateScope: "cycleOnly" }),
      ),
    );
  });

  it("surfaces a settings persistence failure", async () => {
    const settings: AppSettings = {
      theme: "system",
      reduceTransparency: false,
      reduceMotion: false,
      soundEnabled: true,
      pointReminderTimeoutSeconds: 60,
      autostartEnabled: true,
      remindersPaused: false,
    };
    render(
      <SettingsPanel
        settings={settings}
        onChange={vi.fn().mockRejectedValue(new Error("无法写入设置"))}
      />,
    );

    fireEvent.click(screen.getByRole("switch", { name: "提醒声音" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法写入设置");
  });
});
