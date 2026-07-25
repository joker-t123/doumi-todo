import { Clock3, FileText, Repeat2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
  RepeatPreset,
  RoutineUpdateScope,
  SaveItemInput,
  SaveScheduleOccurrenceInput,
  SaveScheduleSeriesInput,
  ScheduleSeries,
  ScheduleSeriesUpdateScope,
  ScheduledItem,
} from "../types";
import { dateKey, defaultEventTimes, formatFullDate, fromDateAndTime, timeKey } from "../lib/date";
import {
  previewScheduleOccurrences,
  repeatPresetToRule,
  ruleToRepeatPreset,
  validateScheduleSeries,
} from "../lib/scheduleRecurrence";
import { RepeatRulePicker } from "./RepeatRulePicker";
import { RoutineScopeDialog } from "./RoutineScopeDialog";
import { ScheduleSeriesScopeDialog } from "./ScheduleSeriesScopeDialog";
import { useGradientPointer } from "../hooks/useGradientPointer";

const COLORS = ["#ff5b57", "#ff9f0a", "#ffd60a", "#34b27b", "#208bee", "#7c6cf2", "#d36ee8"];

interface EventEditorProps {
  open: boolean;
  date: Date;
  item?: ScheduledItem | null;
  series?: ScheduleSeries | null;
  originalStartAt?: number | null;
  onClose: () => void;
  onSaveItem: (input: SaveItemInput) => Promise<void>;
  onSaveSeries: (input: SaveScheduleSeriesInput) => Promise<void>;
  onSaveSeriesOccurrence: (input: SaveScheduleOccurrenceInput) => Promise<void>;
  onDeleteItem: (id: string, scope?: RoutineUpdateScope) => Promise<void>;
  onDeleteSeriesOccurrence: (
    seriesId: string,
    originalStartAt: number,
    scope: ScheduleSeriesUpdateScope,
    itemId?: string,
  ) => Promise<void>;
}

interface FormState {
  title: string;
  date: string;
  endDate: string;
  start: string;
  end: string;
  notes: string;
  color: string;
  repeat: RepeatPreset;
  weekdays: number[];
  repeatEndDate: string;
}

