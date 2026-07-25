import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { DateWheelPicker } from "./DateWheelPicker";

function TestPicker({
  initial = "2028-01-31",
  min,
  allowEmpty = false,
}: {
  initial?: string;
  min?: string;
  allowEmpty?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DateWheelPicker
      label="日期"
      value={value}
      min={min}
      allowEmpty={allowEmpty}
      onChange={setValue}
    />
  );
}

describe("日期滚轮", () => {
  it("切换年月时按闰年和大小月收敛日期", async () => {
    render(<TestPicker />);
    const trigger = screen.getByRole("button", { name: "日期" });
    fireEvent.click(trigger);

    fireEvent.click(await screen.findByRole("button", { name: "月份 02" }));
    expect(trigger).toHaveTextContent("2028/02/29");

    fireEvent.click(screen.getByRole("button", { name: "年份 2027" }));
    expect(trigger).toHaveTextContent("2027/02/28");
  });

  it("年份在 1900 至 2199 边界停止而不循环", async () => {
    render(<TestPicker initial="2199-12-31" />);
    fireEvent.click(screen.getByRole("button", { name: "日期" }));
    const years = await screen.findByRole("spinbutton", { name: "年份" });

    fireEvent.keyDown(years, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "日期" })).toHaveTextContent("2199/12/31");
    expect(years).toHaveAttribute("aria-valuemin", "1900");
    expect(years).toHaveAttribute("aria-valuemax", "2199");
  });

  it("空结束日期以最小日期初始化并可以清除", async () => {
    render(<TestPicker initial="" min="2026-07-24" allowEmpty />);
    const trigger = screen.getByRole("button", { name: "日期" });
    expect(trigger).toHaveTextContent("不设置");
    fireEvent.click(trigger);

    expect(await screen.findByRole("spinbutton", { name: "年份" })).toHaveAttribute(
      "aria-valuenow",
      "2026",
    );
    expect(screen.getByRole("spinbutton", { name: "月份" })).toHaveAttribute("aria-valuenow", "7");
    fireEvent.click(screen.getByRole("button", { name: "日期 25" }));
    expect(trigger).toHaveTextContent("2026/07/25");

    fireEvent.click(screen.getByRole("button", { name: "不设置结束日期" }));
    expect(trigger).toHaveTextContent("不设置");
    expect(screen.queryByRole("dialog", { name: "日期选择器" })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
