import { Check, Circle, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RoutineUpdateScope, ScheduledItem } from "../types";
import {
  addDays,
  formatFullDate,
  formatTimeRange,
  isToday,
  minutesSinceMidnight,
  startOfDay,
} from "../lib/date";
import { RoutineScopeDialog } from "./RoutineScopeDialog";

const PIXELS_PER_MINUTE = 0.72;
const TIMELINE_HEIGHT = 24 * 60 * PIXELS_PER_MINUTE;

interface DayTimelineProps {
  date: Date;
  items: ScheduledItem[];
  onEdit: (item: ScheduledItem) => void;
  onMove: (item: ScheduledItem, deltaMinutes: number, scope?: RoutineUpdateScope) => Promise<void>;
  onComplete: (item: ScheduledItem) => Promise<void>;
}

interface DragState {
  item: ScheduledItem;
  startY: number;
  deltaMinutes: number;
}

export function DayTimeline({ date, items, onEdit, onMove, onComplete }: DayTimelineProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [pendingMove, setPendingMove] = useState<DragState | null>(null);
  const [undoItem, setUndoItem] = useState<{
    item: ScheduledItem;
    delta: number;
    scope?: RoutineUpdateScope;
  } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const movedRef = useRef(false);
  const dayStart = startOfDay(date).getTime();
  const dayEnd = addDays(startOfDay(date), 1).getTime();
  const dayItems = useMemo(
    () =>
      items
        .filter((item) => item.endAt > dayStart && item.startAt < dayEnd)
        .sort((a, b) => a.startAt - b.startAt),
    [dayEnd, dayStart, items],
  );
  const hours = Array.from({ length: 24 }, (_, index) => index);

  useEffect(() => {
    if (!isToday(date)) return;
    let timeout = 0;
    const tick = () => {
      const timestamp = Date.now();
      setNow(timestamp);
      timeout = window.setTimeout(tick, 60_000 - (timestamp % 60_000) + 20);
    };
    tick();
    return () => window.clearTimeout(timeout);
  }, [date]);

  const commitMove = async (move: DragState, scope?: RoutineUpdateScope) => {
    setWorking(true);
    setError("");
    try {
      await onMove(move.item, move.deltaMinutes, scope);
      setUndoItem({
        item: {
          ...move.item,
          startAt: move.item.startAt + move.deltaMinutes * 60_000,
          endAt: move.item.endAt + move.deltaMinutes * 60_000,
        },
        delta: move.deltaMinutes,
        scope,
      });
      window.setTimeout(() => setUndoItem(null), 6000);
    } catch (reason) {
      setError(`移动失败：${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setWorking(false);
      setPendingMove(null);
    }
  };

  const finishDrag = () => {
    if (!drag) return;
    const completed = drag;
    setDrag(null);
    if (completed.deltaMinutes === 0) return;
    if (completed.item.source === "routine") setPendingMove(completed);
    else void commitMove(completed);
  };

  return (
    <aside className="timeline-panel liquid-glass" aria-label={`${formatFullDate(date)} 时间轴`}>
      <div className="timeline-header">
        <div>
          <span>{date.getDate()}</span>
        </div>
        <div>
          <h2>{formatFullDate(date).replace(`${date.getMonth() + 1}月${date.getDate()}日`, "")}</h2>
          <p>{dayItems.length ? `${dayItems.length} 个时间块` : "给今天留一点呼吸"}</p>
        </div>
      </div>

      <div className="timeline-scroll">
        <div className="timeline-canvas" style={{ height: TIMELINE_HEIGHT }}>
          {hours.map((hour) => (
            <div
              key={hour}
              className="timeline-hour"
              style={{ top: hour * 60 * PIXELS_PER_MINUTE }}
            >
              <span>{String(hour).padStart(2, "0")}:00</span>
              <i />
            </div>
          ))}

          {isToday(date) ? (
            <div
              className="now-line"
              style={{ top: minutesSinceMidnight(now) * PIXELS_PER_MINUTE }}
            >
              <span />
            </div>
          ) : null}

          {dayItems.map((item) => {
            const previewDelta = drag?.item.id === item.id ? drag.deltaMinutes : 0;
            const previewStart = item.startAt + previewDelta * 60_000;
            const previewEnd = item.endAt + previewDelta * 60_000;
            const clippedStart = Math.max(previewStart, dayStart);
            const clippedEnd = Math.min(previewEnd, dayEnd);
            const top = ((clippedStart - dayStart) / 60_000) * PIXELS_PER_MINUTE;
            const duration = Math.max(
              34,
              ((clippedEnd - clippedStart) / 60_000) * PIXELS_PER_MINUTE,
            );
            const completed = item.status === "completed";
            return (
              <article
                key={item.id}
                className={`timeline-event status-${item.status} ${drag?.item.id === item.id ? "dragging" : ""}`}
                style={
                  { top, height: duration, "--event-color": item.color } as React.CSSProperties
                }
                onPointerDown={(event) => {
                  if (working || (event.target as HTMLElement).closest("button")) return;
                  movedRef.current = false;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDrag({ item, startY: event.clientY, deltaMinutes: 0 });
                }}
                onPointerMove={(event) => {
                  if (!drag || drag.item.id !== item.id) return;
                  const rawMinutes = (event.clientY - drag.startY) / PIXELS_PER_MINUTE;
                  const deltaMinutes = Math.round(rawMinutes / 15) * 15;
                  if (Math.abs(deltaMinutes) >= 15) movedRef.current = true;
                  setDrag({ ...drag, deltaMinutes });
                }}
                onPointerUp={finishDrag}
                onPointerCancel={() => setDrag(null)}
                onClick={() => {
                  if (!movedRef.current) onEdit(item);
                }}
              >
                <div className="timeline-event-accent" />
                <div className="timeline-event-copy">
                  <strong>{item.title}</strong>
                  <span>{formatTimeRange(previewStart, previewEnd)}</span>
                </div>
                {item.source === "routine" ? (
                  <Sparkles className="routine-glyph" size={13} />
                ) : null}
                <button
                  className="event-complete"
                  aria-label={completed ? "已完成" : "标记完成"}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!completed) void onComplete(item);
                  }}
                >
                  {completed ? <Check size={13} /> : <Circle size={13} />}
                </button>
              </article>
            );
          })}
        </div>
      </div>

      {undoItem ? (
        <button
          className="undo-toast liquid-bar"
          onClick={async () => {
            setWorking(true);
            setError("");
            try {
              await onMove(undoItem.item, -undoItem.delta, undoItem.scope);
              setUndoItem(null);
            } catch (reason) {
              setError(`撤销失败：${reason instanceof Error ? reason.message : String(reason)}`);
            } finally {
              setWorking(false);
            }
          }}
        >
          已移动 {Math.abs(undoItem.delta)} 分钟{" "}
          <span>
            <RotateCcw size={13} /> 撤销
          </span>
        </button>
      ) : null}
      {error ? (
        <div className="timeline-error liquid-bar" role="alert">
          {error}
        </div>
      ) : null}
      {pendingMove ? (
        <RoutineScopeDialog
          action="移动"
          working={working}
          onChoose={(scope) => void commitMove(pendingMove, scope)}
          onCancel={() => setPendingMove(null)}
        />
      ) : null}
    </aside>
  );
}
