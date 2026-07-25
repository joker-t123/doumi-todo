import { BellRing } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PointReminderWindow } from "./components/PointReminderWindow";
import { ScheduledReminderWindow } from "./components/ScheduledReminderWindow";
import { api, listenForPointReminder, listenForReminder } from "./lib/api";
import type { AppSettings, PointReminderPayload, ReminderPayload } from "./types";

/** 提醒窗口入口，同时承载旧时间段提醒和新的时间点提醒。 */
export function ReminderApp() {
  const [reminder, setReminder] = useState<ReminderPayload | null>(null);
  const [pointReminder, setPointReminder] = useState<PointReminderPayload | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState("");

  const loadReminder = useCallback(async () => {
    setError("");
    try {
      const [current, point, currentSettings] = await Promise.all([
        api.getCurrentReminder(),
        api.getCurrentPointReminder(),
        api.getSettings(),
      ]);
      setReminder(current);
      setPointReminder(point);
      setSettings(currentSettings);
      document.documentElement.dataset.theme = currentSettings.theme;
      document.documentElement.classList.toggle(
        "reduce-transparency",
        currentSettings.reduceTransparency,
      );
      document.documentElement.classList.toggle("reduce-motion", currentSettings.reduceMotion);
    } catch (reason) {
      setError(`提醒加载失败：${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }, []);

  useEffect(() => {
    void loadReminder();
    let unlistenReminder: (() => void) | undefined;
    let unlistenPoint: (() => void) | undefined;
    void listenForReminder((payload) => {
      setReminder(payload);
      if (payload) setPointReminder(null);
      setError("");
    }).then((dispose) => {
      unlistenReminder = dispose;
    });
    void listenForPointReminder((payload) => {
      setPointReminder(payload);
      if (payload) setReminder(null);
      setError("");
    }).then((dispose) => {
      unlistenPoint = dispose;
    });
    return () => {
      unlistenReminder?.();
      unlistenPoint?.();
    };
  }, [loadReminder]);

  if (pointReminder) {
    return (
      <PointReminderWindow
        key={pointReminder.occurrence.id}
        payload={pointReminder}
        settings={settings}
        error={error}
        onError={setError}
      />
    );
  }
  if (reminder) {
    return (
      <ScheduledReminderWindow
        key={reminder.eventId}
        payload={reminder}
        settings={settings}
        error={error}
        onError={setError}
      />
    );
  }
  return error ? (
    <main className="reminder-window">
      <section className="reminder-card reminder-error-state liquid-glass" role="alert">
        <BellRing size={24} />
        <h1>提醒暂时无法显示</h1>
        <p>{error}</p>
        <button className="primary-button" onClick={() => void loadReminder()}>
          重试
        </button>
      </section>
    </main>
  ) : (
    <div className="reminder-empty" />
  );
}
