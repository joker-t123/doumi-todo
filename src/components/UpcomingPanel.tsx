import { CalendarClock, Check, Circle, Plus } from "lucide-react";
import type { ScheduledItem } from "../types";
import { dateKey, formatFullDate, formatTimeRange, relativeDateLabel } from "../lib/date";

interface UpcomingPanelProps {
  mode: "upcoming" | "all";
  items: ScheduledItem[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  onEdit: (item: ScheduledItem) => void;
  onComplete: (item: ScheduledItem) => Promise<void>;
  onCreate: () => void;
  onLoadMore: () => void;
}

export function UpcomingPanel({
  mode,
  items,
  total,
  hasMore,
  loading,
  onEdit,
  onComplete,
  onCreate,
  onLoadMore,
}: UpcomingPanelProps) {
  const visible = [...items].sort((a, b) => a.startAt - b.startAt);
  const groups = new Map<string, ScheduledItem[]>();
  for (const item of visible) {
    const key = dateKey(item.startAt);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return (
    <section className="content-page list-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">日程清单</span>
          <h1>{mode === "upcoming" ? "即将到来" : "全部待办"}</h1>
          <p>
            {mode === "upcoming" ? "接下来值得留意的时间" : "所有计划与完成记录"} · 共 {total} 项
          </p>
        </div>
        <button className="primary-button" onClick={onCreate}>
          <Plus size={16} />
          新建
        </button>
      </header>
      {visible.length === 0 ? (
        <div className="empty-state">
          <CalendarClock size={34} />
          <h2>暂时没有安排</h2>
          <p>给下一件重要的事留出时间。</p>
        </div>
      ) : (
        <div className="date-groups">
          {[...groups.entries()].map(([key, group]) => (
            <section key={key} className="date-group">
              <header>
                <strong>{relativeDateLabel(group[0].startAt)}</strong>
                <span>{formatFullDate(group[0].startAt)}</span>
              </header>
              <div className="task-list-card">
                {group.map((item) => (
                  <article
                    key={item.id}
                    className={`task-row status-${item.status}`}
                    onClick={() => onEdit(item)}
                  >
                    <button
                      aria-label="标记完成"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (item.status !== "completed") void onComplete(item);
                      }}
                    >
                      {item.status === "completed" ? <Check size={15} /> : <Circle size={15} />}
                    </button>
                    <i style={{ background: item.color }} />
                    <div>
                      <strong>{item.title}</strong>
                      <span>
                        {item.notes || (item.source === "routine" ? "来自日常计划" : "单次待办")}
                      </span>
                    </div>
                    <time>{formatTimeRange(item.startAt, item.endAt)}</time>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {hasMore ? (
        <button className="load-more secondary-button" disabled={loading} onClick={onLoadMore}>
          {loading ? "加载中…" : "加载更多"}
        </button>
      ) : null}
    </section>
  );
}
