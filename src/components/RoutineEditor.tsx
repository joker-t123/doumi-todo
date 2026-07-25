import { GripVertical, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { AnchorMode, RoutineBlock, RoutineTemplate, SaveRoutineTemplateInput } from "../types";
import { addDays, dateKey, WEEKDAY_LONG_LABELS } from "../lib/date";
import { DateWheelPicker } from "./DateWheelPicker";
import { TimeWheelPicker } from "./TimeWheelPicker";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const COLORS = ["#ff5b57", "#ff9f0a", "#34b27b", "#208bee", "#7c6cf2"];

interface RoutineEditorProps {
  template: RoutineTemplate | null;
  onClose: () => void;
  onSave: (input: SaveRoutineTemplateInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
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

export function RoutineEditor({ template, onClose, onSave, onDelete }: RoutineEditorProps) {
  const today = dateKey(new Date());
  const originalEndDate = template?.endDate ?? "";
  const [name, setName] = useState(template?.name ?? "");
  const [weekdays, setWeekdays] = useState(template?.weekdays ?? [1, 2, 3, 4, 5]);
  const [anchorMode, setAnchorMode] = useState<AnchorMode>(
    template?.anchorMode ?? "first_available",
  );
  const [fixedStart, setFixedStart] = useState(template?.fixedStart ?? "09:00");
  const [hasEndDate, setHasEndDate] = useState(Boolean(originalEndDate));
  const [endDate, setEndDate] = useState(originalEndDate || dateKey(addDays(new Date(), 30)));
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

  const save = async () => {
    if (!name.trim()) return setError("请输入模板名称");
    if (!weekdays.length) return setError("至少选择一天");
    if (blocks.some((block) => !block.title.trim() || block.durationMinutes < 10)) {
      return setError("请完善时间块名称和时长");
    }
    if (hasEndDate && !endDate) return setError("请选择结束日期");
    if (hasEndDate && endDate < today && endDate !== originalEndDate) {
      return setError("结束日期不能早于今天");
    }

    setSaving(true);
    setError("");
    try {
      await onSave({
        id: template?.id,
        name: name.trim(),
        weekdays,
        anchorMode,
        fixedStart: anchorMode === "fixed" ? fixedStart : null,
        endDate: hasEndDate ? endDate : null,
        enabled,
        blocks: blocks.map((block, position) => ({
          ...block,
          id: block.id.startsWith("draft-") ? undefined : block.id,
          position,
        })),
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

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
          <button type="button" className="round-icon" aria-label="关闭" onClick={onClose}>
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
                  type="button"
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
                  type="button"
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
              <div className="routine-fixed-time-row">
                <span>固定开始时间</span>
                <TimeWheelPicker label="固定开始时间" value={fixedStart} onChange={setFixedStart} />
              </div>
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
                    aria-label={`时间块 ${index + 1} 颜色`}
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
                    aria-label={`时间块 ${index + 1} 时长`}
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
                    type="button"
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
              type="button"
              className="add-block"
              onClick={() => setBlocks([...blocks, emptyBlock(blocks.length)])}
            >
              <Plus size={15} />
              添加时间块
            </button>
          </fieldset>
          <div className="routine-setting-row routine-end-setting">
            <div>
              <strong>设置结束日期</strong>
              <span>{hasEndDate ? "结束日期当天仍会执行" : "计划持续进行"}</span>
            </div>
            <button
              type="button"
              className={`toggle ${hasEndDate ? "on" : ""}`}
              role="switch"
              aria-label="设置结束日期"
              aria-checked={hasEndDate}
              onClick={() => setHasEndDate((current) => !current)}
            >
              <span />
            </button>
          </div>
          {hasEndDate ? (
            <div className="routine-end-date-row">
              <span>结束日期</span>
              <DateWheelPicker
                label="计划结束日期"
                value={endDate}
                min={originalEndDate && originalEndDate < today ? originalEndDate : today}
                onChange={setEndDate}
              />
            </div>
          ) : null}
          <div className="routine-setting-row enable-template">
            <div>
              <strong>启用模板</strong>
              <span>同一星期只能启用一套模板</span>
            </div>
            <button
              type="button"
              className={`toggle ${enabled ? "on" : ""}`}
              role="switch"
              aria-label="启用模板"
              aria-checked={enabled}
              onClick={() => setEnabled(!enabled)}
            >
              <span />
            </button>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer>
          {template ? (
            <button
              type="button"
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
            <button type="button" className="secondary-button" onClick={onClose}>
              取消
            </button>
            <button type="button" className="primary-button" disabled={saving} onClick={save}>
              {saving ? "保存中…" : "保存模板"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
