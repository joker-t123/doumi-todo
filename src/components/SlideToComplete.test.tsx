import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SlideToComplete } from "./SlideToComplete";

describe("时间点提醒滑块", () => {
  it("支持键盘完成", async () => {
    const onComplete = vi.fn().mockResolvedValue(undefined);
    render(<SlideToComplete onComplete={onComplete} onInteraction={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "Enter" });
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it("拖动达到 80% 才提交", async () => {
    const onComplete = vi.fn().mockResolvedValue(undefined);
    const onInteraction = vi.fn();
    render(<SlideToComplete onComplete={onComplete} onInteraction={onInteraction} />);
    const slider = screen.getByRole("slider");
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 300, top: 0, height: 49 }),
    });
    fireEvent.mouseDown(slider, { clientX: 10 });
    fireEvent.mouseMove(slider, { clientX: 260 });
    fireEvent.mouseUp(slider, { clientX: 260 });
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(onInteraction).toHaveBeenNthCalledWith(1, true);
    expect(onInteraction).toHaveBeenLastCalledWith(false);
  });
});
