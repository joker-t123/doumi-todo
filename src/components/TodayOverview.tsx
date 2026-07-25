import { BellRing, Check, Circle, Clock3, MoreHorizontal, Sparkles } from "lucide-react";
import type { CalendarEntry, PointReminderOccurrence } from "../types";
import { formatFullDate, formatTime, formatTimeRange } from "../lib/date";

interface TodayOverviewProps {
  date: Date;
  entries: CalendarEntry[];
  occurrences: PointReminderOccurrence[];
  onEditEntry: (entry: CalendarEntry) => void;
  onEditReminderOccurrence?: (occurrence: PointReminderOccurrence) => void;
  onCompleteEntry: (entry: CalendarEntry) => Promise<void>;
}

/** 首页右侧今日总览，把时间段与时间点提醒按同一条时间轴呈现。 */
export function TodayOverview({
  date,
  entries: calendarEntries,
  occurrences,
  onEditEntry,
  onEditReminderOccurrence,
  onCompleteEntry,
}: TodayOverviewProps) {
  const entries = [
    ...calendarEntries.map((item) => ({ at: item.startAt, kind: "item" as const, item })),
    ...occurrences.map((occurrence) => ({
      at: occurrence.dueAt,
      kind: "point" as const,
      occurrence,
    })),
  ].sort((a, b) => a.at - b.at);
  const now = Date.now();
  const awaitingConfirmation = occurrences.filter((entry) =>
    ["queued", "showing"].includes(entry.status),
  );
  const completedCount = occurrences.filter((entry) => entry.status === "completed").length;
  const missedCount = occurrences.filter((entry) => entry.status === "missed").length;
  const nextReminder = occurrences
    .filter(
      (entry) =>
        ["pending", "queued", "showing"].includes(entry.status) &&
        (entry.dueAt >= now || ["queued", "showing"].includes(entry.status)),
    )
    .sort((a, b) => a.dueAt - b.dueAt)[0];

  return (
    <aside className="today-overview liquid-glass" aria-label={`${formatFullDate(date)}今日总览`}>
      <header className="today-overview-header">
        <div>
          <span className="eyebrow">今日总览</span>
          <h2>{formatFullDate(date)}</h2>
        </div>
        <div
          className="overview-count"
          role="status"
          aria-label={`待确认 ${awaitingConfirmation.length} 项`}
        >
          <BellRing size={14} />
          <strong>{awaitingConfirmation.length}</strong>
        </div>
      </header>
      <div
        className="overview-summary"
        aria-label={`今日提醒已完成 ${completedCount} 项，错过 ${missedCount} 项`}
      >
        <span className="completed">
          <Check size={12} /> 已完成 {completedCount}
        </span>
        <span className="missed">
          <Clock3 size={12} /> 错过 {missedCount}
        </span>
      </div>
      {nextReminder ? (
        <div className="next-reminder-banner">
          <BellRing size={16} />
          <div>
            <span>下一次提醒</span>
            <strong>{nextReminder.title}</strong>
          </div>
          <time>{formatTime(nextReminder.dueAt)}</time>
        </div>
      ) : null}
      <div className="today-overview-list">
        {entries.length ? (
          entries.map((entry) =>
            entry.kind === "item" ? (
              <article
                key={`item-${entry.item.id}`}
                className={`overview-entry status-${entry.item.status}`}
                onClick={() => onEditEntry(entry.item)}
              >
                <time>
                  {entry.item.previewKind === "routineFloating"
                    ? "待定"
                    : formatTime(entry.item.startAt)}
                </time>
                <span className="overview-dot" style={{ background: entry.item.color }} />
                <div>
                  <strong>{entry.item.title}</strong>
                  <span>
                    {entry.item.previewKind === "routineFloating"
                      ? entry.item.itemCount
                        ? `${entry.item.itemCount} 个事项 · 待当天安排`
                        : entry.item.notes || "待当天安排"
                      : formatTimeRange(entry.item.startAt, entry.item.endAt)}
                  </span>
                </div>
                {!entry.item.isPreview && entry.item.itemId ? (
                  <button
                    className="overview-check"
                    aria-label={entry.item.status === "completed" ? "已完成" : "标记完成"}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (entry.item.status !== "completed") void onCompleteEntry(entry.item);
                    }}
                  >
                    {entry.item.status === "completed" ? <Check size={14} /> : <Circle size={14} />}
                  </button>
                ) : (
                  <MoreHorizontal size={15} className="overview-more" />
                )}
              </article>
            ) : (
              <article
                key={`point-${entry.occurrence.id}`}
                className={`overview-entry point-entry status-${entry.occurrence.status}`}
                onClick={() => onEditReminderOccurrence?.(entry.occurrence)}
              >
                <time>{formatTime(entry.occurrence.dueAt)}</time>
                <span
                  className="overview-dot reminder-dot"
                  style={{ background: entry.occurrence.color }}
                >
                  <BellRing size={10} />
                </span>
                <div>
                  <strong>{entry.occurrence.title}</strong>
                  <span>
                    {entry.occurrence.status === "completed"
                      ? "已完成"
                      : entry.occurrence.status === "missed"
                        ? "已错过"
                        : entry.occurrence.status === "snoozed"
                          ? "稍后提醒"
                          : "时间点提醒"}
                  </span>
                </div>
                <MoreHorizontal size={15} className="overview-more" />
              </article>
            ),
          )
        ) : (
          <div className="overview-empty">
            <Sparkles size={22} />
            <p>今天还没有安排</p>
            <span>给重要的事留一个明确的时刻。</span>
          </div>
        )}
      </div>
      <footer className="today-overview-footer">
        <Clock3 size={14} />
        <span>提醒会在弹窗中排队显示</span>
      </footer>
    </aside>
  );
}
