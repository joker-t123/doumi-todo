import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScheduleSeriesScopeDialog } from "./ScheduleSeriesScopeDialog";

describe("重复日程范围弹窗", () => {
  it("选择范围前不执行且确认按钮禁用", () => {
    const onChoose = vi.fn();
    render(
      <ScheduleSeriesScopeDialog
        action="修改"
        working={false}
        onChoose={onChoose}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "确认修改" })).toBeDisabled();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("选中后需点击确认才执行", () => {
    const onChoose = vi.fn();
    render(
      <ScheduleSeriesScopeDialog
        action="修改"
        working={false}
        onChoose={onChoose}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: /本次及以后/ }));
    expect(screen.getByRole("radio", { name: /本次及以后/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认修改" }));
    expect(onChoose).toHaveBeenCalledWith("thisAndFuture");
  });

  it("取消不会执行范围操作", () => {
    const onChoose = vi.fn();
    const onCancel = vi.fn();
    render(
      <ScheduleSeriesScopeDialog
        action="修改"
        working={false}
        onChoose={onChoose}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("处理中禁用范围、取消和确认", () => {
    render(
      <ScheduleSeriesScopeDialog action="修改" working onChoose={vi.fn()} onCancel={vi.fn()} />,
    );

    screen.getAllByRole("radio").forEach((option) => expect(option).toBeDisabled());
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "处理中…" })).toBeDisabled();
  });

  it("修改和删除使用对应按钮样式", () => {
    const { rerender } = render(
      <ScheduleSeriesScopeDialog
        action="修改"
        working={false}
        onChoose={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "确认修改" })).toHaveClass("primary-button");

    rerender(
      <ScheduleSeriesScopeDialog
        action="删除"
        working={false}
        onChoose={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "确认删除" })).toHaveClass("danger-button");
  });
});
