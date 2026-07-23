import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActivityRecord,
  AppSettings,
  PaginatedItems,
  ReminderPayload,
  ReminderResponseInput,
  RoutineCycle,
  RoutineStartResult,
  RoutineTemplate,
  RoutineUpdateScope,
  SaveItemInput,
  SaveRoutineTemplateInput,
  ScheduledItem,
  SidebarStats,
} from "../types";
import { dateKey, fromDateAndTime, timeKey } from "./date";

const STORAGE_KEY = "doumi-browser-state-v1";
const LEGACY_STORAGE_KEY = "tahoe-todo-browser-state-v1";

interface BrowserState {
  items: ScheduledItem[];
  templates: RoutineTemplate[];
  cycles: RoutineCycle[];
  activities: ActivityRecord[];
  settings: AppSettings;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  reduceTransparency: false,
  reduceMotion: false,
  soundEnabled: true,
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
    return { ...parsed, cycles: parsed.cycles ?? [] };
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
  detail: string,
): void {
  state.activities.unshift({
    id: makeId("activity"),
    itemId: item?.id,
    kind,
    title: item
      ? `${kind === "completed" ? "已完成" : kind === "overdue" ? "已逾期" : kind === "deferred" ? "已顺延" : "已了解"} · ${item.title}`
      : "系统记录",
    detail,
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
  cycle.status =
    cycle.endAt <= Date.now() ? "finished" : cycle.anchorAt > Date.now() ? "queued" : "active";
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
        status === "completed" ? "completed" : "overdue",
        "在日程中更新状态",
      );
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
    const template: RoutineTemplate = {
      ...input,
      id: existing?.id ?? makeId("template"),
      fixedStart: input.fixedStart ?? null,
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
      serviceDate: dateKey(now),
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
