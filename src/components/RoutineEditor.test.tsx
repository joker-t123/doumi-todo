import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoutineTemplate } from "../types";
import { RoutineEditor } from "./RoutineEditor";

const template: RoutineTemplate = {
  id: "template-1",
  name: "工作计划",
  weekdays: [1, 2, 3, 4, 5],
  anchorMode: "fixed",
  fixedStart: "09:00",
  endDate: "2026-07-20",
  enabled: true,
  blocks: [
    {
      id: "block-1",
      title: "专注工作",
      durationMinutes: 60,
      position: 0,
      color: "#208bee",
      notes: "",
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

function handlers() {
  return {
    onClose: vi.fn(),
    onSave: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
  };
}

function completeNewTemplate() {
  fireEvent.change(screen.getByPlaceholderText("例如：专注工作日"), {
    target: { value: "晨间计划" },
  });
  for (const [index, input] of screen.getAllByPlaceholderText(/时间块 \d+/).entries()) {
    fireEvent.change(input, { target: { value: `事项 ${index + 1}` } });
  }
}

describe("日常计划编辑器", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 25, 12, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("固定时间使用时间滚轮", () => {
    render(<RoutineEditor template={null} {...handlers()} />);
    fireEvent.click(screen.getByRole("button", { name: /固定时间/ }));

    const trigger = screen.getByRole("button", { name: "固定开始时间" });
    expect(trigger).toHaveTextContent("09:00");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "固定开始时间选择器" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "小时" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "分钟" })).toBeInTheDocument();
  });

  it("开启结束日期时默认选择本地日期三十天后", () => {
    render(<RoutineEditor template={null} {...handlers()} />);
    fireEvent.click(screen.getByRole("switch", { name: "设置结束日期" }));

    expect(screen.getByRole("button", { name: "计划结束日期" })).toHaveTextContent("2026/08/24");
    expect(screen.getByText("结束日期当天仍会执行")).toBeInTheDocument();
  });

  it("关闭结束日期后保存 null", async () => {
    const callbacks = handlers();
    render(<RoutineEditor template={null} {...callbacks} />);
    completeNewTemplate();
    const endDateSwitch = screen.getByRole("switch", { name: "设置结束日期" });
    fireEvent.click(endDateSwitch);
    fireEvent.click(endDateSwitch);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存模板" }));
    });

    expect(callbacks.onSave).toHaveBeenCalledTimes(1);
    expect(callbacks.onSave).toHaveBeenCalledWith(expect.objectContaining({ endDate: null }));
  });

  it("允许保留已过期模板，并可编辑结束日期重新启用", async () => {
    const callbacks = handlers();
    render(<RoutineEditor template={template} {...callbacks} />);

    expect(screen.getByRole("button", { name: "计划结束日期" })).toHaveTextContent("2026/07/20");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存模板" }));
    });

    expect(callbacks.onSave).toHaveBeenCalledTimes(1);
    expect(callbacks.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: template.id, endDate: "2026-07-20" }),
    );
  });
});
