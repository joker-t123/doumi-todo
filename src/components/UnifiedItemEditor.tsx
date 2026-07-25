import { ChevronDown, Clock3, FileText, MoreHorizontal, Timer, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
  PointReminderDefinition,
  PointReminderSchedule,
  PointReminderSoundMode,
  RoutineUpdateScope,
  SaveItemInput,
  SavePointReminderInput,
  SaveScheduleOccurrenceInput,
  SaveScheduleSeriesInput,
  ScheduleRepeatRule,
  ScheduleSeries,
  ScheduleSeriesUpdateScope,
  ScheduledItem,
} from "../types";
import { dateKey, fromDateAndTime, timeKey } from "../lib/date";
import { defaultPointReminderMoment, validatePointReminder } from "../lib/pointReminderSchedule";
import { validateScheduleSeries } from "../lib/scheduleRecurrence";
import { RoutineScopeDialog } from "./RoutineScopeDialog";
import { ScheduleSeriesScopeDialog } from "./ScheduleSeriesScopeDialog";
import { DateWheelPicker } from "./DateWheelPicker";
import { DurationPicker, type DurationPreset } from "./DurationPicker";
import { IntervalWheelPicker } from "./IntervalWheelPicker";
import { TimeWheelPicker } from "./TimeWheelPicker";

const COLORS = ["#ff5b57", "#ff9f0a", "#ffd60a", "#34b27b", "#208bee", "#7c6cf2", "#d36ee8"];
const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const WORK_WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKDAY_OPTIONS = [
  ["一", "周一", 1],
  ["二", "周二", 2],
  ["三", "周三", 3],
  ["四", "周四", 4],
  ["五", "周五", 5],
  ["六", "周六", 6],
  ["日", "周日", 0],
] as const;

type RepeatChoice = "once" | "daily" | "weekdays" | "weekly";
type ReminderFrequency = "single" | "interval";
type PendingAction = "routine-save" | "routine-delete" | "series-save" | "series-delete" | null;

interface FormState {
  title: string;
  date: string;
  time: string;
  repeat: RepeatChoice;
  frequency: ReminderFrequency;
  weekdays: number[];
  durationEnabled: boolean;
  durationPreset: DurationPreset;
  durationMinutes: number;
  notes: string;
  repeatEndDate: string;
  color: string;
  soundMode: PointReminderSoundMode;
  windowStart: string;
  windowEnd: string;
  intervalMinutes: number;
}

interface UnifiedItemEditorProps {
  open: boolean;
  date: Date;
  item?: ScheduledItem | null;
  series?: ScheduleSeries | null;
  originalStartAt?: number | null;
  reminder?: PointReminderDefinition | null;
  onClose: () => void;
  onSaveItem: (input: SaveItemInput) => Promise<void>;
  onSaveSeries: (input: SaveScheduleSeriesInput) => Promise<void>;
  onSaveSeriesOccurrence: (input: SaveScheduleOccurrenceInput) => Promise<void>;
  onSaveReminder: (input: SavePointReminderInput) => Promise<void>;
  onDeleteItem: (id: string, scope?: RoutineUpdateScope) => Promise<void>;
  onDeleteSeriesOccurrence: (
    seriesId: string,
    originalStartAt: number,
    scope: ScheduleSeriesUpdateScope,
    itemId?: string,
  ) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
}

function sameWeekdays(left: number[], right: number[]) {
  return [...new Set(left)].sort().join(",") === [...new Set(right)].sort().join(",");
}

function repeatFromScheduleRule(rule: ScheduleRepeatRule): Pick<FormState, "repeat" | "weekdays"> {
  if (rule.kind === "daily") return { repeat: "daily", weekdays: [...ALL_WEEKDAYS] };
  if (rule.kind === "weekdays") {
    return { repeat: "weekdays", weekdays: [...(rule.weekdays ?? WORK_WEEKDAYS)] };
  }
  const weekdays = rule.kind === "weekends" ? [0, 6] : [...(rule.weekdays ?? WORK_WEEKDAYS)];
  return { repeat: "weekly", weekdays };
}

