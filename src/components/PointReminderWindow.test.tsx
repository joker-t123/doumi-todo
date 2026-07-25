import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import type { AppSettings, PointReminderPayload } from "../types";
import { PointReminderWindow } from "./PointReminderWindow";

const settings: AppSettings = {
  theme: "light",
  reduceTransparency: false,
  reduceMotion: false,
  soundEnabled: true,
  pointReminderTimeoutSeconds: 30,
  autostartEnabled: false,
  remindersPaused: false,
};

const payload: PointReminderPayload = {
  occurrence: {
    id: "occurrence-1",
    reminderId: "reminder-1",
    title: "喝水",
    notes: "",
    color: "#208bee",
    dueAt: Date.now(),
    deliverAt: Date.now(),
    status: "showing",
  },
  queueRemaining: 0,
  timeoutSeconds: 30,
  soundEnabled: true,
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("时间点提醒窗口", () => {
  it("稍后提醒只提交当前 occurrence 和选择的分钟数", async () => {
    const respond = vi.spyOn(api, "respondPointReminder").mockResolvedValue(undefined);
    vi.spyOn(window, "close").mockImplementation(() => undefined);
    render(
      <PointReminderWindow payload={payload} settings={settings} error="" onError={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "稍后提醒" }));
    fireEvent.click(screen.getByRole("button", { name: "5 分钟" }));

    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith({
        occurrenceId: "occurrence-1",
        action: "snoozed",
        snoozeMinutes: 5,
      }),
    );
  });

  it("拖动期间暂停前端倒计时，释放后继续", () => {
    vi.useFakeTimers();
    vi.spyOn(api, "setPointReminderInteraction").mockResolvedValue(undefined);
    render(
      <PointReminderWindow payload={payload} settings={settings} error="" onError={vi.fn()} />,
    );
    const slider = screen.getByRole("slider");
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 300, top: 0, height: 49 }),
    });

    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("29s")).toBeInTheDocument();
    fireEvent.mouseDown(slider, { clientX: 10 });
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.getByText("29s")).toBeInTheDocument();
    fireEvent.mouseUp(slider, { clientX: 10 });
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("28s")).toBeInTheDocument();
  });
});
