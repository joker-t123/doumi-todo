import { BellRing, Clock3, FileText, Repeat2, TimerReset, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  PointReminderDefinition,
  PointReminderSchedule,
  PointReminderSoundMode,
  RepeatPreset,
  SavePointReminderInput,
} from "../types";
import { dateKey, formatFullDate, timeKey } from "../lib/date";
import {
  defaultPointReminderMoment,
  previewPointOccurrences,
  validatePointReminder,
} from "../lib/pointReminderSchedule";
import {
  ALL_WEEKDAYS,
  WEEKEND_DAYS,
  WORK_WEEKDAYS,
  presetWeekdays,
} from "../lib/scheduleRecurrence";
import { RepeatRulePicker } from "./RepeatRulePicker";
import { useGradientPointer } from "../hooks/useGradientPointer";

const COLORS = ["#ff5b57", "#ff9f0a", "#ffd60a", "#34b27b", "#208bee", "#7c6cf2", "#d36ee8"];
interface PointReminderEditorProps {
  open: boolean;
  date: Date;
  reminder?: PointReminderDefinition | null;
  onClose: () => void;
  onSave: (input: SavePointReminderInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

interface FormState {
  title: string;
  notes: string;
  color: string;
  enabled: boolean;
  soundMode: PointReminderSoundMode;
  mode: "time" | "interval";
  repeat: RepeatPreset;
  date: string;
  time: string;
  endDate: string;
  windowStart: string;
  windowEnd: string;
  intervalMinutes: number;
  weekdays: number[];
}

/** 根据已保存星期推断最接近的快捷重复选项。 */
function inferRepeatPreset(weekdays: number[]): Exclude<RepeatPreset, "once"> {
  const normalized = [...new Set(weekdays)].sort((a, b) => a - b).join(",");
  if (normalized === [...ALL_WEEKDAYS].sort((a, b) => a - b).join(",")) return "daily";
  if (normalized === [...WORK_WEEKDAYS].join(",")) return "weekdays";
  if (normalized === [...WEEKEND_DAYS].join(",")) return "weekends";
  if (normalized === "0" || normalized === "6") return "single_weekend";
  return "custom";
}

/** 将提醒定义转换成表单状态，编辑与新建共用一套默认值。 */
function makeForm(date: Date, reminder?: PointReminderDefinition | null): FormState {
  if (reminder) {
    const schedule = reminder.schedule;
    if (schedule.kind === "once") {
      const value = new Date(schedule.at);
      return {
        title: reminder.title,
        notes: reminder.notes,
        color: reminder.color,
        enabled: reminder.enabled,
        soundMode: reminder.soundMode,
        mode: "time",
        repeat: "once",
        date: dateKey(value),
        time: timeKey(value),
        endDate: "",
        windowStart: "09:00",
        windowEnd: "21:00",
        intervalMinutes: 120,
        weekdays: [],
      };
    }
    return {
      title: reminder.title,
      notes: reminder.notes,
      color: reminder.color,
      enabled: reminder.enabled,
      soundMode: reminder.soundMode,
      mode: schedule.kind === "interval" ? "interval" : "time",
      repeat:
        schedule.kind === "daily"
          ? "daily"
          : schedule.kind === "weekdays"
            ? inferRepeatPreset(schedule.weekdays)
            : schedule.kind === "weekly" || schedule.kind === "interval"
              ? inferRepeatPreset(schedule.weekdays)
              : "once",
      date: schedule.startDate,
      time: "time" in schedule ? schedule.time : "09:00",
      endDate: schedule.endDate ?? "",
      windowStart: schedule.kind === "interval" ? schedule.windowStart : "09:00",
      windowEnd: schedule.kind === "interval" ? schedule.windowEnd : "21:00",
      intervalMinutes: schedule.kind === "interval" ? schedule.intervalMinutes : 120,
      weekdays: "weekdays" in schedule ? schedule.weekdays : [1, 2, 3, 4, 5],
    };
  }
  const moment = defaultPointReminderMoment(date);
  return {
    title: "",
    notes: "",
    color: COLORS[4],
    enabled: true,
    soundMode: "inherit",
    mode: "time",
    repeat: "once",
    date: moment.date,
    time: moment.time,
    endDate: "",
    windowStart: "09:00",
    windowEnd: "21:00",
    intervalMinutes: 120,
    weekdays: [],
  };
}

/** 编辑时间点提醒的表单与下一次触发预览。 */
export function PointReminderEditor({
  open,
  date,
  reminder,
  onClose,
  onSave,
  onDelete,
}: PointReminderEditorProps) {
  const gradientPointer = useGradientPointer<HTMLButtonElement>();
  const modeGradientPointer = useGradientPointer<HTMLButtonElement>();
  const modeButtonRefs = useRef<Record<FormState["mode"], HTMLButtonElement | null>>({
    time: null,
    interval: null,
  });
  const [form, setForm] = useState(() => makeForm(date, reminder));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(makeForm(date, reminder));
      setError("");
    }
  }, [date, open, reminder]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open, saving]);

  const schedule = useMemo<PointReminderSchedule>(() => {
    if (form.mode === "time" && form.repeat === "once") {
      return { kind: "once", at: new Date(`${form.date}T${form.time}:00`).getTime() };
    }
    if (form.mode === "time" && form.repeat === "daily") {
      return {
        kind: "daily",
        startDate: form.date,
        time: form.time,
        endDate: form.endDate || null,
      };
    }
    if (form.mode === "interval") {
      return {
        kind: "interval",
        startDate: form.date,
        windowStart: form.windowStart,
        windowEnd: form.windowEnd,
        intervalMinutes: form.intervalMinutes,
        weekdays:
          form.repeat === "custom" || form.repeat === "single_weekend"
            ? form.weekdays
            : presetWeekdays(form.repeat === "once" ? "daily" : form.repeat),
        endDate: form.endDate || null,
      };
    }
    return {
      kind: form.repeat === "weekdays" ? "weekdays" : "weekly",
      startDate: form.date,
      time: form.time,
      weekdays:
        form.repeat === "custom" || form.repeat === "single_weekend"
          ? form.weekdays
          : presetWeekdays(form.repeat === "once" ? "daily" : form.repeat),
      endDate: form.endDate || null,
    };
  }, [form]);

  const input = useMemo<SavePointReminderInput>(
    () => ({
      id: reminder?.id,
      title: form.title,
      notes: form.notes,
      color: form.color,
      enabled: form.enabled,
      soundMode: form.soundMode,
      schedule,
    }),
    [form, reminder?.id, schedule],
  );
  const preview = useMemo(() => previewPointOccurrences(schedule, Date.now(), 3), [schedule]);

  /** 切换提醒模式，并为间隔提醒补齐默认的每日星期规则。 */
  const selectMode = (mode: FormState["mode"]) => {
    setForm((current) => ({
      ...current,
      mode,
      repeat: mode === "interval" && current.repeat === "once" ? "daily" : current.repeat,
      weekdays:
        mode === "interval" && current.repeat === "once"
          ? presetWeekdays("daily")
          : current.weekdays,
    }));
  };

  /** 使用左右方向键在两个提醒模式之间移动焦点并同步选择。 */
  const handleModeKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentMode: FormState["mode"],
  ) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const nextMode =
      event.key === "ArrowLeft" || event.key === "Home"
        ? "time"
        : event.key === "ArrowRight" || event.key === "End"
          ? "interval"
          : currentMode;
    selectMode(nextMode);
    modeButtonRefs.current[nextMode]?.focus();
  };

  const save = async () => {
    const validation = validatePointReminder(input);
    if (validation) {
      setError(validation);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(input);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;
  return (
    <div
      className="editor-scrim"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && !saving && onClose()}
    >
      <section className="point-reminder-editor liquid-glass" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="eyebrow">{reminder ? "编辑提醒" : "新的时间点提醒"}</span>
            <h2>{reminder ? "调整触发方式" : "让重要的事在对的时刻出现"}</h2>
          </div>
          <button className="round-icon" aria-label="关闭" disabled={saving} onClick={onClose}>
            <X size={17} />
          </button>
        </header>

        <div className="editor-body point-reminder-body">
          <label className="title-field">
            <span className="visually-hidden">提醒标题</span>
            <input
              autoFocus
              value={form.title}
              maxLength={80}
              placeholder="例如：喝水、服药、站起来休息"
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>
          <label className="point-notes-field">
            <span className="point-notes-heading">
              <span>
                <FileText size={16} aria-hidden="true" />
                <strong>备注</strong>
              </span>
              <small>可选</small>
            </span>
            <textarea
              aria-label="备注"
              value={form.notes}
              rows={2}
              placeholder="给当下的自己一句提示"
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
            />
          </label>

          <div className="reminder-mode-picker" role="radiogroup" aria-label="提醒模式">
            <button
              ref={(element) => {
                modeButtonRefs.current.time = element;
              }}
              type="button"
              role="radio"
              aria-label="固定时刻"
              aria-checked={form.mode === "time"}
              tabIndex={form.mode === "time" ? 0 : -1}
              className={form.mode === "time" ? "selected" : ""}
              {...modeGradientPointer}
              onClick={() => selectMode("time")}
              onKeyDown={(event) => handleModeKeyDown(event, "time")}
            >
              <span className="reminder-mode-icon">
                <Clock3 size={17} aria-hidden="true" />
              </span>
              <span>
                <strong>固定时刻</strong>
                <small>在指定时间提醒</small>
              </span>
            </button>
            <button
              ref={(element) => {
                modeButtonRefs.current.interval = element;
              }}
              type="button"
              role="radio"
              aria-label="时间段内按间隔"
              aria-checked={form.mode === "interval"}
              tabIndex={form.mode === "interval" ? 0 : -1}
              className={form.mode === "interval" ? "selected" : ""}
              {...modeGradientPointer}
              onClick={() => selectMode("interval")}
              onKeyDown={(event) => handleModeKeyDown(event, "interval")}
            >
              <span className="reminder-mode-icon">
                <TimerReset size={17} aria-hidden="true" />
              </span>
              <span>
                <strong>时间段内按间隔</strong>
                <small>在时间窗口内循环</small>
              </span>
            </button>
          </div>
          <RepeatRulePicker
            value={form.repeat}
            weekdays={form.weekdays}
            allowOnce={form.mode === "time"}
            onChange={(repeat, weekdays) => setForm({ ...form, repeat, weekdays })}
          />

          <div className="point-form-grid">
            <label>
              <span>{form.repeat === "once" ? "日期" : "开始日期"}</span>
              <input
                type="date"
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
              />
            </label>
            {form.mode !== "interval" ? (
              <label>
                <span>时间</span>
                <input
                  type="time"
                  value={form.time}
                  onChange={(event) => setForm({ ...form, time: event.target.value })}
                />
              </label>
            ) : (
              <>
                <label>
                  <span>窗口开始</span>
                  <input
                    type="time"
                    value={form.windowStart}
                    onChange={(event) => setForm({ ...form, windowStart: event.target.value })}
                  />
                </label>
                <label>
                  <span>窗口结束</span>
                  <input
                    type="time"
                    value={form.windowEnd}
                    onChange={(event) => setForm({ ...form, windowEnd: event.target.value })}
                  />
                </label>
                <label>
                  <span>间隔（分钟）</span>
                  <input
                    type="number"
                    min="5"
                    max="720"
                    step="5"
                    value={form.intervalMinutes}
                    onChange={(event) =>
                      setForm({ ...form, intervalMinutes: Number(event.target.value) })
                    }
                  />
                </label>
              </>
            )}
            {form.repeat !== "once" ? (
              <label>
                <span>结束日期（可选）</span>
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(event) => setForm({ ...form, endDate: event.target.value })}
                />
              </label>
            ) : null}
          </div>

          <div className="point-reminder-options">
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
            <label className="sound-select">
              <span>声音</span>
              <select
                value={form.soundMode}
                onChange={(event) =>
                  setForm({ ...form, soundMode: event.target.value as PointReminderSoundMode })
                }
              >
                <option value="inherit">跟随全局</option>
                <option value="on">始终开启</option>
                <option value="off">单条关闭</option>
              </select>
            </label>
          </div>

          <div className="point-preview">
            <div>
              <Repeat2 size={16} />
              <strong>下一次提醒</strong>
            </div>
            {preview.length ? (
              <ul>
                {preview.map((timestamp) => (
                  <li key={timestamp}>
                    {formatFullDate(timestamp)} · {timeKey(timestamp)}
                  </li>
                ))}
              </ul>
            ) : (
              <p>填写完整规则后显示未来触发时间</p>
            )}
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer>
          {reminder ? (
            <button
              className="danger-ghost"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onDelete(reminder.id);
                  onClose();
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Trash2 size={15} /> 归档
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
              onClick={() => void save()}
            >
              <BellRing size={15} /> {saving ? "保存中…" : "保存提醒"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
