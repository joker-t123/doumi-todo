import { CalendarRange, GripVertical, Play, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  AnchorMode,
  RoutineBlock,
  RoutineCycle,
  RoutineStartResult,
  RoutineTemplate,
  SaveRoutineTemplateInput,
} from "../types";
import {
  WEEKDAY_LONG_LABELS,
  dateKey,
  durationLabel,
  formatShortDate,
  formatTimeRange,
} from "../lib/date";
import { formatTemplateStart } from "../lib/api";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const COLORS = ["#ff5b57", "#ff9f0a", "#34b27b", "#208bee", "#7c6cf2"];

interface RoutinePanelProps {
  templates: RoutineTemplate[];
  cycles: RoutineCycle[];
  onSave: (input: SaveRoutineTemplateInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onStart: (id: string) => Promise<RoutineStartResult>;
  onOpenCycle: (cycle: RoutineCycle) => void;
}

function emptyBlock(position: number): RoutineBlock {
  return {
    id: `draft-${Date.now()}-${position}`,
    title: "",
    durationMinutes: 60,
    position,
    color: COLORS[position % COLORS.length],
    notes: "",
  };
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
  onSave,
  onDelete,
  onStart,
  onOpenCycle,
}: RoutinePanelProps) {
  const [editing, setEditing] = useState<RoutineTemplate | "new" | null>(null);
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
        <button className="primary-button" onClick={() => setEditing("new")}>
          <Plus size={16} />
          新建模板
        </button>
      </header>

      {templates.length === 0 ? (
        <div className="empty-state">
          <CalendarRange size={34} />
          <h2>创建第一套日常计划</h2>
          <p>它会在开机、固定时间或你手动开始时运行。</p>
          <button className="primary-button" onClick={() => setEditing("new")}>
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
            const startLabel = liveCycle ? "查看今日计划" : latestToday ? "再次开始" : "立即开始";
            return (
              <article key={template.id} className="routine-card">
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
                    </p>
                  </div>
                  <span className={template.enabled ? "enabled" : "disabled"}>
                    {template.enabled ? "已启用" : "未启用"}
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
                  <button className="secondary-button" onClick={() => setEditing(template)}>
                    编辑
                  </button>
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

      {editing ? (
        <RoutineEditor
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            await onSave(input);
            setEditing(null);
          }}
          onDelete={onDelete}
        />
      ) : null}
    </section>
  );
}