/** 将实际日程或系列投影恢复为统一表单状态。 */
function makeForm(
  date: Date,
  item?: ScheduledItem | null,
  series?: ScheduleSeries | null,
  originalStartAt?: number | null,
): FormState {
  if (series) {
    const startAt = item?.startAt ?? originalStartAt ?? series.firstStartAt;
    const endAt = item?.endAt ?? startAt + series.durationMinutes * 60_000;
    const repeat = ruleToRepeatPreset(series.repeat);
    return {
      title: item?.title ?? series.title,
      date: dateKey(startAt),
      endDate: dateKey(endAt),
      start: timeKey(startAt),
      end: timeKey(endAt),
      notes: item?.notes ?? series.notes,
      color: item?.color ?? series.color,
      repeat: repeat.preset,
      weekdays: repeat.weekdays,
      repeatEndDate: series.endDate ?? "",
    };
  }
  if (item) {
    return {
      title: item.title,
      date: dateKey(item.startAt),
      endDate: dateKey(item.endAt),
      start: timeKey(item.startAt),
      end: timeKey(item.endAt),
      notes: item.notes,
      color: item.color,
      repeat: "once",
      weekdays: [],
      repeatEndDate: "",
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
    repeat: "once",
    weekdays: [],
    repeatEndDate: "",
  };
}

/** 编辑一次性日程或重复日程系列，并在系列操作前询问作用范围。 */
export function EventEditor({
  open,
  date,
  item,
  series,
  originalStartAt,
  onClose,
  onSaveItem,
  onSaveSeries,
  onSaveSeriesOccurrence,
  onDeleteItem,
  onDeleteSeriesOccurrence,
}: EventEditorProps) {
  const gradientPointer = useGradientPointer<HTMLButtonElement>();
  const [form, setForm] = useState(() => makeForm(date, item, series, originalStartAt));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "routine-save" | "routine-delete" | "series-save" | "series-delete" | null
  >(null);

  useEffect(() => {
    if (open) {
      setForm(makeForm(date, item, series, originalStartAt));
      setError("");
      setPendingAction(null);
    }
  }, [date, item, open, originalStartAt, series]);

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
  const repeatRule = useMemo(
    () => (form.repeat === "once" ? null : repeatPresetToRule(form.repeat, form.weekdays)),
    [form.repeat, form.weekdays],
  );
  const preview = useMemo(
    () =>
      repeatRule
        ? previewScheduleOccurrences(
            {
              ...range,
              repeat: repeatRule,
              endDate: form.repeatEndDate || null,
            },
            Math.max(Date.now(), range.startAt) - 1,
            3,
          )
        : [],
    [form.repeatEndDate, range, repeatRule],
  );

  /** 在提交前统一检查标题、时间与重复规则。 */
  const validate = () => {
    if (!form.title.trim()) return "请输入待办标题";
    if (range.endAt <= range.startAt) return "结束时间需要晚于开始时间";
    if (repeatRule) {
      return validateScheduleSeries({
        ...range,
        repeat: repeatRule,
        endDate: form.repeatEndDate || null,
      });
    }
    return null;
  };

  /** 保存一次性日程、创建系列或按范围修改系列 occurrence。 */
  const save = async (scope?: RoutineUpdateScope | ScheduleSeriesUpdateScope) => {
    const validation = validate();
    if (validation) return setError(validation);
    setSaving(true);
    setError("");
    try {
      if (series && originalStartAt != null) {
        if (!scope || scope === "cycleOnly" || scope === "cycleAndTemplate") {
          throw new Error("请选择重复日程的修改范围");
        }
        await onSaveSeriesOccurrence({
          itemId: item?.id,
          seriesId: series.id,
          originalStartAt,
          title: form.title.trim(),
          ...range,
          notes: form.notes.trim(),
          color: form.color,
          repeat: repeatRule ?? series.repeat,
          endDate: form.repeatEndDate || null,
          scope,
        });
      } else if (repeatRule) {
        await onSaveSeries({
          id: series?.id,
          sourceItemId: item?.id,
          title: form.title.trim(),
          ...range,
          notes: form.notes.trim(),
          color: form.color,
          repeat: repeatRule,
          endDate: form.repeatEndDate || null,
          enabled: true,
        });
      } else {
        await onSaveItem({
          id: item?.id,
          title: form.title.trim(),
          ...range,
          notes: form.notes.trim(),
          color: form.color,
          routineUpdateScope:
            scope === "cycleOnly" || scope === "cycleAndTemplate" ? scope : undefined,
        });
      }
      setPendingAction(null);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setPendingAction(null);
    } finally {
      setSaving(false);
    }
  };

  /** 删除普通日程或按范围删除系列 occurrence。 */
  const remove = async (scope?: RoutineUpdateScope | ScheduleSeriesUpdateScope) => {
    if (!item && !series) return;
    setSaving(true);
    setError("");
    try {
      if (series && originalStartAt != null) {
        if (!scope || scope === "cycleOnly" || scope === "cycleAndTemplate") {
          throw new Error("请选择重复日程的删除范围");
        }
        await onDeleteSeriesOccurrence(series.id, originalStartAt, scope, item?.id);
      } else if (item) {
        await onDeleteItem(
          item.id,
          scope === "cycleOnly" || scope === "cycleAndTemplate" ? scope : undefined,
        );
      }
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
        className="event-editor schedule-editor liquid-glass"
        role="dialog"
        aria-modal="true"
        aria-label={item || series ? "编辑待办" : "新建待办"}
      >
        <header>
          <div>
            <span className="eyebrow">{item || series ? "编辑日程" : "新的日程"}</span>
            <h2>{item || series ? "调整这段时间" : "为未来留出时间"}</h2>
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

          {item?.source === "routine" ? null : (
            <>
              <RepeatRulePicker
                value={form.repeat}
                weekdays={form.weekdays}
                allowOnce={!series}
                onChange={(repeat, weekdays) => setForm({ ...form, repeat, weekdays })}
              />
              {form.repeat !== "once" ? (
                <label className="recurrence-end">
                  <span>重复结束日期（可选）</span>
                  <input
                    type="date"
                    min={form.date}
                    value={form.repeatEndDate}
                    onChange={(event) => setForm({ ...form, repeatEndDate: event.target.value })}
                  />
                </label>
              ) : null}
            </>
          )}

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
                type="button"
                className={form.color === color ? "selected" : ""}
                style={{ backgroundColor: color }}
                aria-label={`选择颜色 ${color}`}
                onClick={() => setForm({ ...form, color })}
              />
            ))}
          </div>
          {preview.length ? (
            <div className="occurrence-preview">
              <div>
                <Repeat2 size={16} />
                <strong>未来 3 次</strong>
              </div>
              <ul>
                {preview.map((timestamp) => (
                  <li key={timestamp}>
                    {formatFullDate(timestamp)} · {timeKey(timestamp)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer>
          {item || series ? (
            <button
              className="danger-ghost"
              disabled={saving}
              onClick={() => {
                if (series) setPendingAction("series-delete");
                else if (item?.source === "routine") setPendingAction("routine-delete");
                else void remove();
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
              className="primary-button gradient-button"
              disabled={saving}
              {...gradientPointer}
              onClick={() => {
                if (series) setPendingAction("series-save");
                else if (item?.source === "routine") setPendingAction("routine-save");
                else void save();
              }}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </footer>
      </section>

      {pendingAction?.startsWith("routine") ? (
        <RoutineScopeDialog
          action={pendingAction === "routine-save" ? "修改" : "删除"}
          working={saving}
          onChoose={(scope) =>
            void (pendingAction === "routine-save" ? save(scope) : remove(scope))
          }
          onCancel={() => setPendingAction(null)}
        />
      ) : null}
      {pendingAction?.startsWith("series") ? (
        <ScheduleSeriesScopeDialog
          action={pendingAction === "series-save" ? "修改" : "删除"}
          working={saving}
          onChoose={(scope) => void (pendingAction === "series-save" ? save(scope) : remove(scope))}
          onCancel={() => setPendingAction(null)}
        />
      ) : null}
    </div>
  );
}
