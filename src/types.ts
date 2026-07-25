export type ItemStatus =
  "scheduled" | "in_progress" | "completed" | "overdue" | "deferred" | "skipped";
export type ItemSource = "one_off" | "routine" | "schedule_series";
export type AnchorMode = "first_available" | "fixed" | "manual";
export type ThemeMode = "system" | "light" | "dark";
export type ReminderPhase = "acknowledge" | "final";
export type ReminderAction = "understood" | "completed" | "overdue" | "deferred";
export type RoutineUpdateScope = "cycleOnly" | "cycleAndTemplate";
export type ScheduleSeriesUpdateScope = "onlyThis" | "thisAndFuture" | "entireSeries";
export type RepeatPreset = "once" | "daily" | "weekdays" | "weekends" | "single_weekend" | "custom";
export type PointReminderSoundMode = "inherit" | "on" | "off";
export type PointReminderOccurrenceStatus =
  "pending" | "queued" | "showing" | "completed" | "snoozed" | "missed" | "skipped";

export type PointReminderSchedule =
  | { kind: "once"; at: number }
  | { kind: "daily"; startDate: string; time: string; endDate?: string | null }
  | {
      kind: "weekdays";
      startDate: string;
      time: string;
      weekdays: number[];
      endDate?: string | null;
    }
  | {
      kind: "weekly";
      startDate: string;
      time: string;
      weekdays: number[];
      endDate?: string | null;
    }
  | {
      kind: "interval";
      startDate: string;
      windowStart: string;
      windowEnd: string;
      intervalMinutes: number;
      weekdays: number[];
      repeatKind?: "daily" | "weekdays" | "weekly";
      endDate?: string | null;
    };

export interface PointReminderDefinition {
  id: string;
  title: string;
  notes: string;
  color: string;
  enabled: boolean;
  soundMode: PointReminderSoundMode;
  schedule: PointReminderSchedule;
  nextDueAt?: number | null;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

export interface PointReminderOccurrence {
  id: string;
  reminderId: string;
  title: string;
  notes: string;
  color: string;
  dueAt: number;
  deliverAt: number;
  status: PointReminderOccurrenceStatus;
  deliveredAt?: number | null;
  respondedAt?: number | null;
  response?: "completed" | "snoozed" | "missed" | "skipped" | null;
  snoozedUntil?: number | null;
}

export interface SavePointReminderInput {
  id?: string;
  title: string;
  notes: string;
  color: string;
  enabled: boolean;
  soundMode: PointReminderSoundMode;
  schedule: PointReminderSchedule;
}

export interface PointReminderPayload {
  occurrence: PointReminderOccurrence;
  queueRemaining: number;
  timeoutSeconds: number;
  soundEnabled: boolean;
}

export interface PointReminderResponseInput {
  occurrenceId?: string;
  reminderId?: string;
  dueAt?: number;
  action: "completed" | "snoozed" | "skipped";
  snoozeMinutes?: 5 | 10 | 30;
}

export interface ScheduledItem {
  id: string;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
  status: ItemStatus;
  source: ItemSource;
  cycleId?: string | null;
  blockId?: string | null;
  seriesId?: string | null;
  originalStartAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduleRepeatRule {
  kind: Exclude<RepeatPreset, "once">;
  weekdays?: number[];
}

export interface ScheduleSeries {
  id: string;
  title: string;
  notes: string;
  color: string;
  firstStartAt: number;
  durationMinutes: number;
  repeat: ScheduleRepeatRule;
  endDate?: string | null;
  enabled: boolean;
  nextStartAt?: number | null;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

export interface SaveScheduleSeriesInput {
  id?: string;
  sourceItemId?: string;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
  repeat: ScheduleRepeatRule;
  endDate?: string | null;
  enabled: boolean;
}

export interface SaveScheduleOccurrenceInput {
  itemId?: string;
  seriesId: string;
  originalStartAt: number;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
  repeat?: ScheduleRepeatRule;
  endDate?: string | null;
  scope: ScheduleSeriesUpdateScope;
}

export type CalendarPreviewKind = "scheduleSeries" | "routineFixed" | "routineFloating";

/** 月历统一条目；预览条目不会提前写入实际日程表。 */
export interface CalendarEntry {
  id: string;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
  status: ItemStatus;
  source: ItemSource | "schedule_series" | "routine_preview";
  isPreview: boolean;
  previewKind?: CalendarPreviewKind | null;
  itemId?: string | null;
  seriesId?: string | null;
  originalStartAt?: number | null;
  templateId?: string | null;
  serviceDate?: string | null;
  routineOccurrenceKey?: string | null;
  itemCount?: number | null;
}

export interface SkipCalendarEntryInput {
  itemId?: string | null;
  seriesId?: string | null;
  originalStartAt?: number | null;
  templateId?: string | null;
  serviceDate?: string | null;
  routineOccurrenceKey?: string | null;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
}

export interface SaveItemInput {
  id?: string;
  title: string;
  startAt: number;
  endAt: number;
  notes: string;
  color: string;
  routineUpdateScope?: RoutineUpdateScope;
}

export interface RoutineBlock {
  id: string;
  title: string;
  durationMinutes: number;
  position: number;
  color: string;
  notes: string;
}

export interface RoutineTemplate {
  id: string;
  name: string;
  weekdays: number[];
  anchorMode: AnchorMode;
  fixedStart?: string | null;
  endDate?: string | null;
  enabled: boolean;
  blocks: RoutineBlock[];
  createdAt: number;
  updatedAt: number;
}

export interface SaveRoutineTemplateInput {
  id?: string;
  name: string;
  weekdays: number[];
  anchorMode: AnchorMode;
  fixedStart?: string | null;
  endDate?: string | null;
  enabled: boolean;
  blocks: Array<Omit<RoutineBlock, "id"> & { id?: string }>;
}

export interface RoutineCycle {
  id: string;
  templateId: string;
  serviceDate: string;
  anchorAt: number;
  endAt: number;
  status: "queued" | "active" | "finished" | "cancelled";
  itemCount: number;
  startReason: "automatic" | "manual";
}

export interface RoutineStartResult {
  outcome: "started" | "queued" | "alreadyRunning";
  cycle: RoutineCycle;
}

export interface PaginatedItems {
  items: ScheduledItem[];
  total: number;
  hasMore: boolean;
}

export interface SidebarStats {
  pendingCount: number;
  completedThisMonth: number;
}

export interface ReminderEvent {
  id: string;
  itemId: string;
  phase: ReminderPhase;
  dueAt: number;
  status: "pending" | "queued" | "showing" | "handled" | "skipped";
  deliveredAt?: number | null;
  respondedAt?: number | null;
  response?: ReminderAction | null;
}

export interface ReminderPayload {
  eventId: string;
  item: ScheduledItem;
  phase: ReminderPhase;
  dueAt: number;
  queueRemaining: number;
}

export interface ActivityRecord {
  id: string;
  itemId?: string | null;
  kind:
    | "understood"
    | "completed"
    | "overdue"
    | "deferred"
    | "snoozed"
    | "missed"
    | "skipped"
    | "system";
  title: string;
  detail: string;
  occurredAt: number;
}

export interface AppSettings {
  theme: ThemeMode;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  soundEnabled: boolean;
  pointReminderTimeoutSeconds: 30 | 60 | 120;
  autostartEnabled: boolean;
  remindersPaused: boolean;
}

export interface ReminderResponseInput {
  eventId: string;
  action: ReminderAction;
  deferMinutes?: number;
}

export type SidebarSection = "calendar" | "schedule" | "routines" | "activity" | "settings";
