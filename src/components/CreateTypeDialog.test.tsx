import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CreateTypeDialog } from "./CreateTypeDialog";

function props() {
  return {
    open: true,
    onClose: vi.fn(),
    onChooseReminder: vi.fn(),
    onChooseRoutine: vi.fn(),
  };
}

describe("统一新建入口", () => {
  it("只显示新建提醒和新建计划", () => {
    render(<CreateTypeDialog {...props()} />);

    expect(screen.getByRole("dialog", { name: "新建" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建提醒" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建计划" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建日程" })).not.toBeInTheDocument();
  });

  it("分别触发提醒和计划创建", () => {
    const reminderHandlers = props();
    const reminderView = render(<CreateTypeDialog {...reminderHandlers} />);
    fireEvent.click(screen.getByRole("button", { name: "新建提醒" }));
    expect(reminderHandlers.onChooseReminder).toHaveBeenCalledTimes(1);
    expect(reminderHandlers.onChooseRoutine).not.toHaveBeenCalled();

    reminderView.unmount();
    const routineHandlers = props();
    render(<CreateTypeDialog {...routineHandlers} />);
    fireEvent.click(screen.getByRole("button", { name: "新建计划" }));
    expect(routineHandlers.onChooseRoutine).toHaveBeenCalledTimes(1);
    expect(routineHandlers.onChooseReminder).not.toHaveBeenCalled();
  });
});
