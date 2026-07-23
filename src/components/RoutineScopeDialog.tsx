import type { RoutineUpdateScope } from "../types";

interface RoutineScopeDialogProps {
  action: "修改" | "删除" | "移动";
  working: boolean;
  onChoose: (scope: RoutineUpdateScope) => void;
  onCancel: () => void;
}

export function RoutineScopeDialog({
  action,
  working,
  onChoose,
  onCancel,
}: RoutineScopeDialogProps) {
  return (
    <div
      className="scope-dialog-scrim"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && !working && onCancel()}
    >
      <section
        className="scope-dialog liquid-glass"
        role="alertdialog"
        aria-modal="true"
        aria-label={`${action}日常事项的应用范围`}
      >
        <span className="eyebrow">日常计划时间块</span>
        <h3>{action}应用到哪里？</h3>
        <p>绝对时间调整只作用于本次周期；模板会同步标题、时长、颜色和备注。</p>
        <div className="scope-options">
          <button disabled={working} onClick={() => onChoose("cycleOnly")}>
            <strong>仅本次</strong>
            <span>调整当前周期及后续未开始时间块</span>
          </button>
          <button disabled={working} onClick={() => onChoose("cycleAndTemplate")}>
            <strong>本次及以后</strong>
            <span>同时更新模板对应的时间块</span>
          </button>
        </div>
        <button className="secondary-button scope-cancel" disabled={working} onClick={onCancel}>
          取消
        </button>
      </section>
    </div>
  );
}
