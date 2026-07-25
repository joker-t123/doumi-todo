import { CalendarRange, Play, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import type { RoutineCycle, RoutineStartResult, RoutineTemplate } from "../types";
import {
  WEEKDAY_LONG_LABELS,
  dateKey,
  durationLabel,
  formatShortDate,
  formatTimeRange,
} from "../lib/date";
import { formatTemplateStart } from "../lib/api";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

interface RoutinePanelProps {
  templates: RoutineTemplate[];
  cycles: RoutineCycle[];
  onCreate: () => void;
  onEdit: (template: RoutineTemplate) => void;
  onStart: (id: string) => Promise<RoutineStartResult>;
  onOpenCycle: (cycle: RoutineCycle) => void;
}

const STATUS_LABELS: Record<RoutineCycle["status"], string> = {
  queued: "排队中",
  active: "进行中",
  finished: "已结束",
  cancelled: "已取消",
};

function cycleTimeLabel(cycle: RoutineCycle): string {
  const range = formatTimeRange(cycle.anchorAt, cycle.endAt);
  return dateKey(cycle.anchorAt) === dateKey(cycle.endAt)
    ? range
    : `${formatShortDate(cycle.anchorAt)} ${range.split(" – ")[0]} – ${formatShortDate(cycle.endAt)} ${range.split(" – ")[1]}`;
}

export function RoutinePanel({
  templates,
  cycles,
  onCreate,
  onEdit,
  onStart,
  onOpenCycle,
}: RoutinePanelProps) {
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const today = dateKey(new Date());

  return (
    <section className="content-page routines-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">按你的可用时间开始</span>
          <h1>日常计划</h1>
          <p>用时长而不是死板的钟点，安排每天真正做得到的事。</p>
        </div>
        <button className="primary-button" onClick={onCreate}>
          <Plus size={16} />
          新建计划
        </button>
      </header>

      {templates.length === 0 ? (
        <div className="empty-state">
          <CalendarRange size={34} />
          <h2>创建第一套日常计划</h2>
          <p>它会在开机、固定时间或你手动开始时运行。</p>
          <button className="primary-button" onClick={onCreate}>
            开始创建
          </button>
        </div>
      ) : (
        <div className="routine-grid">
          {templates.map((template) => {
            const templateCycles = cycles
              .filter((cycle) => cycle.templateId === template.id)
              .sort((a, b) => b.anchorAt - a.anchorAt);
            const liveCycle = templateCycles.find((cycle) =>
              ["active", "queued"].includes(cycle.status),
            );
            const latestToday = templateCycles.find((cycle) => cycle.serviceDate === today);
            const displayedCycle = liveCycle ?? latestToday;
            const isStarting = startingId === template.id;
            const isManual = template.anchorMode === "manual";
            const isExpired = Boolean(template.endDate && template.endDate < today);
            const startLabel = liveCycle ? "查看今日计划" : latestToday ? "再次开始" : "立即开始";
            const showPrimaryAction = Boolean(liveCycle) || (isManual && !isExpired);
            return (
              <article
                key={template.id}
                className={`routine-card ${isExpired ? "is-expired" : ""}`}
              >
                <header>
                  <div className="routine-symbol">
                    <Sparkles size={18} />
                  </div>
                  <div>
                    <h2>{template.name}</h2>
                    <p>
                      {formatTemplateStart(template)} ·{" "}
                      {durationLabel(
                        template.blocks.reduce((sum, block) => sum + block.durationMinutes, 0),
                      )}
                      {template.endDate ? ` · 至 ${template.endDate.replaceAll("-", "/")}` : ""}
                    </p>
                  </div>
                  <span
                    className={isExpired ? "expired" : template.enabled ? "enabled" : "disabled"}
                  >
                    {isExpired ? "已结束" : template.enabled ? "已启用" : "未启用"}
                  </span>
                </header>
                <div className="weekday-chips">
                  {DAY_ORDER.filter((day) => template.weekdays.includes(day)).map((day) => (
                    <span key={day}>{WEEKDAY_LONG_LABELS[day]}</span>
                  ))}
                </div>
                <div className="routine-block-preview">
                  {template.blocks.map((block) => (
                    <div key={block.id}>
                      <i style={{ background: block.color }} />
                      <strong>{block.title}</strong>
                      <span>{durationLabel(block.durationMinutes)}</span>
                    </div>
                  ))}
                </div>
                {displayedCycle ? (
                  <div className="routine-cycle-summary">
                    <span className={`cycle-status status-${displayedCycle.status}`}>
                      {STATUS_LABELS[displayedCycle.status]}
                    </span>
                    <span>{cycleTimeLabel(displayedCycle)}</span>
                    <span>{displayedCycle.itemCount} 个事项</span>
                  </div>
                ) : null}
                <footer>
                  <button className="secondary-button" onClick={() => onEdit(template)}>
                    编辑
                  </button>
                  {showPrimaryAction ? (
                    <button
                      className="primary-button"
                      disabled={isStarting}
                      onClick={() => {
                        setError("");
                        if (liveCycle) {
                          onOpenCycle(liveCycle);
                          return;
                        }
                        setStartingId(template.id);
                        void onStart(template.id)
                          .catch((reason) =>
                            setError(
                              `启动失败：${reason instanceof Error ? reason.message : String(reason)}`,
                            ),
                          )
                          .finally(() => setStartingId(null));
                      }}
                    >
                      <Play size={14} fill="currentColor" />
                      {isStarting ? "启动中…" : startLabel}
                    </button>
                  ) : null}
                </footer>
              </article>
            );
          })}
        </div>
      )}
      {error ? (
        <div className="panel-error liquid-bar" role="alert">
          {error}
        </div>
      ) : null}
    </section>
  );
}