function repeatFromPointSchedule(
  schedule: PointReminderSchedule,
): Pick<FormState, "repeat" | "frequency" | "weekdays"> {
  if (schedule.kind === "once") return { repeat: "once", frequency: "single", weekdays: [] };
  if (schedule.kind === "daily") {
    return { repeat: "daily", frequency: "single", weekdays: [...ALL_WEEKDAYS] };
  }
  if (schedule.kind === "interval") {
    const inferredRepeat = sameWeekdays(schedule.weekdays, ALL_WEEKDAYS)
      ? "daily"
      : sameWeekdays(schedule.weekdays, WORK_WEEKDAYS)
        ? "weekdays"
        : "weekly";
    return {
      repeat: schedule.repeatKind ?? inferredRepeat,
      frequency: "interval",
      weekdays: [...schedule.weekdays],
    };
  }
  if (schedule.kind === "weekdays" && sameWeekdays(schedule.weekdays, WORK_WEEKDAYS)) {
    return { repeat: "weekdays", frequency: "single", weekdays: [...WORK_WEEKDAYS] };
  }
  if (schedule.kind === "weekdays") {
    return { repeat: "weekdays", frequency: "single", weekdays: [...schedule.weekdays] };
  }
  return { repeat: "weekly", frequency: "single", weekdays: [...schedule.weekdays] };
}

function inferDurationPreset(startAt: number, endAt: number): DurationPreset {
  const minutes = Math.round((endAt - startAt) / 60_000);
  if (minutes === 30) return "30";
  if (minutes === 60) return "60";
  return "custom";
}

function makeForm(
  date: Date,
  item?: ScheduledItem | null,
  series?: ScheduleSeries | null,
  originalStartAt?: number | null,
  reminder?: PointReminderDefinition | null,
): FormState {
  if (item || series) {
    const startAt = item?.startAt ?? originalStartAt ?? series!.firstStartAt;
    const endAt = item?.endAt ?? startAt + series!.durationMinutes * 60_000;
    const repeat = series
      ? repeatFromScheduleRule(series.repeat)
      : { repeat: "once" as const, weekdays: [] };
    return {
      title: item?.title ?? series!.title,
      date: dateKey(startAt),
      time: timeKey(startAt),
      ...repeat,
      frequency: "single",
      durationEnabled: true,
      durationPreset: inferDurationPreset(startAt, endAt),
      durationMinutes: Math.max(0, Math.round((endAt - startAt) / 60_000)),
      notes: item?.notes ?? series!.notes,
      repeatEndDate: series?.endDate ?? "",
      color: item?.color ?? series!.color,
      soundMode: "inherit",
      windowStart: "09:00",
      windowEnd: "18:00",
      intervalMinutes: 120,
    };
  }

  if (reminder) {
    const schedule = reminder.schedule;
    const repeat = repeatFromPointSchedule(schedule);
    const pointDate = schedule.kind === "once" ? dateKey(schedule.at) : schedule.startDate;
    const pointTime =
      schedule.kind === "once"
        ? timeKey(schedule.at)
        : "time" in schedule
          ? schedule.time
          : "09:00";
    return {
      title: reminder.title,
      date: pointDate,
      time: pointTime,
      ...repeat,
      durationEnabled: false,
      durationPreset: "60",
      durationMinutes: 60,
      notes: reminder.notes,
      repeatEndDate: schedule.kind === "once" ? "" : (schedule.endDate ?? ""),
      color: reminder.color,
      soundMode: reminder.soundMode,
      windowStart: schedule.kind === "interval" ? schedule.windowStart : "09:00",
      windowEnd: schedule.kind === "interval" ? schedule.windowEnd : "18:00",
      intervalMinutes: schedule.kind === "interval" ? schedule.intervalMinutes : 120,
    };
  }

  const point = defaultPointReminderMoment(date);
  return {
    title: "",
    date: point.date,
    time: point.time,
    repeat: "once",
    frequency: "single",
    weekdays: [],
    durationEnabled: false,
    durationPreset: "60",
    durationMinutes: 60,
    notes: "",
    repeatEndDate: "",
    color: COLORS[4],
    soundMode: "inherit",
    windowStart: "09:00",
    windowEnd: "18:00",
    intervalMinutes: 120,
  };
}

