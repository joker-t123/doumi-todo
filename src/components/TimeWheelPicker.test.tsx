import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { TimeWheelPicker } from "./TimeWheelPicker";

function TestPicker({ initial = "23:59" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <TimeWheelPicker label="提醒时间" value={value} onChange={setValue} />;
}

describe("时间滚轮", () => {
  it("点击相邻值并在小时和分钟边界循环", async () => {
    render(<TestPicker />);
    fireEvent.click(screen.getByRole("button", { name: "提醒时间" }));

    fireEvent.click(await screen.findByRole("button", { name: "小时 00" }));
    expect(screen.getByRole("button", { name: "提醒时间" })).toHaveTextContent("00:59");

    fireEvent.click(screen.getByRole("button", { name: "分钟 00" }));
    expect(screen.getByRole("button", { name: "提醒时间" })).toHaveTextContent("00:00");
  });

  it("支持滚轮和键盘改变当前值", async () => {
    render(<TestPicker initial="10:30" />);
    fireEvent.click(screen.getByRole("button", { name: "提醒时间" }));
    const hours = await screen.findByRole("spinbutton", { name: "小时" });
    const minutes = screen.getByRole("spinbutton", { name: "分钟" });

    fireEvent.wheel(hours, { deltaY: 1 });
    fireEvent.keyDown(minutes, { key: "ArrowUp" });

    expect(screen.getByRole("button", { name: "提醒时间" })).toHaveTextContent("11:29");
  });

  it("Escape 关闭弹层并将焦点还给触发按钮", async () => {
    render(<TestPicker initial="09:00" />);
    const trigger = screen.getByRole("button", { name: "提醒时间" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "提醒时间选择器" });

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "提醒时间选择器" })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("点击外部关闭并将弹层限制在窗口边缘内", async () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      bottom: 596,
      height: 32,
      left: 776,
      right: 888,
      top: 564,
      width: 112,
      x: 776,
      y: 564,
      toJSON: () => ({}),
    });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    render(
      <div>
        <TestPicker initial="09:00" />
        <button type="button">外部</button>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "提醒时间" }));
    const dialog = await screen.findByRole("dialog", { name: "提醒时间选择器" });

    await waitFor(() => {
      expect(dialog).toHaveStyle({ left: "664px", top: "360px" });
    });
    fireEvent.pointerDown(screen.getByRole("button", { name: "外部" }));
    expect(screen.queryByRole("dialog", { name: "提醒时间选择器" })).not.toBeInTheDocument();
    rect.mockRestore();
  });
});
