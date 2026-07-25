import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { IntervalWheelPicker } from "./IntervalWheelPicker";

function TestPicker({ initial = 30 }: { initial?: number }) {
  const [value, setValue] = useState(initial);
  return <IntervalWheelPicker label="提醒间隔" value={value} onChange={setValue} />;
}

describe("提醒间隔滚轮", () => {
  it("支持任意整分钟的小时与分钟组合", async () => {
    render(<TestPicker />);
    const trigger = screen.getByRole("button", { name: "提醒间隔" });
    fireEvent.click(trigger);
    const hours = await screen.findByRole("spinbutton", { name: "间隔小时" });
    const minutes = screen.getByRole("spinbutton", { name: "间隔分钟" });

    fireEvent.keyDown(hours, { key: "ArrowDown" });
    fireEvent.keyDown(minutes, { key: "Home" });
    for (let index = 0; index < 7; index += 1) fireEvent.keyDown(minutes, { key: "PageDown" });
    fireEvent.keyDown(minutes, { key: "ArrowDown" });
    fireEvent.keyDown(minutes, { key: "ArrowDown" });

    expect(trigger).toHaveTextContent("1 小时 37 分钟");
  });

  it("限制在 5 分钟至 12 小时并处理边界组合", async () => {
    render(<TestPicker initial={5} />);
    const trigger = screen.getByRole("button", { name: "提醒间隔" });
    fireEvent.click(trigger);
    const hours = await screen.findByRole("spinbutton", { name: "间隔小时" });
    const minutes = screen.getByRole("spinbutton", { name: "间隔分钟" });

    fireEvent.keyDown(minutes, { key: "Home" });
    expect(trigger).toHaveTextContent("5 分钟");
    fireEvent.keyDown(hours, { key: "End" });
    expect(trigger).toHaveTextContent("12 小时");
    expect(screen.getByRole("spinbutton", { name: "间隔分钟" })).toHaveAttribute(
      "aria-valuemax",
      "0",
    );
  });

  it("Escape 关闭弹层并恢复焦点", async () => {
    render(<TestPicker initial={90} />);
    const trigger = screen.getByRole("button", { name: "提醒间隔" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "提醒间隔选择器" });

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "提醒间隔选择器" })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
