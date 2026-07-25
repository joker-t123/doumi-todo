import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import type { AppSettings, ReminderPayload } from "../types";
import { ScheduledReminderWindow } from "./ScheduledReminderWindow";

const settings: AppSettings = {
  theme: "light",
  reduceTransparency: false,
  reduceMotion: false,
  soundEnabled: true,
  pointReminderTimeoutSeconds: 60,
  autostartEnabled: false,
  remindersPaused: false,
};

const payload: ReminderPayload = {
  eventId: "event-1",
  phase: "acknowledge",
  dueAt: Date.now(),
  queueRemaining: 0,
  item: {
    id: "item-1",
    title: "专注工作",
    startAt: Date.now(),
    endAt: Date.now() + 60 * 60_000,
    notes: "",
    color: "#208bee",
    status: "scheduled",
    source: "one_off",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("时间段日程开始提醒", () => {
  it("通过滑块提交已了解，而不是普通按钮", async () => {
    const respond = vi.spyOn(api, "respondReminder").mockResolvedValue(undefined);
    vi.spyOn(window, "close").mockImplementation(() => undefined);
    render(
      <ScheduledReminderWindow payload={payload} settings={settings} error="" onError={vi.fn()} />,
    );

    const slider = screen.getByRole("slider", { name: "向右滑动了解日程提醒" });
    fireEvent.keyDown(slider, { key: "Enter" });

    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith({
        eventId: "event-1",
        action: "understood",
        deferMinutes: undefined,
      }),
    );
  });
});
