import {
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
  ListTodo,
  SkipForward,
} from "lucide-react";
import type { ReactNode } from "react";
import type { CalendarEntry, PointReminderOccurrence } from "../types";
import { formatFullDate, formatTimeRange, relativeDateLabel, timeKey } from "../lib/date";

interface AllSchedulePanelProps {
  date: Date;
  reminders: PointReminderOccurrence[];
  entries: CalendarEntry[];
  onPreviousDay: () => void;
  onToday: () => void;
  onNextDay: () => void;
  onEditReminder: (occurrence: PointReminderOccurrence) => void;
  onEditEntry: (entry: CalendarEntry) => void;
  onCompleteEntry: (entry: CalendarEntry) => void;
  onSkipReminder: (occurrence: PointReminderOccurrence) => void;
  onSkipEntry: (entry: CalendarEntry) => void;
}

const reminderStatus = {
  pending: "未开始",
  queued: "进行中",
  showing: "进行中",
  completed: "已完成",
  snoozed: "已顺延",
  missed: "已错过",
  skipped: "已跳过",
} as const;

const itemStatus = {
  scheduled: "未开始",
  in_progress: "进行中",
  completed: "已完成",
  overdue: "已逾期",
  deferred: "已顺延",
  skipped: "已跳过",
} as const;

const activeReminderStatuses = new Set(["pending", "queued", "showing", "snoozed"]);
const activeItemStatuses = new Set(["scheduled", "in_progress", "deferred"]);

function entrySourceLabel(entry: CalendarEntry) {
  if (entry.source === "routine" || entry.source === "routine_preview") return "来自日常计划";
  if (entry.source === "schedule_series") return "重复事项";
  return "单次待办";
}

export function AllSchedulePanel({
  date,
  reminders,
  entries,
  onPreviousDay,
  onToday,
  onNextDay,
  onEditReminder,
  onEditEntry,
  onCompleteEntry,
  onSkipReminder,
  onSkipEntry,
}: AllSchedulePanelProps) {
  return (
    <section className="content-page all-schedule-page">
      <header className="page-heading schedule-page-heading">
        <div>
          <span className="eyebrow">按日期查看执行状态</span>
          <h1>全部日程</h1>
          <p>{formatFullDate(date)}</p>
        </div>
        <div className="schedule-date-nav" aria-label="切换日期">
          <button className="round-icon" aria-label="前一天" title="前一天" onClick={onPreviousDay}>
            <ChevronLeft size={16} />
          </button>
          <button className="secondary-button schedule-today-button" onClick={onToday}>
            {relativeDateLabel(date.getTime())}
          </button>
          <button className="round-icon" aria-label="后一天" title="后一天" onClick={onNextDay}>
            <ChevronRight size={16} />
          </button>
        </div>
      </header>

      <div className="all-schedule-grid">
        <ScheduleColumn icon={<BellRing size={17} />} title="全部提醒" count={reminders.length}>
          {reminders.length ? (
            reminders.map((occurrence) => {
              const canAct = activeReminderStatuses.has(occurrence.status);
              return (
                <article
                  className={`schedule-list-row status-${occurrence.status}`}
                  key={`${occurrence.reminderId}-${occurrence.dueAt}`}
                >
                  <span className="schedule-leading-icon" aria-hidden="true">
                    {occurrence.status === "completed" ? (
                      <Check size={15} />
                    ) : occurrence.status === "snoozed" ? (
                      <Clock3 size={15} />
                    ) : (
                      <BellRing size={15} />
                    )}
                  </span>
                  <i className="schedule-color" style={{ background: occurrence.color }} />
                  <button className="schedule-row-main" onClick={() => onEditReminder(occurrence)}>
                    <strong>{occurrence.title}</strong>
                    <span>时间点提醒 · {reminderStatus[occurrence.status]}</span>
                  </button>
                  <time className="schedule-row-time">{timeKey(occurrence.dueAt)}</time>
                  {canAct ? (
                    <button
                      className="schedule-row-action secondary-button"
                      aria-label={`跳过${occurrence.title}`}
                      onClick={() => onSkipReminder(occurrence)}
                    >
                      <SkipForward size={14} />
                      跳过
                    </button>
                  ) : null}
                </article>
              );
            })
          ) : (
            <ScheduleEmpty icon={<BellRing size={28} />} text="当天没有提醒" />
          )}
        </ScheduleColumn>

        <ScheduleColumn icon={<ListTodo size={17} />} title="全部待办" count={entries.length}>
          {entries.length ? (
            entries.map((entry) => {
              const canAct = activeItemStatuses.has(entry.status);
              return (
                <article className={`schedule-list-row status-${entry.status}`} key={entry.id}>
                  {entry.status === "completed" ? (
                    <span className="schedule-leading-icon is-complete" aria-hidden="true">
                      <Check size={15} />
                    </span>
                  ) : entry.itemId && canAct ? (
                    <button
                      className="schedule-leading-action"
                      aria-label={`完成${entry.title}`}
                      title="完成"
                      onClick={() => onCompleteEntry(entry)}
                    >
                      <Circle size={16} />
                    </button>
                  ) : (
                    <span className="schedule-leading-icon" aria-hidden="true">
                      <Circle size={15} />
                    </span>
                  )}
                  <i className="schedule-color" style={{ background: entry.color }} />
                  <button className="schedule-row-main" onClick={() => onEditEntry(entry)}>
                    <strong>{entry.title}</strong>
                    <span>
                      {entrySourceLabel(entry)} · {itemStatus[entry.status]}
                    </span>
                  </button>
                  <time className="schedule-row-time">
                    {formatTimeRange(entry.startAt, entry.endAt)}
                  </time>
                  {canAct ? (
                    <button
                      className="schedule-row-action secondary-button"
                      aria-label={`跳过${entry.title}`}
                      onClick={() => onSkipEntry(entry)}
                    >
                      <SkipForward size={14} />
                      跳过
                    </button>
                  ) : null}
                </article>
              );
            })
          ) : (
            <ScheduleEmpty icon={<ListTodo size={28} />} text="当天没有待办" />
          )}
        </ScheduleColumn>
      </div>
    </section>
  );
}

function ScheduleColumn({
  icon,
  title,
  count,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="schedule-column liquid-card">
      <header>
        <div>
          {icon}
          <h2>{title}</h2>
        </div>
        <span>{count}</span>
      </header>
      <div className="schedule-column-list">{children}</div>
    </section>
  );
}

function ScheduleEmpty({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="schedule-empty">
      {icon}
      <span>{text}</span>
    </div>
  );
}