function pointScheduleFromForm(form: FormState): PointReminderSchedule {
  if (form.repeat === "once") {
    return { kind: "once", at: fromDateAndTime(form.date, form.time) };
  }
  if (form.frequency === "interval") {
    const weekdays =
      form.repeat === "daily"
        ? [...ALL_WEEKDAYS]
        : [...new Set(form.weekdays)].sort((a, b) => a - b);
    return {
      kind: "interval",
      startDate: form.date,
      windowStart: form.windowStart,
      windowEnd: form.windowEnd,
      intervalMinutes: form.intervalMinutes,
      weekdays,
      repeatKind: form.repeat,
      endDate: form.repeatEndDate || null,
    };
  }
  if (form.repeat === "daily") {
    return {
      kind: "daily",
      startDate: form.date,
      time: form.time,
      endDate: form.repeatEndDate || null,
    };
  }
  if (form.repeat === "weekdays") {
    return {
      kind: "weekdays",
      startDate: form.date,
      time: form.time,
      weekdays: [...new Set(form.weekdays)].sort((a, b) => a - b),
      endDate: form.repeatEndDate || null,
    };
  }
  return {
    kind: "weekly",
    startDate: form.date,
    time: form.time,
    weekdays: [...new Set(form.weekdays)].sort((a, b) => a - b),
    endDate: form.repeatEndDate || null,
  };
}

function scheduleRuleFromForm(form: FormState): ScheduleRepeatRule | null {
  if (form.repeat === "once") return null;
  if (form.repeat === "daily") return { kind: "daily" };
  if (form.repeat === "weekdays") {
    return {
      kind: "weekdays",
      weekdays: [...new Set(form.weekdays)].sort((a, b) => a - b),
    };
  }
  return {
    kind: "custom",
    weekdays: [...new Set(form.weekdays)].sort((a, b) => a - b),
  };
}