function RoutineEditor({
  template,
  onClose,
  onSave,
  onDelete,
}: {
  template: RoutineTemplate | null;
  onClose: () => void;
  onSave: (input: SaveRoutineTemplateInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [weekdays, setWeekdays] = useState(template?.weekdays ?? [1, 2, 3, 4, 5]);
  const [anchorMode, setAnchorMode] = useState<AnchorMode>(
    template?.anchorMode ?? "first_available",
  );
  const [fixedStart, setFixedStart] = useState(template?.fixedStart ?? "09:00");
  const [enabled, setEnabled] = useState(template?.enabled ?? true);
  const [blocks, setBlocks] = useState<RoutineBlock[]>(
    template?.blocks ?? [emptyBlock(0), emptyBlock(1)],
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose]);

  return (
    <div
      className="editor-scrim"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="routine-editor liquid-glass" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="eyebrow">{template ? "编辑模板" : "新模板"}</span>
            <h2>设计一天的节奏</h2>
          </div>
          <button className="round-icon" aria-label="关闭" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="routine-editor-scroll">
          <label className="routine-name">
            <span>模板名称</span>
            <input
              autoFocus
              value={name}
              placeholder="例如：专注工作日"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <fieldset>
            <legend>适用星期</legend>
            <div className="day-picker">
              {DAY_ORDER.map((day) => (
                <button
                  key={day}
                  className={weekdays.includes(day) ? "selected" : ""}
                  onClick={() =>
                    setWeekdays(
                      weekdays.includes(day)
                        ? weekdays.filter((value) => value !== day)
                        : [...weekdays, day],
                    )
                  }
                >
                  {WEEKDAY_LONG_LABELS[day].slice(1)}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>开始方式</legend>
            <div className="anchor-options">
              {(["first_available", "fixed", "manual"] as AnchorMode[]).map((mode) => (
                <button
                  key={mode}
                  className={anchorMode === mode ? "selected" : ""}
                  onClick={() => setAnchorMode(mode)}
                >
                  <strong>
                    {mode === "first_available"
                      ? "首次可用"
                      : mode === "fixed"
                        ? "固定时间"
                        : "手动开始"}
                  </strong>
                  <span>
                    {mode === "first_available"
                      ? "开机、唤醒或解锁"
                      : mode === "fixed"
                        ? "错过后从可用时刻开始"
                        : "由你决定何时开始"}
                  </span>
                </button>
              ))}
            </div>
            {anchorMode === "fixed" ? (
              <input
                className="fixed-time"
                type="time"
                value={fixedStart}
                onChange={(event) => setFixedStart(event.target.value)}
              />
            ) : null}
          </fieldset>
          <fieldset>
            <legend>时间块</legend>
            <div className="block-editor-list">
              {blocks.map((block, index) => (
                <div key={block.id} className="block-editor-row">
                  <GripVertical size={16} />
                  <input
                    className="block-color"
                    type="color"
                    value={block.color}
                    onChange={(event) =>
                      setBlocks(
                        blocks.map((entry) =>
                          entry.id === block.id ? { ...entry, color: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                  <input
                    className="block-title"
                    value={block.title}
                    placeholder={`时间块 ${index + 1}`}
                    onChange={(event) =>
                      setBlocks(
                        blocks.map((entry) =>
                          entry.id === block.id ? { ...entry, title: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                  <input
                    className="block-duration"
                    type="number"
                    min="10"
                    max="720"
                    step="10"
                    value={block.durationMinutes}
                    onChange={(event) =>
                      setBlocks(
                        blocks.map((entry) =>
                          entry.id === block.id
                            ? { ...entry, durationMinutes: Number(event.target.value) }
                            : entry,
                        ),
                      )
                    }
                  />
                  <span>分钟</span>
                  <button
                    aria-label="删除时间块"
                    disabled={blocks.length === 1}
                    onClick={() => setBlocks(blocks.filter((entry) => entry.id !== block.id))}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
            <button
              className="add-block"
              onClick={() => setBlocks([...blocks, emptyBlock(blocks.length)])}
            >
              <Plus size={15} />
              添加时间块
            </button>
          </fieldset>
          <label className="enable-template">
            <div>
              <strong>启用模板</strong>
              <span>同一星期只能启用一套模板</span>
            </div>
            <button
              className={`toggle ${enabled ? "on" : ""}`}
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled(!enabled)}
            >
              <span />
            </button>
          </label>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <footer>
          {template ? (
            <button
              className="danger-ghost"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                setError("");
                try {
                  await onDelete(template.id);
                  onClose();
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Trash2 size={15} />
              删除模板
            </button>
          ) : (
            <span />
          )}
          <div>
            <button className="secondary-button" onClick={onClose}>
              取消
            </button>
            <button
              className="primary-button"
              disabled={saving}
              onClick={async () => {
                if (!name.trim()) return setError("请输入模板名称");
                if (!weekdays.length) return setError("至少选择一天");
                if (blocks.some((block) => !block.title.trim() || block.durationMinutes < 10))
                  return setError("请完善时间块名称和时长");
                setSaving(true);
                try {
                  await onSave({
                    id: template?.id,
                    name: name.trim(),
                    weekdays,
                    anchorMode,
                    fixedStart: anchorMode === "fixed" ? fixedStart : null,
                    enabled,
                    blocks: blocks.map((block, position) => ({
                      ...block,
                      id: block.id.startsWith("draft-") ? undefined : block.id,
                      position,
                    })),
                  });
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? "保存中…" : "保存模板"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
