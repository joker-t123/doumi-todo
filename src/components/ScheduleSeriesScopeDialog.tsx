import { useState } from "react";
import type { ScheduleSeriesUpdateScope } from "../types";

interface ScheduleSeriesScopeDialogProps {
  action: "修改" | "删除";
  working: boolean;
  onChoose: (scope: ScheduleSeriesUpdateScope) => void;
  onCancel: () => void;
}

/** 在编辑重复日程 occurrence 时明确选择变更影响范围。 */
export function ScheduleSeriesScopeDialog({
  action,
  working,
  onChoose,
  onCancel,
}: ScheduleSeriesScopeDialogProps) {
  const [selected, setSelected] = useState<ScheduleSeriesUpdateScope | null>(null);
  const options: Array<[ScheduleSeriesUpdateScope, string, string]> = [
    ["onlyThis", "仅本次", "只调整当前日期的这一项"],
    ["thisAndFuture", "本次及以后", "从当前日期起应用新的安排"],
    ["entireSeries", "整个系列", "应用到这个重复日程的所有未来日期"],
  ];

  return (
    <div
      className="scope-dialog-scrim"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && !working && onCancel()}
    >
      <section
        className="scope-dialog series-scope-dialog liquid-glass"
        role="alertdialog"
        aria-modal="true"
        aria-label={`${action}重复日程的应用范围`}
      >
        <span className="eyebrow">重复日程</span>
        <h3>{action}应用到哪里？</h3>
        <p>已经完成或错过的历史记录不会受到影响。</p>
        <div className="series-scope-options" role="radiogroup" aria-label="应用范围">
          {options.map(([scope, label, description]) => (
            <button
              key={scope}
              type="button"
              role="radio"
              aria-checked={selected === scope}
              className={
                selected === scope ? "series-scope-option selected" : "series-scope-option"
              }
              disabled={working}
              onClick={() => setSelected(scope)}
            >
              <span className="scope-radio" aria-hidden="true" />
              <span className="scope-option-copy">
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
            </button>
          ))}
        </div>
        <footer className="scope-dialog-actions">
          <button className="secondary-button" disabled={working} onClick={onCancel}>
            取消
          </button>
          <button
            className={action === "删除" ? "danger-button" : "primary-button"}
            disabled={working || !selected}
            onClick={() => selected && onChoose(selected)}
          >
            {working ? "处理中…" : `确认${action}`}
          </button>
        </footer>
      </section>
    </div>
  );
}