export function UnifiedItemEditor({
  open,
  date,
  item,
  series,
  originalStartAt,
  reminder,
  onClose,
  onSaveItem,
  onSaveSeries,
  onSaveSeriesOccurrence,
  onSaveReminder,
  onDeleteItem,
  onDeleteSeriesOccurrence,
  onDeleteReminder,
}: UnifiedItemEditorProps) {
  const [form, setForm] = useState(() => makeForm(date, item, series, originalStartAt, reminder));
  const [notesOpen, setNotesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const sourceKind = item || series ? "schedule" : reminder ? "reminder" : "new";
  const usesSchedule = sourceKind === "schedule" || (sourceKind === "new" && form.durationEnabled);
  const showDuration = sourceKind === "schedule" || (sourceKind === "new" && form.durationEnabled);
  const canAddDuration = sourceKind === "new" && form.frequency === "single";
  const isEditing = Boolean(item || series || reminder);

  useEffect(() => {
    if (!open) return;
    const next = makeForm(date, item, series, originalStartAt, reminder);
    setForm(next);
    setNotesOpen(Boolean(next.notes));
    setMoreOpen(
      Boolean(next.repeatEndDate || next.color !== COLORS[4] || next.soundMode !== "inherit"),
    );
    setError("");
    setPendingAction(null);
  }, [date, item, open, originalStartAt, reminder, series]);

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

  const range = useMemo(() => {
    const startAt = fromDateAndTime(form.date, form.time);
    const endAt = startAt + form.durationMinutes * 60_000;
    return { startAt, endAt };
  }, [form.date, form.durationMinutes, form.time]);

  const updateRepeat = (repeat: RepeatChoice) => {
    const today = new Date();
    const selectedDate = sourceKind === "new" ? today : new Date(`${form.date}T12:00:00`);
    const selectedWeekday = Number.isNaN(selectedDate.getTime()) ? 1 : selectedDate.getDay();
    const nextWeekdays =
      repeat === "daily"
        ? [...ALL_WEEKDAYS]
        : repeat === "weekdays"
          ? [...WORK_WEEKDAYS]
          : repeat === "weekly"
            ? [selectedWeekday]
            : form.weekdays;
    setForm({
      ...form,
      date:
        sourceKind === "new" && form.repeat === "once" && repeat !== "once"
          ? dateKey(today)
          : form.date,
      repeat,
      weekdays: repeat === "once" ? [] : nextWeekdays,
      frequency: repeat === "once" ? "single" : form.frequency,
    });
    setError("");
  };

  const updateFrequency = (frequency: ReminderFrequency) => {
    setForm({
      ...form,
      frequency,
      durationEnabled: frequency === "interval" ? false : form.durationEnabled,
    });
    setError("");
  };

  const toggleWeekday = (weekday: number) => {
    const weekdays = form.weekdays.includes(weekday)
      ? form.weekdays.filter((day) => day !== weekday)
      : [...form.weekdays, weekday];
    setForm({ ...form, weekdays });
  };

  const updateStartDate = (date: string) => {
    setForm((current) => ({
      ...current,
      date,
      repeatEndDate:
        current.repeatEndDate && current.repeatEndDate < date ? "" : current.repeatEndDate,
    }));
  };

  const pointInput = useMemo<SavePointReminderInput>(
    () => ({
      id: reminder?.id,
      title: form.title.trim(),
      notes: form.notes.trim(),
      color: form.color,
      enabled: reminder?.enabled ?? true,
      soundMode: form.soundMode,
      schedule: pointScheduleFromForm(form),
    }),
    [form, reminder?.enabled, reminder?.id],
  );

  const validate = () => {
    if (!form.title.trim()) return "请输入事项名称";
    if (usesSchedule) {
      if (form.durationMinutes <= 0) return "持续时间必须大于 0";
      const rule = scheduleRuleFromForm(form);
      if (rule) {
        return validateScheduleSeries({
          ...range,
          repeat: rule,
          endDate: form.repeatEndDate || null,
        });
      }
      return null;
    }
    return validatePointReminder(pointInput) || null;
  };

  const save = async (scope?: RoutineUpdateScope | ScheduleSeriesUpdateScope) => {
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (!usesSchedule) {
        await onSaveReminder(pointInput);
      } else {
        const repeat = scheduleRuleFromForm(form);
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
            repeat: repeat ?? series.repeat,
            endDate: form.repeatEndDate || null,
            scope,
          });
        } else if (repeat) {
          await onSaveSeries({
            id: series?.id,
            sourceItemId: item?.id,
            title: form.title.trim(),
            ...range,
            notes: form.notes.trim(),
            color: form.color,
            repeat,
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
      }
      setPendingAction(null);
      onClose();
    } catch (reason) {
      console.error("保存事项失败", reason);
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(/[\u3400-\u9fff]/.test(message) ? message : "保存失败，请稍后重试");
      setPendingAction(null);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (scope?: RoutineUpdateScope | ScheduleSeriesUpdateScope) => {
    if (!isEditing) return;
    setSaving(true);
    setError("");
    try {
      if (reminder) {
        await onDeleteReminder(reminder.id);
      } else if (series && originalStartAt != null) {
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
      console.error("删除事项失败", reason);
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(/[\u3400-\u9fff]/.test(message) ? message : "删除失败，请稍后重试");
      setPendingAction(null);
    } finally {
      setSaving(false);
    }
  };

  const requestSave = () => {
    if (series && originalStartAt != null) setPendingAction("series-save");
    else if (item?.source === "routine") setPendingAction("routine-save");
    else void save();
  };

  const requestDelete = () => {
    if (series && originalStartAt != null) setPendingAction("series-delete");
    else if (item?.source === "routine") setPendingAction("routine-delete");
    else void remove();
  };

  if (!open) return null;

  const repeatOptions: Array<[RepeatChoice, string]> = [
    ["once", "仅一次"],
    ["daily", "每天"],
    ["weekdays", "工作日"],
    ["weekly", "每周"],
  ];
  const visibleRepeatOptions = repeatOptions.filter(([value]) => {
    if (series && value === "once") return false;
    return true;
  });
  return (
    <div
      className="editor-scrim"
      role="presentation"
      onMouseDown={(event) =>
        event.target === event.currentTarget && !pendingAction && !saving && onClose()
      }
    >
      <section
        className="unified-item-editor liquid-glass"
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? "编辑事项" : "新建提醒"}
      >
        <header>
          <h2>{isEditing ? "编辑事项" : "新建提醒"}</h2>
          <button className="round-icon" aria-label="关闭" disabled={saving} onClick={onClose}>
            <X size={17} />
          </button>
        </header>

        <div className="unified-editor-body">
          <label className="title-field">
            <span className="visually-hidden">事项名称</span>
            <input
              autoFocus
              value={form.title}
              maxLength={80}
              placeholder="准备做什么？"
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>

          {item?.source === "routine" ? null : (
            <fieldset className="unified-repeat-fieldset">
              <legend className="visually-hidden">重复</legend>
              <span className="unified-fieldset-label" aria-hidden="true">
                重复
              </span>
              <div className="unified-repeat-options">
                {visibleRepeatOptions.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={form.repeat === value}
                    className={form.repeat === value ? "selected" : ""}
                    onClick={() => updateRepeat(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {form.repeat === "weekdays" || form.repeat === "weekly" ? (
            <div
              className="unified-weekdays"
              role="group"
              aria-label={form.repeat === "weekdays" ? "工作日选择" : "每周重复日期"}
            >
              {WEEKDAY_OPTIONS.map(([label, accessibleName, weekday]) => (
                <button
                  key={weekday}
                  type="button"
                  aria-label={accessibleName}
                  aria-pressed={form.weekdays.includes(weekday)}
                  className={form.weekdays.includes(weekday) ? "selected" : ""}
                  onClick={() => toggleWeekday(weekday)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {form.repeat !== "once" && sourceKind !== "schedule" ? (
            <fieldset className="reminder-frequency-fieldset">
              <legend className="visually-hidden">提醒次数</legend>
              <span className="unified-fieldset-label" aria-hidden="true">
                提醒次数
              </span>
              <div className="reminder-frequency-options">
                <button
                  type="button"
                  aria-pressed={form.frequency === "single"}
                  className={form.frequency === "single" ? "selected" : ""}
                  onClick={() => updateFrequency("single")}
                >
                  一次
                </button>
                <button
                  type="button"
                  aria-pressed={form.frequency === "interval"}
                  className={form.frequency === "interval" ? "selected" : ""}
                  onClick={() => updateFrequency("interval")}
                >
                  多次
                </button>
              </div>
            </fieldset>
          ) : null}

          {form.repeat === "once" ? (
            <div className="unified-time-row once-time-row">
              <Clock3 className="editor-leading-icon" size={16} aria-hidden="true" />
              <div className="once-time-layout">
                <span className="time-row-label">日期</span>
                <DateWheelPicker label="日期" value={form.date} onChange={updateStartDate} />
                <span className="time-row-label">提醒时间</span>
                <TimeWheelPicker
                  label="提醒时间"
                  value={form.time}
                  onChange={(time) => setForm((current) => ({ ...current, time }))}
                />
              </div>
            </div>
          ) : form.frequency === "interval" ? (
            <div className="interval-settings" aria-label="多次提醒设置">
              <div className="time-field">
                <span>开始</span>
                <TimeWheelPicker
                  label="多次提醒开始时间"
                  value={form.windowStart}
                  onChange={(windowStart) => setForm((current) => ({ ...current, windowStart }))}
                />
              </div>
              <div className="time-field">
                <span>结束</span>
                <TimeWheelPicker
                  label="多次提醒结束时间"
                  value={form.windowEnd}
                  onChange={(windowEnd) => setForm((current) => ({ ...current, windowEnd }))}
                />
              </div>
              <div className="time-field">
                <span>每隔</span>
                <IntervalWheelPicker
                  label="提醒间隔"
                  value={form.intervalMinutes}
                  onChange={(intervalMinutes) =>
                    setForm((current) => ({ ...current, intervalMinutes }))
                  }
                />
              </div>
            </div>
          ) : (
            <div className="unified-time-row repeated-time-row">
              <Clock3 className="editor-leading-icon" size={16} aria-hidden="true" />
              <div className="time-field">
                <span>提醒时间</span>
                <TimeWheelPicker
                  label="提醒时间"
                  value={form.time}
                  onChange={(time) => setForm((current) => ({ ...current, time }))}
                />
              </div>
            </div>
          )}

          {showDuration ? (
            <DurationPicker
              durationMinutes={form.durationMinutes}
              preset={form.durationPreset}
              endAt={range.endAt}
              removable={sourceKind === "new"}
              onChange={(durationMinutes) =>
                setForm((current) => ({ ...current, durationMinutes }))
              }
              onPresetChange={(durationPreset) =>
                setForm((current) => ({ ...current, durationPreset }))
              }
              onRemove={() => setForm((current) => ({ ...current, durationEnabled: false }))}
            />
          ) : canAddDuration ? (
            <button
              type="button"
              className="optional-row-button"
              onClick={() => setForm({ ...form, durationEnabled: true })}
            >
              <Timer className="editor-leading-icon" size={16} aria-hidden="true" />
              <span>添加持续时间</span>
            </button>
          ) : null}

          {notesOpen ? (
            <section className="optional-editor-section notes-section" aria-label="备注设置">
              <div className="optional-section-heading">
                <span>
                  <FileText className="editor-leading-icon" size={16} aria-hidden="true" />
                  备注
                </span>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    setNotesOpen(false);
                    setForm({ ...form, notes: "" });
                  }}
                >
                  移除
                </button>
              </div>
              <textarea
                aria-label="备注"
                rows={3}
                value={form.notes}
                placeholder="添加一点上下文"
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
            </section>
          ) : (
            <button
              type="button"
              className="optional-row-button"
              onClick={() => setNotesOpen(true)}
            >
              <FileText className="editor-leading-icon" size={16} aria-hidden="true" />
              <span>添加备注</span>
            </button>
          )}

          <button
            type="button"
            className="optional-row-button more-settings-toggle"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(!moreOpen)}
          >
            <MoreHorizontal className="editor-leading-icon" size={16} aria-hidden="true" />
            <span>更多设置</span>
            <ChevronDown size={15} className={moreOpen ? "expanded" : ""} aria-hidden="true" />
          </button>

          {moreOpen ? (
            <section className="more-settings" aria-label="更多设置">
              {form.repeat !== "once" ? (
                <div className="repeat-date-settings">
                  <div className="date-field">
                    <span>开始日期</span>
                    <DateWheelPicker
                      label="开始日期"
                      value={form.date}
                      onChange={updateStartDate}
                    />
                  </div>
                  <div className="date-field">
                    <span>结束日期</span>
                    <DateWheelPicker
                      label="结束日期"
                      min={form.date}
                      value={form.repeatEndDate}
                      allowEmpty
                      onChange={(repeatEndDate) =>
                        setForm((current) => ({ ...current, repeatEndDate }))
                      }
                    />
                  </div>
                </div>
              ) : null}
              <div className="unified-color-setting">
                <span>颜色</span>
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
              </div>
              {!usesSchedule ? (
                <label>
                  <span>声音</span>
                  <select
                    aria-label="声音"
                    value={form.soundMode}
                    onChange={(event) =>
                      setForm({ ...form, soundMode: event.target.value as PointReminderSoundMode })
                    }
                  >
                    <option value="inherit">跟随全局</option>
                    <option value="on">始终开启</option>
                    <option value="off">关闭</option>
                  </select>
                </label>
              ) : null}
            </section>
          ) : null}

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer>
          {isEditing ? (
            <button className="danger-ghost" disabled={saving} onClick={requestDelete}>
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
            <button className="primary-button" disabled={saving} onClick={requestSave}>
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
