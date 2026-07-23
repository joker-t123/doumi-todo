import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ScheduledItem } from "../types";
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

interface MonthCalendarProps {
  viewDate: Date;
  selectedDate: Date;
  items: ScheduledItem[];
  onViewDateChange: (date: Date) => void;
  onDateSelect: (date: Date) => void;
  onCreate: (date: Date) => void;
  onItemSelect: (item: ScheduledItem) => void;
}

export function MonthCalendar({
  viewDate,
  selectedDate,
  items,
  onViewDateChange,
  onDateSelect,
  onCreate,
  onItemSelect,
}: MonthCalendarProps) {
  const days = monthGrid(viewDate);
  const monthStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getTime();
  const monthEnd = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1).getTime();
  const currentMonthPending = items.filter(
    (item) =>
      item.startAt >= monthStart &&
      item.startAt < monthEnd &&
      !["completed", "overdue"].includes(item.status),
  ).length;
  const eventsByDate = new Map<string, ScheduledItem[]>();
  for (const item of items) {
    const key = dateKey(item.startAt);
    const dayItems = eventsByDate.get(key) ?? [];
    dayItems.push(item);
    eventsByDate.set(key, dayItems);
  }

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
                    className={`event-pill status-${item.status}`}
                    style={{ "--event-color": item.color } as React.CSSProperties}
                    title={`${formatTime(item.startAt)} ${item.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onItemSelect(item);
                    }}
                  >
                    <span>{formatTime(item.startAt)}</span>
                    <strong>{item.title}</strong>
                  </button>
                ))}
                {dayItems.length > 3 ? (
                  <button className="more-events" onClick={() => onDateSelect(day)}>
                    还有 {dayItems.length - 3} 项
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
