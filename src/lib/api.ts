import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActivityRecord,
  AppSettings,
  CalendarEntry,
  PaginatedItems,
  PointReminderDefinition,
  PointReminderOccurrence,
  PointReminderPayload,
  PointReminderResponseInput,
  ReminderPayload,
  ReminderResponseInput,
  RoutineCycle,
  RoutineStartResult,
  RoutineTemplate,
  RoutineUpdateScope,
  SaveScheduleOccurrenceInput,
  SaveScheduleSeriesInput,
  SavePointReminderInput,
  SaveItemInput,
  SaveRoutineTemplateInput,
  ScheduledItem,
  ScheduleSeries,
  ScheduleSeriesUpdateScope,
  SkipCalendarEntryInput,
  SidebarStats,
} from "../types";
import { addDays, dateKey, fromDateAndTime, startOfDay, timeKey } from "./date";
import { nextPointOccurrence } from "./pointReminderSchedule";
import { scheduleOccurrencesForRange } from "./scheduleRecurrence";

const STORAGE_KEY = "doumi-browser-state-v1";
const LEGACY_STORAGE_KEY = "tahoe-todo-browser-state-v1";

interface BrowserState {
  items: ScheduledItem[];
  templates: RoutineTemplate[];
  cycles: RoutineCycle[];
  activities: ActivityRecord[];
  settings: AppSettings;
  pointReminders: PointReminderDefinition[];
  pointOccurrences: PointReminderOccurrence[];
  scheduleSeries: ScheduleSeries[];
  scheduleExclusions: Array<{ seriesId: string; originalStartAt: number }>;
  routineOccurrenceStates: Array<{
    templateId: string;
    serviceDate: string;
    occurrenceKey: string;
    status: "skipped";
    title: string;
    startAt: number;
    endAt: number;
    notes: string;
    color: string;
  }>;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  reduceTransparency: false,
  reduceMotion: false,
  soundEnabled: true,
  pointReminderTimeoutSeconds: 60,
  autostartEnabled: true,
  remindersPaused: false,
};

export const isTauri = () => typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);

function makeId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `${prefix}-${random}`;
}

