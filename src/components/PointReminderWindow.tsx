import { BellRing, MoveRight } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatFullDate } from "../lib/date";
import type { AppSettings, PointReminderPayload } from "../types";
import { SlideToComplete } from "./SlideToComplete";

const SNOOZE_OPTIONS = [5, 10, 30] as const;

interface PointReminderWindowProps {
  payload: PointReminderPayload;
  settings: AppSettings | null;
  error: string;
  onError: (message: string) => void;
}

/** 时间点提醒弹窗，滑动完成才会写入一次 completed occurrence。 */
export function PointReminderWindow({
  payload,
  settings,
  error,
  onError,
}: PointReminderWindowProps) {
  const [secondsLeft, setSecondsLeft] = useState(payload.timeoutSeconds);
  const [working, setWorking] = useState(false);
  const [showSnooze, setShowSnooze] = useState(false);
  const [interacting, setInteracting] = useState(false);

  useEffect(() => {
    setSecondsLeft(payload.timeoutSeconds);
  }, [payload.occurrence.id, payload.timeoutSeconds]);

  useEffect(() => {
    if (interacting) return;
    const interval = window.setInterval(
      () => setSecondsLeft((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [interacting, payload.occurrence.id]);

  /** 完成或稍后处理当前 occurrence，不改变后续重复计划。 */
  const respond = async (
    action: "completed" | "snoozed",
    snoozeMinutes?: 5 | 10 | 30,
  ): Promise<boolean> => {
    if (working) return false;
    setWorking(true);
    try {
      await api.respondPointReminder({
        occurrenceId: payload.occurrence.id,
        action,
        snoozeMinutes,
      });
      if (!window.__TAURI_INTERNALS__) window.close();
      return true;
    } catch (reason) {
      onError(`处理失败：${reason instanceof Error ? reason.message : String(reason)}`);
      return false;
    } finally {
      setWorking(false);
    }
  };

  /** 同步滑块交互状态，让 Rust 调度器在拖动期间暂停超时。 */
  const setInteraction = async (active: boolean) => {
    setInteracting(active);
    try {
      await api.setPointReminderInteraction(payload.occurrence.id, active);
    } catch (reason) {
      onError(`滑块状态同步失败：${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  return (
    <main className="reminder-window point-reminder-window">
      <section
        className="point-reminder-card liquid-glass"
        style={{ "--point-color": payload.occurrence.color } as React.CSSProperties}
      >
        <div className="point-reminder-header">
          <div className="point-reminder-icon">
            <BellRing size={22} />
          </div>
          <div className="reminder-kicker">
            <span>时间点提醒</span>
            {payload.queueRemaining ? <span>还有 {payload.queueRemaining} 项</span> : null}
          </div>
          <span className="point-reminder-countdown">{secondsLeft}s</span>
        </div>
        <div className="point-reminder-copy">
          <h1>{payload.occurrence.title}</h1>
          <p>
            {payload.occurrence.notes ||
              `${formatFullDate(payload.occurrence.dueAt)} · 现在处理一次`}
          </p>
        </div>
        {!showSnooze ? (
          <>
            <SlideToComplete
              disabled={working}
              reducedMotion={Boolean(settings?.reduceMotion)}
              onInteraction={(active) => void setInteraction(active)}
              onComplete={async () => {
                if (!(await respond("completed"))) throw new Error("提醒完成未保存");
              }}
            />
            <button
              className="point-snooze-trigger"
              disabled={working}
              onClick={() => setShowSnooze(true)}
            >
              <MoveRight size={15} /> 稍后提醒
            </button>
          </>
        ) : (
          <div className="point-snooze-options">
            <span>多久后再提醒？</span>
            <div>
              {SNOOZE_OPTIONS.map((minutes) => (
                <button
                  key={minutes}
                  disabled={working}
                  onClick={() => void respond("snoozed", minutes)}
                >
                  {minutes} 分钟
                </button>
              ))}
            </div>
            <button className="point-snooze-back" onClick={() => setShowSnooze(false)}>
              返回
            </button>
          </div>
        )}
        {error ? (
          <p className="reminder-inline-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}
