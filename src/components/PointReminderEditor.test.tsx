import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PointReminderEditor } from "./PointReminderEditor";

describe("时间点提醒编辑器", () => {
  it("会内联提示必填错误，不提交空标题", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <PointReminderEditor
        open
        date={new Date(2027, 0, 4)}
        onClose={vi.fn()}
        onSave={onSave}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "保存提醒" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("请输入提醒标题");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("保存每天时间窗口内每两小时的规则，并展示未来三次预览", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <PointReminderEditor
        open
        date={new Date(2027, 0, 4)}
        onClose={vi.fn()}
        onSave={onSave}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("提醒标题"), { target: { value: "喝水" } });
    fireEvent.click(screen.getByRole("radio", { name: "时间段内按间隔" }));

    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "保存提醒" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      title: "喝水",
      schedule: {
        kind: "interval",
        windowStart: "09:00",
        windowEnd: "21:00",
        intervalMinutes: 120,
      },
    });
  });

  it("提醒模式支持方向键切换，备注使用独立的全宽输入区域", () => {
    render(
      <PointReminderEditor
        open
        date={new Date(2027, 0, 4)}
        onClose={vi.fn()}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onDelete={vi.fn()}
      />,
    );

    const fixedMode = screen.getByRole("radio", { name: /固定时刻/ });
    const intervalMode = screen.getByRole("radio", { name: /时间段内按间隔/ });
    const notes = screen.getByRole("textbox", { name: "备注" });

    expect(notes.closest("label")).toHaveClass("point-notes-field");
    fireEvent.keyDown(fixedMode, { key: "ArrowRight" });
    expect(intervalMode).toHaveAttribute("aria-checked", "true");
    expect(intervalMode).toHaveFocus();
  });

  it("周末快捷项会保存为周六和周日", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <PointReminderEditor
        open
        date={new Date(2027, 0, 4)}
        onClose={vi.fn()}
        onSave={onSave}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("提醒标题"), { target: { value: "周末复盘" } });
    fireEvent.click(screen.getByRole("button", { name: "周末" }));
    fireEvent.click(screen.getByRole("button", { name: "保存提醒" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      schedule: { kind: "weekly", weekdays: [0, 6] },
    });
  });

  it("单周末快捷项可明确选择周日", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <PointReminderEditor
        open
        date={new Date(2027, 0, 4)}
        onClose={vi.fn()}
        onSave={onSave}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("提醒标题"), { target: { value: "单周末复盘" } });
    fireEvent.click(screen.getByRole("button", { name: "单周末" }));
    fireEvent.click(screen.getByRole("radio", { name: "单周末选择周日" }));
    fireEvent.click(screen.getByRole("button", { name: "保存提醒" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      schedule: { kind: "weekly", weekdays: [0] },
    });
  });
});
