export type ItemStatus = "scheduled" | "in_progress" | "completed" | "overdue" | "deferred";
export type ItemSource = "one_off" | "routine";
export type AnchorMode = "first_available" | "fixed" | "manual";
export type ThemeMode = "system" | "light" | "dark";
export type ReminderPhase = "acknowledge" | "final";
export type ReminderAction = "understood" | "completed" | "overdue" | "deferred";
export type RoutineUpdateScope = "cycleOnly" | "cycleAndTemplate";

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
  createdAt: number;
  updatedAt: number;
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
  kind: "understood" | "completed" | "overdue" | "deferred" | "system";
  title: string;
  detail: string;
  occurredAt: number;
}

export interface AppSettings {
  theme: ThemeMode;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  soundEnabled: boolean;
  autostartEnabled: boolean;
  remindersPaused: boolean;
}

export interface ReminderResponseInput {
  eventId: string;
  action: ReminderAction;
  deferMinutes?: number;
}

export type SidebarSection = "calendar" | "upcoming" | "all" | "routines" | "activity" | "settings";
