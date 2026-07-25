import {
  BellDot,
  CheckCircle2,
  ClockAlert,
  MoveRight,
  Sparkles,
  SkipForward,
  TimerReset,
  Trash2,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { ActivityRecord } from "../types";
import { formatFullDate, formatTime } from "../lib/date";

const activityIcons = {
  understood: BellDot,
  completed: CheckCircle2,
  overdue: ClockAlert,
  deferred: MoveRight,
  snoozed: TimerReset,
  missed: XCircle,
  skipped: SkipForward,
  system: Sparkles,
};

interface ActivityPanelProps {
  activities: ActivityRecord[];
  onDelete: (ids: string[]) => Promise<void>;
  onClear: () => Promise<void>;
}

/** 通知记录页支持筛选、勾选清理和确认后清空全部展示记录。 */
export function ActivityPanel({ activities, onDelete, onClear }: ActivityPanelProps) {
  const [filter, setFilter] = useState<"all" | "completed" | "missed" | "snoozed">("all");
  const [managing, setManaging] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const filteredActivities = useMemo(
    () => activities.filter((activity) => filter === "all" || activity.kind === filter),
    [activities, filter],
  );
  const allFilteredSelected =
    filteredActivities.length > 0 &&
    filteredActivities.every((activity) => selected.has(activity.id));

  /** 切换单条记录的勾选状态。 */
  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** 选择或取消当前筛选结果中的全部记录。 */
  const toggleAllFiltered = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allFilteredSelected) filteredActivities.forEach((activity) => next.delete(activity.id));
      else filteredActivities.forEach((activity) => next.add(activity.id));
      return next;
    });
  };

  /** 清理当前勾选记录并保留其余页面状态。 */
  const deleteSelected = async () => {
    if (!selected.size) return;
    setWorking(true);
    setError("");
    try {
      await onDelete([...selected]);
      setSelected(new Set());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setWorking(false);
    }
  };

  /** 用户二次确认后清空全部通知展示记录。 */
  const clearAll = async () => {
    setWorking(true);
    setError("");
    try {
      await onClear();
      setSelected(new Set());
      setManaging(false);
      setConfirmClear(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="content-page activity-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">通知中心</span>
          <h1>提醒记录</h1>
          <p>每一次了解、顺延与完成都有迹可循。</p>
        </div>
        {activities.length ? (
          <button
            className="secondary-button"
            onClick={() => {
              setManaging((current) => !current);
              setSelected(new Set());
              setError("");
            }}
          >
            {managing ? "完成" : "管理"}
          </button>
        ) : null}
      </header>
      <div className="activity-filters" role="tablist" aria-label="提醒记录筛选">
        {(
          [
            ["all", "全部"],
            ["completed", "完成"],
            ["missed", "错过"],
            ["snoozed", "稍后提醒"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={filter === value}
            className={filter === value ? "active" : ""}
            onClick={() => {
              setFilter(value);
              setSelected(new Set());
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {managing ? (
        <div className="activity-toolbar" aria-label="记录清理工具栏">
          <label className="activity-selection">
            <input type="checkbox" checked={allFilteredSelected} onChange={toggleAllFiltered} />
            全选当前结果
          </label>
          <span>已选择 {selected.size} 项</span>
          <button
            className="secondary-button"
            disabled={!selected.size || working}
            onClick={() => void deleteSelected()}
          >
            <Trash2 size={14} /> 清理选中
          </button>
          <button className="danger-ghost" disabled={working} onClick={() => setConfirmClear(true)}>
            清空全部
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {filteredActivities.length === 0 ? (
        <div className="empty-state">
          <BellDot size={34} />
          <h2>还没有提醒记录</h2>
          <p>提醒被处理后会出现在这里。</p>
        </div>
      ) : (
        <div className={`activity-list ${managing ? "is-managing" : ""}`}>
          {filteredActivities.map((activity) => {
            const Icon = activityIcons[activity.kind];
            return (
              <article key={activity.id} className={selected.has(activity.id) ? "selected" : ""}>
                {managing ? (
                  <label className="activity-checkbox" aria-label={`选择 ${activity.title}`}>
                    <input
                      type="checkbox"
                      checked={selected.has(activity.id)}
                      onChange={() => toggleSelected(activity.id)}
                    />
                  </label>
                ) : null}
                <div className={`activity-icon ${activity.kind}`}>
                  <Icon size={17} />
                </div>
                <div className="activity-copy">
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

      {confirmClear ? (
        <div className="scope-dialog-scrim" role="presentation">
          <section
            className="scope-dialog clear-confirm-dialog liquid-glass"
            role="alertdialog"
            aria-modal="true"
            aria-label="确认清空全部提醒记录"
          >
            <span className="eyebrow">不可撤销</span>
            <h3>清空全部 {activities.length} 条记录？</h3>
            <p>只会清理通知中心的展示记录，不会删除日程、提醒或调度历史。</p>
            <div className="dialog-actions">
              <button
                className="secondary-button"
                disabled={working}
                onClick={() => setConfirmClear(false)}
              >
                取消
              </button>
              <button className="danger-button" disabled={working} onClick={() => void clearAll()}>
                {working ? "清理中…" : "确认清空"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
