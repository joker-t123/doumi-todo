import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CalendarEntry, PointReminderDefinition, PointReminderOccurrence } from "../types";
import {
  WEEKDAY_LABELS,
  addMonths,
  dateKey,
  formatMonth,
  formatTime,
  isSameDay,
  monthGrid,
} from "../lib/date";
import { SystemClock } from "./SystemClock";
import { pointOccurrencesForRange } from "../lib/pointReminderSchedule";
import { useLocalTodayStart } from "../hooks/useLocalTodayStart";

const PENDING_POINT_STATUSES = new Set(["pending", "queued", "showing", "snoozed"]);

interface MonthCalendarProps {
  viewDate: Date;
  selectedDate: Date;
  entries: CalendarEntry[];
  pointReminders: PointReminderDefinition[];
  pointOccurrences: PointReminderOccurrence[];
  onViewDateChange: (date: Date) => void;
  onDateSelect: (date: Date) => void;
  onCreate: (date: Date) => void;
  onEntrySelect: (entry: CalendarEntry) => void;
  onReminderSelect: (occurrence: PointReminderOccurrence) => void;
}

export function MonthCalendar({
  viewDate,
  selectedDate,
  entries,
  pointReminders,
  pointOccurrences,
  onViewDateChange,
  onDateSelect,
  onCreate,
  onEntrySelect,
  onReminderSelect,
}: MonthCalendarProps) {
  const todayStart = useLocalTodayStart();
  const days = monthGrid(viewDate);
  const monthStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getTime();
  const monthEnd = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1).getTime();
  const eventsByDate = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    if (entry.startAt < todayStart) continue;
    const key = dateKey(entry.startAt);
    const dayItems = eventsByDate.get(key) ?? [];
    dayItems.push(entry);
    eventsByDate.set(key, dayItems);
  }
  const pointByDate = new Map<string, PointReminderOccurrence[]>();
  const projectionStart = Math.max(monthStart, todayStart);
  if (projectionStart < monthEnd) {
    for (const reminder of pointReminders.filter((entry) => entry.enabled)) {
      for (const at of pointOccurrencesForRange(reminder.schedule, projectionStart, monthEnd)) {
        const key = dateKey(at);
        const entries = pointByDate.get(key) ?? [];
        entries.push({
          id: `${reminder.id}-${at}`,
          reminderId: reminder.id,
          title: reminder.title,
          notes: reminder.notes,
          color: reminder.color,
          dueAt: at,
          deliverAt: at,
          status: "pending",
          deliveredAt: null,
          respondedAt: null,
          response: null,
          snoozedUntil: null,
        });
        pointByDate.set(key, entries);
      }
    }
  }
  for (const occurrence of pointOccurrences) {
    if (occurrence.dueAt < todayStart) continue;
    const key = dateKey(occurrence.dueAt);
    const entries = pointByDate.get(key) ?? [];
    const index = entries.findIndex(
      (entry) => entry.reminderId === occurrence.reminderId && entry.dueAt === occurrence.dueAt,
    );
    if (index >= 0) entries[index] = occurrence;
    else entries.push(occurrence);
    pointByDate.set(key, entries);
  }
  const currentMonthPending =
    entries.filter(
      (entry) =>
        entry.startAt >= Math.max(monthStart, todayStart) &&
        entry.startAt < monthEnd &&
        !["completed", "overdue"].includes(entry.status),
    ).length +
    [...pointByDate.values()]
      .flat()
      .filter(
        (occurrence) =>
          occurrence.dueAt >= monthStart &&
          occurrence.dueAt < monthEnd &&
          PENDING_POINT_STATUSES.has(occurrence.status),
      ).length;

  return (
    <section className="calendar-panel" aria-label="月历">
      <div className="calendar-toolbar liquid-bar">
        <div className="calendar-heading">
          <h1>{formatMonth(viewDate)}</h1>
          <span>{currentMonthPending} 项待处理</span>
        </div>
        <SystemClock />
        <div className="calendar-actions">
          <div className="segmented-control">
            <button aria-label="上个月" onClick={() => onViewDateChange(addMonths(viewDate, -1))}>
              <ChevronLeft size={17} />
            </button>
            <button onClick={() => onViewDateChange(new Date())}>今天</button>
            <button aria-label="下个月" onClick={() => onViewDateChange(addMonths(viewDate, 1))}>
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      <div className="weekday-row">
        {WEEKDAY_LABELS.map((label, index) => (
          <div key={label} className={index > 4 ? "weekend" : ""}>
            周{label}
          </div>
        ))}
      </div>
      <div className="month-grid">
        {days.map((day) => {
          const key = dateKey(day);
          const dayItems = (eventsByDate.get(key) ?? []).sort((a, b) => a.startAt - b.startAt);
          const dayPointReminders = (pointByDate.get(key) ?? []).sort((a, b) => a.dueAt - b.dueAt);
          const isOutside = day.getMonth() !== viewDate.getMonth();
          const selected = isSameDay(day, selectedDate);
          const today = isSameDay(day, new Date());
          return (
            <div
              key={key}
              className={`day-cell ${isOutside ? "outside" : ""} ${selected ? "selected" : ""}`}
              role="button"
              tabIndex={0}
              onClick={() => onDateSelect(day)}
              onDoubleClick={() => onCreate(day)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onDateSelect(day);
                if (event.key === " " && event.ctrlKey) onCreate(day);
              }}
            >
              <div className="day-number-row">
                <span className={today ? "today-number" : ""}>{day.getDate()}</span>
                {dayItems.length > 0 ? <i>{dayItems.length}</i> : null}
              </div>
              <div className="day-events">
                {dayItems.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    className={`event-pill status-${item.status} ${
                      item.previewKind === "scheduleSeries"
                        ? "preview-series"
                        : item.previewKind === "routineFixed" ||
                            item.previewKind === "routineFloating"
                          ? "preview-routine"
                          : ""
                    }`}
                    style={{ "--event-color": item.color } as React.CSSProperties}
                    title={
                      item.previewKind === "routineFloating"
                        ? `${item.title} · 待当天安排`
                        : `${formatTime(item.startAt)} ${item.title}`
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      onEntrySelect(item);
                    }}
                  >
                    <span>
                      {item.previewKind === "routineFloating"
                        ? "待当天安排"
                        : formatTime(item.startAt)}
                    </span>
                    <strong>{item.title}</strong>
                  </button>
                ))}
                {dayItems.length > 3 ? (
                  <button className="more-events" onClick={() => onDateSelect(day)}>
                    还有 {dayItems.length - 3} 项
                  </button>
                ) : null}
                {dayPointReminders.length ? (
                  <div
                    className="day-point-reminders"
                    aria-label={`${dayPointReminders.length} 个时间点提醒`}
                  >
                    <span className="point-marker">
                      <span />
                    </span>
                    <strong>{dayPointReminders.length} 个提醒</strong>
                    <button
                      aria-label="查看当天提醒"
                      onClick={(event) => {
                        event.stopPropagation();
                        onReminderSelect(dayPointReminders[0]);
                      }}
                    >
                      查看
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
