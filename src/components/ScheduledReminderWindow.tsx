import { BellRing, Check, Clock3, MoveRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatTimeRange } from "../lib/date";
import type { AppSettings, ReminderAction, ReminderPayload } from "../types";
import { SlideToComplete } from "./SlideToComplete";

const DEFER_OPTIONS = [10, 30, 60];

interface ScheduledReminderWindowProps {
  payload: ReminderPayload;
  settings: AppSettings | null;
  error: string;
  onError: (message: string) => void;
}

/** 保留时间段日程的开始提醒、顺延、逾期和完成流程。 */
export function ScheduledReminderWindow({
  payload,
  settings,
  error,
  onError,
}: ScheduledReminderWindowProps) {
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [showDefer, setShowDefer] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(20);
  const [working, setWorking] = useState(false);
  const isFinal = payload.phase === "final";

  /** 处理一次时间段提醒操作，并把失败反馈留在当前窗口。 */
  const respond = async (action: ReminderAction, deferMinutes?: number): Promise<boolean> => {
    if (working) return false;
    setWorking(true);
    try {
      await api.respondReminder({ eventId: payload.eventId, action, deferMinutes });
      if (!window.__TAURI_INTERNALS__) window.close();
      return true;
    } catch (reason) {
      onError(`处理失败：${reason instanceof Error ? reason.message : String(reason)}`);
      return false;
    } finally {
      setWorking(false);
    }
  };

  useEffect(() => {
    if (!isFinal) return;
    setSecondsLeft(60);
    const interval = window.setInterval(
      () => setSecondsLeft((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [isFinal, payload.eventId]);

  useEffect(() => {
    if (secondsLeft === 0 && isFinal) void respond("overdue");
    // 倒计时只依赖状态变化，避免每秒重建响应函数。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinal, secondsLeft]);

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
            {payload.queueRemaining > 0 ? <span>还有 {payload.queueRemaining} 项</span> : null}
          </div>
          <h1>{payload.item.title}</h1>
          <div className="reminder-time">
            <Clock3 size={15} />
            <span>{formatTimeRange(payload.item.startAt, payload.item.endAt)}</span>
            {isFinal ? <em>{secondsLeft}s</em> : null}
          </div>
          <p>
            {payload.item.notes ||
              (isFinal
                ? "这段时间即将结束，请选择如何处理。"
                : "已为你留出这段时间，专注当下就好。")}
          </p>
        </div>
        {!isFinal ? (
          <SlideToComplete
            disabled={working}
            reducedMotion={Boolean(settings?.reduceMotion)}
            label="向右滑动了解"
            ariaLabel="向右滑动了解日程提醒"
            onInteraction={() => undefined}
            onComplete={async () => {
              if (!(await respond("understood"))) throw new Error("日程提醒未保存");
            }}
          />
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
              <MoveRight size={16} /> 顺延
            </button>
            <button className="overdue" disabled={working} onClick={() => void respond("overdue")}>
              <Clock3 size={16} /> 逾期
            </button>
            <button
              className="complete"
              disabled={working}
              onClick={() => void respond("completed")}
            >
              <Check size={17} /> 已完成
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
