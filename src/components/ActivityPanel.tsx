import { BellDot, CheckCircle2, ClockAlert, MoveRight, Sparkles } from "lucide-react";
import type { ActivityRecord } from "../types";
import { formatFullDate, formatTime } from "../lib/date";

const activityIcons = {
  understood: BellDot,
  completed: CheckCircle2,
  overdue: ClockAlert,
  deferred: MoveRight,
  system: Sparkles,
};

export function ActivityPanel({ activities }: { activities: ActivityRecord[] }) {
  return (
    <section className="content-page activity-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">通知中心</span>
          <h1>提醒记录</h1>
          <p>每一次了解、顺延与完成都有迹可循。</p>
        </div>
      </header>
      {activities.length === 0 ? (
        <div className="empty-state">
          <BellDot size={34} />
          <h2>还没有提醒记录</h2>
          <p>提醒被处理后会出现在这里。</p>
        </div>
      ) : (
        <div className="activity-list">
          {activities.map((activity) => {
            const Icon = activityIcons[activity.kind];
            return (
              <article key={activity.id}>
                <div className={`activity-icon ${activity.kind}`}>
                  <Icon size={17} />
                </div>
                <div>
                  <strong>{activity.title}</strong>
                  <p>{activity.detail}</p>
                  <span>
                    {formatFullDate(activity.occurredAt)} · {formatTime(activity.occurredAt)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
