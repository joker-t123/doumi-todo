import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ActivityRecord } from "../types";
import { ActivityPanel } from "./ActivityPanel";

const activities: ActivityRecord[] = [
  {
    id: "a-1",
    itemId: null,
    kind: "completed",
    title: "已完成 · 喝水",
    detail: "通过滑块完成",
    occurredAt: new Date(2026, 6, 23, 9).getTime(),
  },
  {
    id: "a-2",
    itemId: null,
    kind: "missed",
    title: "已错过 · 休息",
    detail: "超时未处理",
    occurredAt: new Date(2026, 6, 23, 11).getTime(),
  },
];

describe("提醒记录管理", () => {
  it("管理态使用独立的三列记录布局，并保留普通态结构", () => {
    render(<ActivityPanel activities={activities} onDelete={vi.fn()} onClear={vi.fn()} />);

    const list = screen.getByText("已完成 · 喝水").closest(".activity-list");
    expect(list).not.toHaveClass("is-managing");
    expect(screen.queryByRole("checkbox", { name: "选择 已完成 · 喝水" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "管理" }));

    expect(list).toHaveClass("is-managing");
    expect(screen.getByRole("checkbox", { name: "选择 已完成 · 喝水" })).toBeInTheDocument();
    expect(screen.getByText("已完成 · 喝水").closest(".activity-copy")).toBeInTheDocument();
  });

  it("勾选记录后只清理选中 ID", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<ActivityPanel activities={activities} onDelete={onDelete} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "管理" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "选择 已完成 · 喝水" }));
    fireEvent.click(screen.getByRole("button", { name: /清理选中/ }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(["a-1"]));
  });

  it("全选后清理期间禁用管理操作", async () => {
    let resolveDelete: (() => void) | undefined;
    const onDelete = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    render(<ActivityPanel activities={activities} onDelete={onDelete} onClear={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "管理" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "全选当前结果" }));
    fireEvent.click(screen.getByRole("button", { name: /清理选中/ }));

    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(["a-1", "a-2"]));
    expect(screen.getByRole("button", { name: /清理选中/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "清空全部" })).toBeDisabled();

    resolveDelete?.();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "清空全部" })).not.toBeDisabled(),
    );
  });

  it("清空全部必须二次确认并展示数量", async () => {
    const onClear = vi.fn().mockResolvedValue(undefined);
    render(<ActivityPanel activities={activities} onDelete={vi.fn()} onClear={onClear} />);
    fireEvent.click(screen.getByRole("button", { name: "管理" }));
    fireEvent.click(screen.getByRole("button", { name: "清空全部" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("清空全部 2 条记录");
    expect(onClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认清空" }));
    await waitFor(() => expect(onClear).toHaveBeenCalledTimes(1));
  });
});
