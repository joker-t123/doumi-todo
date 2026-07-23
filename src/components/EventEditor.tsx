import { Clock3, FileText, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { RoutineUpdateScope, SaveItemInput, ScheduledItem } from "../types";
import { dateKey, defaultEventTimes, fromDateAndTime, timeKey } from "../lib/date";
import { RoutineScopeDialog } from "./RoutineScopeDialog";

const COLORS = ["#ff5b57", "#ff9f0a", "#ffd60a", "#34b27b", "#208bee", "#7c6cf2", "#d36ee8"];

interface EventEditorProps {
  open: boolean;
  date: Date;
  item?: ScheduledItem | null;
  onClose: () => void;
  onSave: (input: SaveItemInput) => Promise<void>;
  onDelete: (id: string, scope?: RoutineUpdateScope) => Promise<void>;
}

interface FormState {
  title: string;
  date: string;
  endDate: string;
  start: string;
  end: string;
  notes: string;
  color: string;
}

function makeForm(date: Date, item?: ScheduledItem | null): FormState {
  if (item) {
    return {
      title: item.title,
      date: dateKey(item.startAt),
      endDate: dateKey(item.endAt),
      start: timeKey(item.startAt),
      end: timeKey(item.endAt),
      notes: item.notes,
      color: item.color,
    };
  }
  const times = defaultEventTimes(date);
  return {
    title: "",
    date: dateKey(date),
    endDate: dateKey(times.endAt),
    start: timeKey(times.startAt),
    end: timeKey(times.endAt),
    notes: "",
    color: COLORS[4],
  };
}

export function EventEditor({ open, date, item, onClose, onSave, onDelete }: EventEditorProps) {
  const [form, setForm] = useState(() => makeForm(date, item));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<"save" | "delete" | null>(null);

  useEffect(() => {
    if (open) {
      setForm(makeForm(date, item));
      setError("");
      setPendingAction(null);
    }
  }, [date, item, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saving) return;
      if (pendingAction) setPendingAction(null);
      else onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open, pendingAction, saving]);

  const range = useMemo(
    () => ({
      startAt: fromDateAndTime(form.date, form.start),
      endAt: fromDateAndTime(form.endDate, form.end),
    }),
    [form.date, form.end, form.endDate, form.start],
  );

  const save = async (scope?: RoutineUpdateScope) => {
    if (!form.title.trim()) return setError("请输入待办标题");
    if (range.endAt <= range.startAt) return setError("结束时间需要晚于开始时间");
    setSaving(true);
    setError("");
    try {
      await onSave({
        id: item?.id,
        title: form.title.trim(),
        startAt: range.startAt,
        endAt: range.endAt,
        notes: form.notes.trim(),
        color: form.color,
        routineUpdateScope: scope,
      });
      setPendingAction(null);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setPendingAction(null);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (scope?: RoutineUpdateScope) => {
    if (!item) return;
    setSaving(true);
    setError("");
    try {
      await onDelete(item.id, scope);
      setPendingAction(null);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setPendingAction(null);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="editor-scrim"
      role="presentation"
      onMouseDown={(event) =>
        event.target === event.currentTarget && !pendingAction && !saving && onClose()
      }
    >
      <section
        className="event-editor liquid-glass"
        role="dialog"
        aria-modal="true"
        aria-label={item ? "编辑待办" : "新建待办"}
      >
        <header>
          <div>
            <span className="eyebrow">{item ? "编辑日程" : "新的日程"}</span>
            <h2>{item ? "调整这段时间" : "为未来留出时间"}</h2>
          </div>
          <button className="round-icon" aria-label="关闭" disabled={saving} onClick={onClose}>
            <X size={17} />
          </button>
        </header>

        <div className="editor-body">
          <label className="title-field">
            <span className="visually-hidden">标题</span>
            <input
              autoFocus
              value={form.title}
              placeholder="准备做什么？"
              maxLength={80}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>

          <div className="editor-row range-row">
            <Clock3 size={17} />
            <div className="range-fields">
              <label>
                <span>开始</span>
                <span className="date-time-inputs">
                  <input
                    type="date"
                    aria-label="开始日期"
                    value={form.date}
                    onChange={(event) => setForm({ ...form, date: event.target.value })}
                  />
                  <input
                    type="time"
                    aria-label="开始时间"
                    step="900"
                    value={form.start}
                    onChange={(event) => setForm({ ...form, start: event.target.value })}
                  />
                </span>
              </label>
              <label>
                <span>结束</span>
                <span className="date-time-inputs">
                  <input
                    type="date"
                    aria-label="结束日期"
                    value={form.endDate}
                    onChange={(event) => setForm({ ...form, endDate: event.target.value })}
                  />
                  <input
                    type="time"
                    aria-label="结束时间"
                    step="900"
                    value={form.end}
                    onChange={(event) => setForm({ ...form, end: event.target.value })}
                  />
                </span>
              </label>
            </div>
          </div>
          <div className="editor-row notes-row">
            <FileText size={17} />
            <label>
              <span>备注</span>
              <textarea
                value={form.notes}
                placeholder="添加一点上下文（可选）"
                rows={3}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
            </label>
          </div>
          <div className="color-picker" aria-label="颜色">
            {COLORS.map((color) => (
              <button
                key={color}
                className={form.color === color ? "selected" : ""}
                style={{ backgroundColor: color }}
                aria-label={`选择颜色 ${color}`}
                onClick={() => setForm({ ...form, color })}
              />
            ))}
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </div>

        <footer>
          {item ? (
            <button
              className="danger-ghost"
              disabled={saving}
              onClick={async () => {
                if (item.source === "routine") setPendingAction("delete");
                else await remove();
              }}
            >
              <Trash2 size={15} />
              删除
            </button>
          ) : (
            <span />
          )}
          <div>
            <button className="secondary-button" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button
              className="primary-button"
              disabled={saving}
              onClick={() => {
                if (item?.source === "routine") setPendingAction("save");
                else void save();
              }}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </footer>
      </section>
      {pendingAction ? (
        <RoutineScopeDialog
          action={pendingAction === "save" ? "修改" : "删除"}
          working={saving}
          onChoose={(scope) => void (pendingAction === "save" ? save(scope) : remove(scope))}
          onCancel={() => setPendingAction(null)}
        />
      ) : null}
    </div>
  );
}
