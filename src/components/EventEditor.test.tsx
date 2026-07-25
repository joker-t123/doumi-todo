import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EventEditor } from "./EventEditor";

const baseProps = {
  open: true,
  date: new Date(2026, 6, 30),
  onClose: vi.fn(),
  onSaveItem: vi.fn().mockResolvedValue(undefined),
  onSaveSeries: vi.fn().mockResolvedValue(undefined),
  onSaveSeriesOccurrence: vi.fn().mockResolvedValue(undefined),
  onDeleteItem: vi.fn().mockResolvedValue(undefined),
  onDeleteSeriesOccurrence: vi.fn().mockResolvedValue(undefined),
};

describe("日程重复编辑器", () => {
  it("每天规则保存为系列并展示未来三次", async () => {
    const onSaveSeries = vi.fn().mockResolvedValue(undefined);
    render(<EventEditor {...baseProps} onSaveSeries={onSaveSeries} />);
    fireEvent.change(screen.getByLabelText("标题"), { target: { value: "每日复盘" } });
    fireEvent.click(screen.getByRole("button", { name: "每天" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSaveSeries).toHaveBeenCalledTimes(1));
    expect(onSaveSeries.mock.calls[0][0]).toMatchObject({
      title: "每日复盘",
      repeat: { kind: "daily" },
      enabled: true,
    });
  });

  it("直接关闭全部星期时内联阻止保存", async () => {
    const onSaveSeries = vi.fn().mockResolvedValue(undefined);
    render(<EventEditor {...baseProps} onSaveSeries={onSaveSeries} />);
    fireEvent.change(screen.getByLabelText("标题"), { target: { value: "自定义安排" } });
    fireEvent.click(screen.getByRole("button", { name: "周四" }));
    fireEvent.click(screen.getByRole("button", { name: "周四" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请至少选择一个适用星期");
    expect(onSaveSeries).not.toHaveBeenCalled();
  });

  it("单周末可在周六与周日之间选择", async () => {
    const onSaveSeries = vi.fn().mockResolvedValue(undefined);
    render(<EventEditor {...baseProps} onSaveSeries={onSaveSeries} />);
    fireEvent.change(screen.getByLabelText("标题"), { target: { value: "单周末整理" } });
    fireEvent.click(screen.getByRole("button", { name: "单周末" }));
    fireEvent.click(screen.getByRole("radio", { name: "单周末选择周日" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSaveSeries).toHaveBeenCalledTimes(1));
    expect(onSaveSeries.mock.calls[0][0]).toMatchObject({
      repeat: { kind: "custom", weekdays: [0] },
    });
  });
});