function seedBrowserState(): BrowserState {
  const today = dateKey(new Date());
  const tomorrow = dateKey(new Date(Date.now() + 86_400_000));
  const now = Date.now();
  const items: ScheduledItem[] = [
    {
      id: "demo-focus",
      title: "产品方案深度工作",
      startAt: fromDateAndTime(today, "09:30"),
      endAt: fromDateAndTime(today, "11:30"),
      notes: "关闭即时消息，完成日历交互方案。",
      color: "#ff5b57",
      status: "in_progress",
      source: "one_off",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "demo-review",
      title: "本周复盘",
      startAt: fromDateAndTime(today, "14:00"),
      endAt: fromDateAndTime(today, "15:00"),
      notes: "整理完成项和下周优先级。",
      color: "#7c6cf2",
      status: "scheduled",
      source: "one_off",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "demo-walk",
      title: "散步与放空",
      startAt: fromDateAndTime(today, "17:30"),
      endAt: fromDateAndTime(today, "18:10"),
      notes: "",
      color: "#34b27b",
      status: "scheduled",
      source: "routine",
      cycleId: "demo-cycle",
      blockId: "demo-block-walk",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "demo-planning",
      title: "版本规划会",
      startAt: fromDateAndTime(tomorrow, "10:00"),
      endAt: fromDateAndTime(tomorrow, "11:00"),
      notes: "确认首版验收范围。",
      color: "#208bee",
      status: "scheduled",
      source: "one_off",
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    items,
    templates: [
      {
        id: "demo-weekday",
        name: "专注工作日",
        weekdays: [1, 2, 3, 4, 5],
        anchorMode: "first_available",
        fixedStart: null,
        endDate: null,
        enabled: true,
        blocks: [
          {
            id: "demo-block-focus",
            title: "深度工作",
            durationMinutes: 120,
            position: 0,
            color: "#ff5b57",
            notes: "",
          },
          {
            id: "demo-block-learn",
            title: "学习与输入",
            durationMinutes: 90,
            position: 1,
            color: "#208bee",
            notes: "",
          },
          {
            id: "demo-block-walk",
            title: "休息与运动",
            durationMinutes: 40,
            position: 2,
            color: "#34b27b",
            notes: "",
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
    cycles: [],
    activities: [
      {
        id: "demo-activity",
        itemId: "demo-focus",
        kind: "understood",
        title: "已了解 · 产品方案深度工作",
        detail: "开始提醒已收进通知中心",
        occurredAt: now - 30 * 60_000,
      },
    ],
    settings: DEFAULT_SETTINGS,
    pointReminders: [],
    pointOccurrences: [],
    scheduleSeries: [],
    scheduleExclusions: [],
    routineOccurrenceStates: [],
  };
}

function readBrowserState(): BrowserState {
  const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!stored) {
    const seeded = seedBrowserState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }
  try {
    const parsed = JSON.parse(stored) as BrowserState;
    return {
      ...parsed,
      cycles: parsed.cycles ?? [],
      pointReminders: parsed.pointReminders ?? [],
      pointOccurrences: parsed.pointOccurrences ?? [],
      scheduleSeries: parsed.scheduleSeries ?? [],
      scheduleExclusions: parsed.scheduleExclusions ?? [],
      routineOccurrenceStates: parsed.routineOccurrenceStates ?? [],
      settings: { ...DEFAULT_SETTINGS, ...parsed.settings },
    };
  } catch {
    return seedBrowserState();
  }
}

function writeBrowserState(state: BrowserState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function addActivity(
  state: BrowserState,
  item: ScheduledItem | undefined,
  kind: ActivityRecord["kind"],
  titleOrDetail: string,
  maybeDetail?: string,
): void {
  const titlePrefix: Record<ActivityRecord["kind"], string> = {
    understood: "已了解",
    completed: "已完成",
    overdue: "已逾期",
    deferred: "已顺延",
    snoozed: "稍后提醒",
    missed: "已错过",
    skipped: "已跳过",
    system: "系统记录",
  };
  state.activities.unshift({
    id: makeId("activity"),
    itemId: item?.id,
    kind,
    title: item ? `${titlePrefix[kind]} · ${item.title}` : maybeDetail ? titleOrDetail : "系统记录",
    detail: maybeDetail ?? titleOrDetail,
    occurredAt: Date.now(),
  });
}

function refreshBrowserCycle(state: BrowserState, cycleId: string): void {
  const cycle = state.cycles.find((entry) => entry.id === cycleId);
  if (!cycle) return;
  const cycleItems = state.items
    .filter((item) => item.cycleId === cycleId)
    .sort((a, b) => a.startAt - b.startAt);
  cycle.itemCount = cycleItems.length;
  if (!cycleItems.length) {
    cycle.status = "cancelled";
    cycle.endAt = Math.max(cycle.endAt, Date.now());
    return;
  }
  cycle.anchorAt = cycleItems[0].startAt;
  cycle.endAt = Math.max(...cycleItems.map((item) => item.endAt));
  const allTerminal = cycleItems.every((item) =>
    ["completed", "overdue", "skipped"].includes(item.status),
  );
  cycle.status = allTerminal
    ? "finished"
    : cycle.endAt <= Date.now()
      ? "finished"
      : cycle.anchorAt > Date.now()
        ? "queued"
        : "active";
}

/** 将已落库日程转换为前端统一月历条目。 */
function calendarEntryFromItem(item: ScheduledItem): CalendarEntry {
  return {
    id: item.id,
    itemId: item.id,
    title: item.title,
    startAt: item.startAt,
    endAt: item.endAt,
    notes: item.notes,
    color: item.color,
    status: item.status,
    source: item.source,
    isPreview: false,
    previewKind: null,
    seriesId: item.seriesId ?? null,
    originalStartAt: item.originalStartAt ?? null,
    templateId: null,
  };
}

/** 浏览器预览模式中合并实际日程、重复系列和日常计划投影。 */
function listBrowserCalendarEntries(
  state: BrowserState,
  rangeStart: number,
  rangeEnd: number,
): CalendarEntry[] {
  const entries = state.items
    .filter((item) => item.endAt > rangeStart && item.startAt < rangeEnd)
    .map(calendarEntryFromItem);
  const realized = new Set(
    state.items
      .filter((item) => item.seriesId && item.originalStartAt != null)
      .map((item) => `${item.seriesId}-${item.originalStartAt}`),
  );
  const excluded = new Set(
    state.scheduleExclusions.map((entry) => `${entry.seriesId}-${entry.originalStartAt}`),
  );
  for (const series of state.scheduleSeries.filter((entry) => entry.enabled && !entry.archivedAt)) {
    const duration = series.durationMinutes * 60_000;
    for (const originalStartAt of scheduleOccurrencesForRange(
      {
        startAt: series.firstStartAt,
        endAt: series.firstStartAt + duration,
        repeat: series.repeat,
        endDate: series.endDate,
      },
      rangeStart,
      rangeEnd,
    )) {
      const occurrenceKey = `${series.id}-${originalStartAt}`;
      if (realized.has(occurrenceKey) || excluded.has(occurrenceKey)) continue;
      entries.push({
        id: `series-preview-${occurrenceKey}`,
        itemId: null,
        title: series.title,
        startAt: originalStartAt,
        endAt: originalStartAt + duration,
        notes: series.notes,
        color: series.color,
        status: "scheduled",
        source: "schedule_series",
        isPreview: true,
        previewKind: "scheduleSeries",
        seriesId: series.id,
        originalStartAt,
        templateId: null,
      });
    }
  }

  const firstDay = startOfDay(new Date(rangeStart));
  for (let day = firstDay; day.getTime() < rangeEnd; day = addDays(day, 1)) {
    const serviceDate = dateKey(day);
    for (const template of state.templates.filter(
      (entry) =>
        entry.enabled &&
        entry.weekdays.includes(day.getDay()) &&
        (!entry.endDate || serviceDate <= entry.endDate),
    )) {
      if (
        state.cycles.some(
          (cycle) => cycle.templateId === template.id && cycle.serviceDate === serviceDate,
        )
      ) {
        continue;
      }
      if (template.anchorMode === "fixed" && template.fixedStart) {
        let cursor = fromDateAndTime(serviceDate, template.fixedStart);
        for (const block of template.blocks) {
          const endAt = cursor + block.durationMinutes * 60_000;
          const occurrenceState = state.routineOccurrenceStates.find(
            (entry) =>
              entry.templateId === template.id &&
              entry.serviceDate === serviceDate &&
              entry.occurrenceKey === block.id,
          );
          entries.push({
            id: `routine-preview-${template.id}-${serviceDate}-${block.id}`,
            itemId: null,
            title: block.title,
            startAt: cursor,
            endAt,
            notes: block.notes,
            color: block.color,
            status: occurrenceState?.status ?? "scheduled",
            source: "routine_preview",
            isPreview: true,
            previewKind: "routineFixed",
            seriesId: null,
            originalStartAt: cursor,
            templateId: template.id,
            serviceDate,
            routineOccurrenceKey: block.id,
          });
          cursor = endAt;
        }
      } else {
        const occurrenceKey = "__template__";
        const occurrenceState = state.routineOccurrenceStates.find(
          (entry) =>
            entry.templateId === template.id &&
            entry.serviceDate === serviceDate &&
            entry.occurrenceKey === occurrenceKey,
        );
        entries.push({
          id: `routine-preview-${template.id}-${serviceDate}`,
          itemId: null,
          title: template.name,
          startAt: day.getTime(),
          endAt: addDays(day, 1).getTime(),
          notes: `${template.blocks.length} 个事项`,
          color: template.blocks[0]?.color ?? "#208bee",
          status: occurrenceState?.status ?? "scheduled",
          source: "routine_preview",
          isPreview: true,
          previewKind: "routineFloating",
          seriesId: null,
          originalStartAt: day.getTime(),
          templateId: template.id,
          serviceDate,
          routineOccurrenceKey: occurrenceKey,
          itemCount: template.blocks.length,
        });
      }
    }
  }
  return entries.sort((a, b) => a.startAt - b.startAt || a.title.localeCompare(b.title, "zh-CN"));
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(command, args);
}

export const api = {
  async listItems(rangeStart: number, rangeEnd: number): Promise<ScheduledItem[]> {
    if (isTauri()) return call("list_items", { rangeStart, rangeEnd });
    return readBrowserState()
      .items.filter((item) => item.endAt > rangeStart && item.startAt < rangeEnd)
      .sort((a, b) => a.startAt - b.startAt);
  },

  /** 查询实际日程、重复系列与日常计划合并后的月历条目。 */
  async listCalendarEntries(rangeStart: number, rangeEnd: number): Promise<CalendarEntry[]> {
    if (isTauri()) return call("list_calendar_entries", { rangeStart, rangeEnd });
    return listBrowserCalendarEntries(readBrowserState(), rangeStart, rangeEnd);
  },

  /** 查询重复日程系列，编辑预览 occurrence 时用于恢复完整规则。 */
  async listScheduleSeries(includeArchived = false): Promise<ScheduleSeries[]> {
    if (isTauri()) return call("list_schedule_series", { includeArchived });
    return readBrowserState()
      .scheduleSeries.filter((series) => includeArchived || !series.archivedAt)
      .sort((a, b) => a.firstStartAt - b.firstStartAt);
  },

  /** 创建、更新重复日程，或把已有一次性日程原子转换为系列。 */
  async saveScheduleSeries(input: SaveScheduleSeriesInput): Promise<ScheduleSeries> {
    if (isTauri()) return call("save_schedule_series", { input });
    const state = readBrowserState();
    const now = Date.now();
    const existing = input.id
      ? state.scheduleSeries.find((series) => series.id === input.id)
      : undefined;
    const scheduleSeries: ScheduleSeries = {
      id: existing?.id ?? makeId("schedule-series"),
      title: input.title.trim(),
      notes: input.notes.trim(),
      color: input.color,
      enabled: input.enabled,
      firstStartAt: input.startAt,
      durationMinutes: Math.round((input.endAt - input.startAt) / 60_000),
      repeat: input.repeat,
      endDate: input.endDate ?? null,
      nextStartAt:
        scheduleOccurrencesForRange(
          input,
          Math.max(now, input.startAt),
          addDays(new Date(Math.max(now, input.startAt)), 370 * 5).getTime(),
        )[0] ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      archivedAt: null,
    };
    state.scheduleSeries = existing
      ? state.scheduleSeries.map((series) =>
          series.id === scheduleSeries.id ? scheduleSeries : series,
        )
      : [...state.scheduleSeries, scheduleSeries];
    if (input.sourceItemId) {
      state.items = state.items.filter((item) => item.id !== input.sourceItemId);
    }
    writeBrowserState(state);
    return scheduleSeries;
  },

  /** 按用户选择的范围修改重复日程的一次 occurrence。 */
  async saveScheduleOccurrence(input: SaveScheduleOccurrenceInput): Promise<void> {
    if (isTauri()) return call("save_schedule_occurrence", { input });
    const state = readBrowserState();
    const series = state.scheduleSeries.find((entry) => entry.id === input.seriesId);
    if (!series) throw new Error("重复日程系列不存在");
    const now = Date.now();
    if (input.scope === "onlyThis") {
      state.scheduleExclusions = state.scheduleExclusions.filter(
        (entry) =>
          entry.seriesId !== input.seriesId || entry.originalStartAt !== input.originalStartAt,
      );
      state.scheduleExclusions.push({
        seriesId: input.seriesId,
        originalStartAt: input.originalStartAt,
      });
      const existing = state.items.find(
        (item) =>
          item.id === input.itemId ||
          (item.seriesId === input.seriesId && item.originalStartAt === input.originalStartAt),
      );
      const item: ScheduledItem = {
        id: existing?.id ?? makeId("item"),
        title: input.title,
        startAt: input.startAt,
        endAt: input.endAt,
        notes: input.notes,
        color: input.color,
        status: existing?.status ?? "scheduled",
        source: "schedule_series",
        cycleId: null,
        blockId: null,
        seriesId: input.seriesId,
        originalStartAt: input.originalStartAt,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      state.items = existing
        ? state.items.map((entry) => (entry.id === item.id ? item : entry))
        : [...state.items, item];
    } else if (input.scope === "entireSeries") {
      const firstDate = dateKey(series.firstStartAt);
      series.title = input.title;
      series.notes = input.notes;
      series.color = input.color;
      series.firstStartAt = fromDateAndTime(firstDate, timeKey(input.startAt));
      series.durationMinutes = Math.round((input.endAt - input.startAt) / 60_000);
      series.repeat = input.repeat ?? series.repeat;
      series.endDate = input.endDate ?? series.endDate;
      series.updatedAt = now;
    } else {
      series.endDate = dateKey(addDays(new Date(input.originalStartAt), -1));
      series.updatedAt = now;
      state.scheduleSeries.push({
        id: makeId("schedule-series"),
        title: input.title,
        notes: input.notes,
        color: input.color,
        enabled: true,
        firstStartAt: input.startAt,
        durationMinutes: Math.round((input.endAt - input.startAt) / 60_000),
        repeat: input.repeat ?? series.repeat,
        endDate: input.endDate ?? null,
        nextStartAt: input.startAt,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      });
    }
    writeBrowserState(state);
  },

  /** 按作用范围删除一次重复日程、后续日程或整个系列。 */
  async deleteScheduleOccurrence(
    seriesId: string,
    originalStartAt: number,
    scope: ScheduleSeriesUpdateScope,
    itemId?: string,
  ): Promise<void> {
    if (isTauri()) {
      return call("delete_schedule_item", {
        itemId: itemId ?? null,
        seriesId,
        originalStartAt,
        scope,
      });
    }
    const state = readBrowserState();
    const series = state.scheduleSeries.find((entry) => entry.id === seriesId);
    if (!series) throw new Error("重复日程系列不存在");
    if (scope === "onlyThis") {
      state.scheduleExclusions.push({ seriesId, originalStartAt });
      state.items = state.items.filter(
        (item) => item.seriesId !== seriesId || item.originalStartAt !== originalStartAt,
      );
    } else if (scope === "thisAndFuture") {
      series.endDate = dateKey(addDays(new Date(originalStartAt), -1));
      series.updatedAt = Date.now();
    } else {
      series.enabled = false;
      series.archivedAt = Date.now();
      series.updatedAt = series.archivedAt;
    }
    writeBrowserState(state);
  },

  /** 查询当前有效的时间点提醒定义。 */
  async listPointReminders(includeArchived = false): Promise<PointReminderDefinition[]> {
    if (isTauri()) return call("list_point_reminders", { includeArchived });
    return readBrowserState()
      .pointReminders.filter((reminder) => includeArchived || !reminder.archivedAt)
      .sort(
        (a, b) =>
          (a.nextDueAt ?? Number.MAX_SAFE_INTEGER) - (b.nextDueAt ?? Number.MAX_SAFE_INTEGER),
      );
  },

  /** 创建或更新时间点提醒。 */
  async savePointReminder(input: SavePointReminderInput): Promise<PointReminderDefinition> {
    if (isTauri()) return call("save_point_reminder", { input });
    const state = readBrowserState();
    const now = Date.now();
    const existing = input.id
      ? state.pointReminders.find((reminder) => reminder.id === input.id)
      : undefined;
    const reminder: PointReminderDefinition = {
      id: existing?.id ?? makeId("point-reminder"),
      title: input.title.trim(),
      notes: input.notes.trim(),
      color: input.color,
      enabled: input.enabled,
      soundMode: input.soundMode,
      schedule: input.schedule,
      nextDueAt: nextPointOccurrence(input.schedule, now - 1),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      archivedAt: null,
    };
    state.pointReminders = existing
      ? state.pointReminders.map((current) => (current.id === reminder.id ? reminder : current))
      : [...state.pointReminders, reminder];
    state.pointOccurrences = state.pointOccurrences.filter(
      (occurrence) =>
        occurrence.reminderId !== reminder.id ||
        !["pending", "queued", "showing", "snoozed"].includes(occurrence.status),
    );
    writeBrowserState(state);
    return reminder;
  },

  /** 归档时间点提醒定义但保留其历史记录。 */
  async deletePointReminder(id: string): Promise<void> {
    if (isTauri()) return call("delete_point_reminder", { id });
    const state = readBrowserState();
    const now = Date.now();
    state.pointReminders = state.pointReminders.map((reminder) =>
      reminder.id === id
        ? { ...reminder, enabled: false, archivedAt: now, updatedAt: now, nextDueAt: null }
        : reminder,
    );
    state.pointOccurrences = state.pointOccurrences.map((occurrence) =>
      occurrence.reminderId === id &&
      ["pending", "queued", "showing", "snoozed"].includes(occurrence.status)
        ? { ...occurrence, status: "missed", response: "missed", respondedAt: now }
        : occurrence,
    );
    writeBrowserState(state);
  },

  /** 查询时间点提醒的历史 occurrence。 */
  async listPointOccurrences(
    rangeStart: number,
    rangeEnd: number,
    reminderId?: string,
  ): Promise<PointReminderOccurrence[]> {
    if (isTauri()) return call("list_point_occurrences", { rangeStart, rangeEnd, reminderId });
    return readBrowserState()
      .pointOccurrences.filter(
        (occurrence) =>
          occurrence.dueAt >= rangeStart &&
          occurrence.dueAt < rangeEnd &&
          (!reminderId || occurrence.reminderId === reminderId),
      )
      .sort((a, b) => b.dueAt - a.dueAt);
  },

  /** 处理一次时间点提醒 occurrence。 */
  async respondPointReminder(input: PointReminderResponseInput): Promise<void> {
    if (isTauri()) return call("respond_point_reminder", { input });
    const state = readBrowserState();
    let occurrence = state.pointOccurrences.find(
      (entry) =>
        entry.id === input.occurrenceId ||
        (entry.reminderId === input.reminderId && entry.dueAt === input.dueAt),
    );
    if (!occurrence && input.action === "skipped" && input.reminderId && input.dueAt != null) {
      const reminder = state.pointReminders.find((entry) => entry.id === input.reminderId);
      if (!reminder) throw new Error("时间点提醒定义不存在");
      occurrence = {
        id: makeId("point-occurrence"),
        reminderId: reminder.id,
        title: reminder.title,
        notes: reminder.notes,
        color: reminder.color,
        dueAt: input.dueAt,
        deliverAt: input.dueAt,
        status: "pending",
        deliveredAt: null,
        respondedAt: null,
        response: null,
        snoozedUntil: null,
      };
      state.pointOccurrences.push(occurrence);
    }
    if (!occurrence) return;
    const now = Date.now();
    if (input.action === "completed") {
      occurrence.status = "completed";
      occurrence.response = "completed";
      occurrence.respondedAt = now;
    } else if (input.action === "snoozed") {
      const minutes = input.snoozeMinutes ?? 10;
      occurrence.status = "pending";
      occurrence.response = "snoozed";
      occurrence.snoozedUntil = now + minutes * 60_000;
      occurrence.deliverAt = occurrence.snoozedUntil;
    } else {
      occurrence.status = "skipped";
      occurrence.response = "skipped";
      occurrence.respondedAt = now;
      occurrence.snoozedUntil = null;
    }
    addActivity(
      state,
      undefined,
      input.action,
      input.action === "completed"
        ? `已完成 · ${occurrence.title}`
        : input.action === "snoozed"
          ? `稍后提醒 · ${occurrence.title}`
          : `已跳过 · ${occurrence.title}`,
      input.action === "completed"
        ? "通过滑块确认完成"
        : input.action === "snoozed"
          ? `稍后 ${input.snoozeMinutes ?? 10} 分钟`
          : "仅跳过本次提醒",
    );
    writeBrowserState(state);
  },

  /** 同步滑块拖动状态，让 Rust 调度器在拖动时暂停超时倒计时。 */
  async setPointReminderInteraction(occurrenceId: string, active: boolean): Promise<void> {
    if (isTauri()) return call("set_point_reminder_interaction", { occurrenceId, active });
  },

  /** 查询当前正在展示的时间点提醒。 */
  async getCurrentPointReminder(): Promise<PointReminderPayload | null> {
    if (isTauri()) return call("get_current_point_reminder");
    return null;
  },

  async listItemsPage(
    mode: "upcoming" | "all",
    offset: number,
    limit: number,
  ): Promise<PaginatedItems> {
    if (isTauri()) return call("list_items_page", { mode, offset, limit });
    const now = Date.now();
    const filtered = readBrowserState()
      .items.filter(
        (item) =>
          mode === "all" || (item.endAt >= now && !["completed", "overdue"].includes(item.status)),
      )
      .sort((a, b) => (mode === "upcoming" ? a.startAt - b.startAt : b.startAt - a.startAt));
    const items = filtered.slice(offset, offset + limit);
    return { items, total: filtered.length, hasMore: offset + items.length < filtered.length };
  },

  async getSidebarStats(monthStart: number, monthEnd: number): Promise<SidebarStats> {
    if (isTauri()) return call("get_sidebar_stats", { monthStart, monthEnd });
    const items = readBrowserState().items;
    return {
      pendingCount: items.filter((item) => !["completed", "overdue"].includes(item.status)).length,
      completedThisMonth: items.filter(
        (item) =>
          item.status === "completed" && item.startAt >= monthStart && item.startAt < monthEnd,
      ).length,
    };
  },

  async saveItem(input: SaveItemInput): Promise<ScheduledItem> {
    if (isTauri()) return call("save_item", { input });
    const state = readBrowserState();
    const now = Date.now();
    const existing = input.id ? state.items.find((item) => item.id === input.id) : undefined;
    const item: ScheduledItem = {
      id: existing?.id ?? makeId("item"),
      title: input.title,
      startAt: input.startAt,
      endAt: input.endAt,
      notes: input.notes,
      color: input.color,
      status: existing?.status ?? "scheduled",
      source: existing?.source ?? "one_off",
      cycleId: existing?.cycleId,
      blockId: existing?.blockId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (existing?.source === "routine") {
      if (!input.routineUpdateScope) throw new Error("请选择日常事项修改范围");
      const tailDelta = item.endAt - existing.endAt;
      if (tailDelta !== 0 && existing.cycleId) {
        for (const sibling of state.items) {
          if (
            sibling.id !== existing.id &&
            sibling.cycleId === existing.cycleId &&
            sibling.startAt >= existing.endAt &&
            sibling.startAt > now &&
            !["completed", "overdue"].includes(sibling.status)
          ) {
            sibling.startAt += tailDelta;
            sibling.endAt += tailDelta;
            sibling.updatedAt = now;
          }
        }
      }
      if (input.routineUpdateScope === "cycleAndTemplate" && existing.blockId) {
        const cycle = state.cycles.find((entry) => entry.id === existing.cycleId);
        const template = state.templates.find((entry) => entry.id === cycle?.templateId);
        const block = template?.blocks.find((entry) => entry.id === existing.blockId);
        if (!template || !block) throw new Error("对应的模板时间块已不存在，只能修改本次周期");
        const durationMinutes = Math.round((item.endAt - item.startAt) / 60_000);
        const total = template.blocks.reduce((sum, entry) => sum + entry.durationMinutes, 0);
        if (
          durationMinutes < 10 ||
          durationMinutes > 720 ||
          total - block.durationMinutes + durationMinutes > 1440
        )
          throw new Error("同步到模板后的时长无效");
        Object.assign(block, {
          title: item.title,
          durationMinutes,
          color: item.color,
          notes: item.notes,
        });
        if (template.anchorMode === "fixed" && template.blocks[0].id === block.id) {
          template.fixedStart = timeKey(item.startAt);
        }
        template.updatedAt = now;
      }
    }
    state.items = existing
      ? state.items.map((current) => (current.id === item.id ? item : current))
      : [...state.items, item];
    if (item.cycleId) refreshBrowserCycle(state, item.cycleId);
    writeBrowserState(state);
    return item;
  },

  async deleteItem(id: string, routineUpdateScope?: RoutineUpdateScope): Promise<void> {
    if (isTauri()) return call("delete_item", { id, routineUpdateScope });
    const state = readBrowserState();
    const item = state.items.find((entry) => entry.id === id);
    if (!item) throw new Error("待办不存在");
    if (item.source === "routine") {
      if (!routineUpdateScope) throw new Error("请选择日常事项删除范围");
      if (routineUpdateScope === "cycleAndTemplate") {
        const cycle = state.cycles.find((entry) => entry.id === item.cycleId);
        const template = state.templates.find((entry) => entry.id === cycle?.templateId);
        if (!template || template.blocks.length <= 1)
          throw new Error("模板至少需要一个时间块；如不再使用，请删除整个模板");
        const blockIndex = template.blocks.findIndex((entry) => entry.id === item.blockId);
        if (blockIndex < 0) throw new Error("对应的模板时间块已不存在，只能删除本次事项");
        template.blocks.splice(blockIndex, 1);
        template.blocks.forEach((block, position) => {
          block.position = position;
        });
        template.updatedAt = Date.now();
      }
      const duration = item.endAt - item.startAt;
      for (const sibling of state.items) {
        if (
          sibling.id !== item.id &&
          sibling.cycleId === item.cycleId &&
          sibling.startAt >= item.endAt &&
          sibling.startAt > Date.now() &&
          !["completed", "overdue"].includes(sibling.status)
        ) {
          sibling.startAt -= duration;
          sibling.endAt -= duration;
        }
      }
    }
    state.items = state.items.filter((item) => item.id !== id);
    if (item.cycleId) refreshBrowserCycle(state, item.cycleId);
    writeBrowserState(state);
  },

  async setItemStatus(id: string, status: ScheduledItem["status"]): Promise<void> {
    if (isTauri()) return call("set_item_status", { id, status });
    const state = readBrowserState();
    const item = state.items.find((current) => current.id === id);
    if (item) {
      item.status = status;
      item.updatedAt = Date.now();
      addActivity(
        state,
        item,
        status === "completed" ? "completed" : status === "skipped" ? "skipped" : "overdue",
        "在日程中更新状态",
      );
      if (item.cycleId) refreshBrowserCycle(state, item.cycleId);
    }
    writeBrowserState(state);
  },

  async skipCalendarEntry(input: SkipCalendarEntryInput): Promise<void> {
    if (isTauri()) return call("skip_calendar_entry", { input });
    const state = readBrowserState();
    const now = Date.now();
    if (input.itemId) {
      const item = state.items.find((entry) => entry.id === input.itemId);
      if (!item) throw new Error("待办不存在");
      item.status = "skipped";
      item.updatedAt = now;
      if (item.cycleId) refreshBrowserCycle(state, item.cycleId);
      addActivity(state, item, "skipped", "仅跳过本次日程");
    } else if (input.seriesId && input.originalStartAt != null) {
      const series = state.scheduleSeries.find((entry) => entry.id === input.seriesId);
      if (!series) throw new Error("重复日程系列不存在");
      const item: ScheduledItem = {
        id: makeId("item"),
        title: input.title,
        startAt: input.startAt,
        endAt: input.endAt,
        notes: input.notes,
        color: input.color,
        status: "skipped",
        source: "one_off",
        seriesId: input.seriesId,
        originalStartAt: input.originalStartAt,
        createdAt: now,
        updatedAt: now,
      };
      state.items.push(item);
      state.scheduleExclusions = state.scheduleExclusions.filter(
        (entry) =>
          entry.seriesId !== input.seriesId || entry.originalStartAt !== input.originalStartAt,
      );
      state.scheduleExclusions.push({
        seriesId: input.seriesId,
        originalStartAt: input.originalStartAt,
      });
      addActivity(state, item, "skipped", "仅跳过本次重复日程");
    } else if (input.templateId && input.serviceDate && input.routineOccurrenceKey) {
      state.routineOccurrenceStates = state.routineOccurrenceStates.filter(
        (entry) =>
          entry.templateId !== input.templateId ||
          entry.serviceDate !== input.serviceDate ||
          entry.occurrenceKey !== input.routineOccurrenceKey,
      );
      state.routineOccurrenceStates.push({
        templateId: input.templateId,
        serviceDate: input.serviceDate,
        occurrenceKey: input.routineOccurrenceKey,
        status: "skipped",
        title: input.title,
        startAt: input.startAt,
        endAt: input.endAt,
        notes: input.notes,
        color: input.color,
      });
      addActivity(state, undefined, "skipped", `已跳过 · ${input.title}`, "仅跳过本次日常计划");
    } else {
      throw new Error("缺少可跳过的日程标识");
    }
    writeBrowserState(state);
  },

  async listTemplates(): Promise<RoutineTemplate[]> {
    if (isTauri()) return call("list_routine_templates");
    return readBrowserState().templates.sort((a, b) => a.createdAt - b.createdAt);
  },

  async saveTemplate(input: SaveRoutineTemplateInput): Promise<RoutineTemplate> {
    if (isTauri()) return call("save_routine_template", { input });
    const state = readBrowserState();
    const now = Date.now();
    const existing = input.id
      ? state.templates.find((template) => template.id === input.id)
      : undefined;
    const today = dateKey(now);
    const inputIsCurrent = !input.endDate || input.endDate >= today;
    if (
      input.enabled &&
      inputIsCurrent &&
      state.templates.some(
        (template) =>
          template.id !== existing?.id &&
          template.enabled &&
          (!template.endDate || template.endDate >= today) &&
          template.weekdays.some((day) => input.weekdays.includes(day)),
      )
    ) {
      throw new Error("与其他已启用模板的星期设置冲突");
    }
    const template: RoutineTemplate = {
      ...input,
      id: existing?.id ?? makeId("template"),
      fixedStart: input.fixedStart ?? null,
      endDate: input.endDate ?? null,
      blocks: input.blocks.map((block, position) => ({
        ...block,
        id: block.id ?? makeId("block"),
        position,
      })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    state.templates = existing
      ? state.templates.map((current) => (current.id === template.id ? template : current))
      : [...state.templates, template];
    writeBrowserState(state);
    return template;
  },

  async deleteTemplate(id: string): Promise<void> {
    if (isTauri()) return call("delete_routine_template", { id });
    const state = readBrowserState();
    state.templates = state.templates.filter((template) => template.id !== id);
    writeBrowserState(state);
  },

  async listRoutineCycles(rangeStart: number, rangeEnd: number): Promise<RoutineCycle[]> {
    if (isTauri()) return call("list_routine_cycles", { rangeStart, rangeEnd });
    const state = readBrowserState();
    for (const cycle of state.cycles) refreshBrowserCycle(state, cycle.id);
    writeBrowserState(state);
    return state.cycles
      .filter((cycle) => cycle.endAt > rangeStart && cycle.anchorAt < rangeEnd)
      .sort((a, b) => b.anchorAt - a.anchorAt);
  },

  async startRoutine(templateId: string): Promise<RoutineStartResult> {
    if (isTauri()) return call("start_routine", { templateId });
    const state = readBrowserState();
    const template = state.templates.find((entry) => entry.id === templateId);
    if (!template) throw new Error("日常模板不存在");
    const now = Date.now();
    const serviceDate = dateKey(now);
    if (template.endDate && serviceDate > template.endDate) {
      throw new Error("计划已结束，请先修改结束日期");
    }
    if (
      template.anchorMode !== "fixed" &&
      state.routineOccurrenceStates.some(
        (entry) =>
          entry.templateId === templateId &&
          entry.serviceDate === serviceDate &&
          entry.occurrenceKey === "__template__" &&
          entry.status === "skipped",
      )
    ) {
      throw new Error("今天的计划已经跳过");
    }
    for (const cycle of state.cycles) refreshBrowserCycle(state, cycle.id);
    const existing = state.cycles
      .filter(
        (cycle) =>
          cycle.templateId === templateId &&
          ["active", "queued"].includes(cycle.status) &&
          cycle.endAt > now,
      )
      .sort((a, b) => b.anchorAt - a.anchorAt)[0];
    if (existing) {
      writeBrowserState(state);
      return { outcome: "alreadyRunning", cycle: existing };
    }
    const previousEnd = state.cycles
      .filter((cycle) => ["active", "queued"].includes(cycle.status) && cycle.endAt > now)
      .reduce((latest, cycle) => Math.max(latest, cycle.endAt), now);
    let cursor = previousEnd;
    const cycleId = makeId("cycle");
    for (const block of template.blocks) {
      const item: ScheduledItem = {
        id: makeId("item"),
        title: block.title,
        startAt: cursor,
        endAt: cursor + block.durationMinutes * 60_000,
        notes: block.notes,
        color: block.color,
        status: "scheduled",
        source: "routine",
        cycleId,
        blockId: block.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.items.push(item);
      cursor = item.endAt;
    }
    const cycle: RoutineCycle = {
      id: cycleId,
      templateId,
      serviceDate,
      anchorAt: previousEnd,
      endAt: cursor,
      status: previousEnd > now ? "queued" : "active",
      itemCount: template.blocks.length,
      startReason: "manual",
    };
    state.cycles.push(cycle);
    addActivity(state, undefined, "system", `已手动启动“${template.name}”`);
    writeBrowserState(state);
    return { outcome: previousEnd > now ? "queued" : "started", cycle };
  },

  async listActivities(limit = 100): Promise<ActivityRecord[]> {
    if (isTauri()) return call("list_activities", { limit });
    return readBrowserState().activities.slice(0, limit);
  },

  /** 永久清理用户勾选的通知展示记录，不触碰业务与调度数据。 */
  async deleteActivityRecords(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    if (isTauri()) return call("delete_activity_records", { ids });
    const state = readBrowserState();
    const selected = new Set(ids);
    const previousLength = state.activities.length;
    state.activities = state.activities.filter((activity) => !selected.has(activity.id));
    writeBrowserState(state);
    return previousLength - state.activities.length;
  },

  /** 永久清空通知中心的展示记录，不触碰 occurrence 与日程历史。 */
  async clearActivityRecords(): Promise<number> {
    if (isTauri()) return call("clear_activity_records");
    const state = readBrowserState();
    const deleted = state.activities.length;
    state.activities = [];
    writeBrowserState(state);
    return deleted;
  },

  async getSettings(): Promise<AppSettings> {
    if (isTauri()) return call("get_settings");
    return readBrowserState().settings;
  },

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    if (isTauri()) return call("save_settings", { settings });
    const state = readBrowserState();
    state.settings = settings;
    writeBrowserState(state);
    return settings;
  },

  async respondReminder(input: ReminderResponseInput): Promise<void> {
    if (isTauri()) return call("respond_reminder", { input });
    const state = readBrowserState();
    const item =
      state.items.find((entry) => entry.id === input.eventId.replace("preview-", "")) ??
      state.items[0];
    if (item) {
      if (input.action === "completed") item.status = "completed";
      if (input.action === "overdue") item.status = "overdue";
      if (input.action === "deferred") {
        item.status = "deferred";
        item.endAt += (input.deferMinutes ?? 10) * 60_000;
      }
      addActivity(
        state,
        item,
        input.action,
        input.action === "deferred" ? `顺延 ${input.deferMinutes ?? 10} 分钟` : "通过提醒窗口处理",
      );
      writeBrowserState(state);
    }
  },

  async getCurrentReminder(): Promise<ReminderPayload | null> {
    if (isTauri()) return call("get_current_reminder");
    const state = readBrowserState();
    const item = state.items[0];
    return item
      ? {
          eventId: `preview-${item.id}`,
          item,
          phase: "final",
          dueAt: Date.now(),
          queueRemaining: 2,
        }
      : null;
  },

  async windowControl(
    action: "close" | "minimize" | "toggle_maximize" | "start_dragging",
  ): Promise<void> {
    if (isTauri()) return call("window_control", { action });
  },
};

export async function listenForReminder(
  callback: (payload: ReminderPayload | null) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<ReminderPayload | null>("reminder:changed", (event) => callback(event.payload));
}

/** 监听时间点提醒窗口的投递变化。 */
export async function listenForPointReminder(
  callback: (payload: PointReminderPayload | null) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<PointReminderPayload | null>("point-reminder:changed", (event) =>
    callback(event.payload),
  );
}

export async function listenForDataChanges(callback: () => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen("data:changed", callback);
}

export async function listenForSettingsChanges(
  callback: (settings: AppSettings) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<AppSettings>("settings:changed", (event) => callback(event.payload));
}

export function formatTemplateStart(template: RoutineTemplate): string {
  if (template.anchorMode === "first_available") return "首次可用时刻";
  if (template.anchorMode === "manual") return "手动开始";
  return template.fixedStart ?? timeKey(Date.now());
}
