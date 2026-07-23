import { BellRing, Check, ChevronRight, Clock3, MoveRight, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, listenForReminder } from "./lib/api";
import type { AppSettings, ReminderAction, ReminderPayload } from "./types";
import { formatTimeRange } from "./lib/date";

const DEFER_OPTIONS = [10, 30, 60];

export function ReminderApp() {
  const [reminder, setReminder] = useState<ReminderPayload | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [showDefer, setShowDefer] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(20);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const reminderEventId = reminder?.eventId;
  const reminderPhase = reminder?.phase;

  const loadReminder = useCallback(async () => {
    setError("");
    try {
      const [current, currentSettings] = await Promise.all([
        api.getCurrentReminder(),
        api.getSettings(),
      ]);
      setReminder(current);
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
    let unlisten: (() => void) | undefined;
    void listenForReminder((payload) => {
      setError("");
      setReminder(payload);
      setSecondsLeft(60);
      setShowDefer(false);
    })
      .then((dispose) => {
        unlisten = dispose;
      })
      .catch((reason) => {
        setError(`提醒监听失败：${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => unlisten?.();
  }, [loadReminder]);

  const respond = useCallback(
    async (action: ReminderAction, deferMinutes?: number) => {
      if (!reminder || working) return;
      setWorking(true);
      try {
        setError("");
        await api.respondReminder({ eventId: reminder.eventId, action, deferMinutes });
        if (!window.__TAURI_INTERNALS__) setReminder(null);
      } catch (reason) {
        setError(`处理失败：${reason instanceof Error ? reason.message : String(reason)}`);
      } finally {
        setWorking(false);
      }
    },
    [reminder, working],
  );

  useEffect(() => {
    if (!reminderEventId || reminderPhase !== "final") return;
    setSecondsLeft(60);
    const interval = window.setInterval(
      () => setSecondsLeft((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [reminderEventId, reminderPhase]);

  useEffect(() => {
    if (secondsLeft === 0 && reminderPhase === "final") void respond("overdue");
  }, [reminderPhase, respond, secondsLeft]);

  if (!reminder) {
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

  const isFinal = reminder.phase === "final";
  return (
    <main className="reminder-window">
      <section className={`reminder-card liquid-glass ${isFinal ? "final" : "acknowledge"}`}>
        <div className="reminder-orb">
          <div>
            <BellRing size={23} />
          </div>
          <span />
        </div>
        <div className="reminder-content">
          <div className="reminder-kicker">
            <Sparkles size={13} />
            {isFinal ? "需要处理" : "现在开始"}
            {reminder.queueRemaining > 0 ? <span>还有 {reminder.queueRemaining} 项</span> : null}
          </div>
          <h1>{reminder.item.title}</h1>
          <div className="reminder-time">
            <Clock3 size={15} />
            <span>{formatTimeRange(reminder.item.startAt, reminder.item.endAt)}</span>
            {isFinal ? <em>{secondsLeft}s</em> : null}
          </div>
          {reminder.item.notes ? (
            <p>{reminder.item.notes}</p>
          ) : (
            <p>
              {isFinal
                ? "这段时间即将结束，请选择如何处理。"
                : "已为你留出这段时间，专注当下就好。"}
            </p>
          )}
        </div>

        {!isFinal ? (
          <button
            className="reminder-understand"
            disabled={working}
            onClick={() => void respond("understood")}
          >
            了解 <ChevronRight size={16} />
          </button>
        ) : showDefer ? (
          <div className="defer-options">
            <span>顺延多久？</span>
            <div>
              {DEFER_OPTIONS.map((minutes) => (
                <button key={minutes} onClick={() => void respond("deferred", minutes)}>
                  {minutes} 分钟
                </button>
              ))}
            </div>
            <label>
              <input
                type="number"
                min="5"
                max="720"
                step="5"
                value={customMinutes}
                onChange={(event) => setCustomMinutes(Number(event.target.value))}
              />
              <span>分钟</span>
              <button onClick={() => void respond("deferred", customMinutes)}>确定</button>
            </label>
          </div>
        ) : (
          <div className="reminder-actions">
            <button className="defer" onClick={() => setShowDefer(true)}>
              <MoveRight size={16} />
              顺延
            </button>
            <button className="overdue" disabled={working} onClick={() => void respond("overdue")}>
              <Clock3 size={16} />
              逾期
            </button>
            <button
              className="complete"
              disabled={working}
              onClick={() => void respond("completed")}
            >
              <Check size={17} />
              已完成
            </button>
          </div>
        )}
        {isFinal ? (
          <div className="timeout-progress">
            <span style={{ width: `${(secondsLeft / 60) * 100}%` }} />
          </div>
        ) : null}
        {error ? (
          <p className="reminder-inline-error" role="alert">
            {error}
          </p>
        ) : null}
        {settings?.soundEnabled ? <span className="visually-hidden">提醒声音已启用</span> : null}
      </section>
    </main>
  );
}
