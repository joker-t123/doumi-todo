import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityRecord,
  AppSettings,
  CalendarEntry,
  PointReminderDefinition,
  PointReminderOccurrence,
  RoutineCycle,
  RoutineTemplate,
  RoutineUpdateScope,
  SaveScheduleOccurrenceInput,
  SaveScheduleSeriesInput,
  SaveItemInput,
  SaveRoutineTemplateInput,
  ScheduledItem,
  ScheduleSeries,
  ScheduleSeriesUpdateScope,
  SidebarStats,
  SidebarSection,
} from "./types";
import { api, listenForDataChanges, listenForSettingsChanges } from "./lib/api";
import { addDays, dateKey, formatMonth, monthRange, startOfDay } from "./lib/date";
import { pointOccurrencesForRange } from "./lib/pointReminderSchedule";
import { WindowChrome } from "./components/WindowChrome";
import { Sidebar } from "./components/Sidebar";
import { MonthCalendar } from "./components/MonthCalendar";
import { AllSchedulePanel } from "./components/AllSchedulePanel";
import { RoutinePanel } from "./components/RoutinePanel";
import { ActivityPanel } from "./components/ActivityPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { TodayOverview } from "./components/TodayOverview";
import { UnifiedItemEditor } from "./components/UnifiedItemEditor";
import { CreateTypeDialog } from "./components/CreateTypeDialog";
import { RoutineEditor } from "./components/RoutineEditor";

const sectionTitles: Record<SidebarSection, string> = {
  calendar: "日历",
  schedule: "全部日程",
  routines: "日常计划",
  activity: "通知记录",
  settings: "设置",
};

export function App() {
  const [viewDate, setViewDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [activeSection, setActiveSection] = useState<SidebarSection>("calendar");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [items, setItems] = useState<ScheduledItem[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>([]);
  const [scheduleSeries, setScheduleSeries] = useState<ScheduleSeries[]>([]);
  const [templates, setTemplates] = useState<RoutineTemplate[]>([]);
  const [cycles, setCycles] = useState<RoutineCycle[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [pointReminders, setPointReminders] = useState<PointReminderDefinition[]>([]);
  const [pointOccurrences, setPointOccurrences] = useState<PointReminderOccurrence[]>([]);
  const [sidebarStats, setSidebarStats] = useState<SidebarStats>({
    pendingCount: 0,
    completedThisMonth: 0,
  });
  const [settings, setSettings] = useState<AppSettings>({
    theme: "system",
    reduceTransparency: false,
    reduceMotion: false,
    soundEnabled: true,
    autostartEnabled: true,
    remindersPaused: false,
    pointReminderTimeoutSeconds: 60,
  });
  const [itemEditorOpen, setItemEditorOpen] = useState(false);
  const [editorDate, setEditorDate] = useState(() => new Date());
  const [editingItem, setEditingItem] = useState<ScheduledItem | null>(null);
  const [editingSeries, setEditingSeries] = useState<ScheduleSeries | null>(null);
  const [editingOriginalStartAt, setEditingOriginalStartAt] = useState<number | null>(null);
  const [createTypeOpen, setCreateTypeOpen] = useState(false);
  const [editingRoutineTemplate, setEditingRoutineTemplate] = useState<
    RoutineTemplate | "new" | null
  >(null);
  const [editingPointReminder, setEditingPointReminder] = useState<PointReminderDefinition | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const dataRequest = useRef(0);

  const showToast = useCallback((message: string, kind: "success" | "error" = "success") => {
    setToast({ message, kind });
  }, []);

  const loadData = useCallback(async () => {
    const request = ++dataRequest.current;
    const rangeStart = new Date(viewDate.getFullYear() - 1, 0, 1).getTime();
    const rangeEnd = new Date(viewDate.getFullYear() + 2, 11, 31, 23, 59, 59).getTime();
    const monthStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getTime();
    const monthEnd = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1).getTime();
    const calendarRange = monthRange(viewDate);
    try {
      const [
        nextItems,
        nextTemplates,
        nextCycles,
        nextActivities,
        nextSettings,
        nextStats,
        nextPointReminders,
        nextPointOccurrences,
        nextCalendarEntries,
        nextScheduleSeries,
      ] = await Promise.all([
        api.listItems(rangeStart, rangeEnd),
        api.listTemplates(),
        api.listRoutineCycles(rangeStart, rangeEnd),
        api.listActivities(10_000),
        api.getSettings(),
        api.getSidebarStats(monthStart, monthEnd),
        api.listPointReminders(),
        api.listPointOccurrences(monthStart, monthEnd),
        api.listCalendarEntries(calendarRange.start, calendarRange.end),
        api.listScheduleSeries(),
      ]);
      if (request !== dataRequest.current) return;
      setItems(nextItems);
      setTemplates(nextTemplates);
      setCycles(nextCycles);
      setActivities(nextActivities);
      setSettings(nextSettings);
      setSidebarStats(nextStats);
      setPointReminders(nextPointReminders);
      setPointOccurrences(nextPointOccurrences);
      setCalendarEntries(nextCalendarEntries);
      setScheduleSeries(nextScheduleSeries);
    } catch (error) {
      if (request === dataRequest.current) {
        showToast(`加载失败：${error instanceof Error ? error.message : String(error)}`, "error");
      }
    } finally {
      if (request === dataRequest.current) setLoading(false);
    }
  }, [showToast, viewDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    let unlistenData: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;
    void listenForDataChanges(() => {
      void loadData();
    })
      .then((dispose) => {
        unlistenData = dispose;
      })
      .catch((reason) =>
        showToast(
          `数据同步监听失败：${reason instanceof Error ? reason.message : String(reason)}`,
          "error",
        ),
      );
    void listenForSettingsChanges((next) => setSettings(next))
      .then((dispose) => {
        unlistenSettings = dispose;
      })
      .catch((reason) =>
        showToast(
          `设置同步监听失败：${reason instanceof Error ? reason.message : String(reason)}`,
          "error",
        ),
      );
    return () => {
      unlistenData?.();
      unlistenSettings?.();
    };
  }, [loadData, showToast]);

  useEffect(() => {
    const refresh = () => {
      void loadData();
    };
    const refreshVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [loadData]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.classList.toggle("reduce-transparency", settings.reduceTransparency);
    document.documentElement.classList.toggle("reduce-motion", settings.reduceMotion);
  }, [settings]);

  useEffect(() => {
    /** 窗口隐藏或失焦时暂停氛围层，避免后台持续消耗 GPU。 */
    const updateVisibility = () => {
      document.documentElement.dataset.windowVisibility =
        document.visibilityState === "visible" && document.hasFocus() ? "visible" : "hidden";
    };
    updateVisibility();
    window.addEventListener("focus", updateVisibility);
    window.addEventListener("blur", updateVisibility);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      window.removeEventListener("focus", updateVisibility);
      window.removeEventListener("blur", updateVisibility);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      if (activeSection === "calendar" && event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setCreateTypeOpen(true);
      }
      if (event.ctrlKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        const today = new Date();
        setSelectedDate(today);
        setViewDate(today);
        setActiveSection("calendar");
      }
    };
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  });

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const openCreate = (date: Date) => {
    setEditingItem(null);
    setEditingSeries(null);
    setEditingOriginalStartAt(null);
    setEditingPointReminder(null);
    setEditorDate(date);
    setItemEditorOpen(true);
  };

  /** 打开月历统一条目；日常计划预览转到模板编辑，其余进入日程编辑器。 */
  const openCalendarEntry = (entry: CalendarEntry) => {
    if (entry.previewKind === "routineFixed" || entry.previewKind === "routineFloating") {
      const template = templates.find((current) => current.id === entry.templateId);
      if (template) setEditingRoutineTemplate(template);
      return;
    }
    const item = entry.itemId
      ? (items.find((current) => current.id === entry.itemId) ?? null)
      : null;
    const series = entry.seriesId
      ? (scheduleSeries.find((current) => current.id === entry.seriesId) ?? null)
      : null;
    setEditingItem(item);
    setEditingSeries(series);
    setEditingOriginalStartAt(entry.originalStartAt ?? item?.originalStartAt ?? null);
    setEditingPointReminder(null);
    setEditorDate(new Date(entry.startAt));
    setItemEditorOpen(true);
  };

  const openPointEdit = (occurrence: PointReminderOccurrence) => {
    const definition = pointReminders.find((entry) => entry.id === occurrence.reminderId);
    if (!definition) return;
    setEditingItem(null);
    setEditingSeries(null);
    setEditingOriginalStartAt(null);
    setEditingPointReminder(definition);
    setEditorDate(new Date(occurrence.dueAt));
    setItemEditorOpen(true);
  };

  const selectDate = (date: Date) => {
    setSelectedDate(date);
    setViewDate(new Date(date.getFullYear(), date.getMonth(), 1));
    setActiveSection("calendar");
  };

  const selectedCalendarEntries = useMemo(() => {
    const start = startOfDay(selectedDate).getTime();
    const end = addDays(startOfDay(selectedDate), 1).getTime();
    return calendarEntries.filter((entry) => entry.endAt > start && entry.startAt < end);
  }, [calendarEntries, selectedDate]);

  const selectedPointOccurrences = useMemo(() => {
    const start = startOfDay(selectedDate).getTime();
    const end = addDays(startOfDay(selectedDate), 1).getTime();
    const visible = new Map<string, PointReminderOccurrence>();
    for (const reminder of pointReminders.filter((entry) => entry.enabled)) {
      for (const dueAt of pointOccurrencesForRange(reminder.schedule, start, end)) {
        const occurrence = pointOccurrences.find(
          (entry) => entry.reminderId === reminder.id && entry.dueAt === dueAt,
        );
        visible.set(
          `${reminder.id}-${dueAt}`,
          occurrence ?? {
            id: `${reminder.id}-${dueAt}`,
            reminderId: reminder.id,
            title: reminder.title,
            notes: reminder.notes,
            color: reminder.color,
            dueAt,
            deliverAt: dueAt,
            status: "pending",
            deliveredAt: null,
            respondedAt: null,
            response: null,
            snoozedUntil: null,
          },
        );
      }
    }
    for (const occurrence of pointOccurrences) {
      if (occurrence.dueAt >= start && occurrence.dueAt < end) {
        visible.set(`${occurrence.reminderId}-${occurrence.dueAt}`, occurrence);
      }
    }
    return [...visible.values()].sort((a, b) => a.dueAt - b.dueAt);
  }, [pointOccurrences, pointReminders, selectedDate]);

  const saveItem = async (input: SaveItemInput) => {
    await api.saveItem(input);
    showToast(input.id ? "日程已更新" : "日程已创建");
    await loadData();
  };

  /** 创建或更新重复日程系列，并刷新未来月历投影。 */
  const saveScheduleSeries = async (input: SaveScheduleSeriesInput) => {
    await api.saveScheduleSeries(input);
    showToast(input.id ? "重复日程已更新" : "重复日程已创建");
    await loadData();
  };

  /** 按选定范围保存重复日程的一次 occurrence。 */
  const saveScheduleOccurrence = async (input: SaveScheduleOccurrenceInput) => {
    await api.saveScheduleOccurrence(input);
    showToast(
      input.scope === "onlyThis"
        ? "已修改本次日程"
        : input.scope === "thisAndFuture"
          ? "已修改本次及以后日程"
          : "整个重复日程已更新",
    );
    await loadData();
  };

  const savePointReminder = async (input: import("./types").SavePointReminderInput) => {
    await api.savePointReminder(input);
    showToast(input.id ? "提醒已更新" : "提醒已创建");
    await loadData();
  };

  const deletePointReminder = async (id: string) => {
    await api.deletePointReminder(id);
    showToast("提醒已归档");
    await loadData();
  };

  const deleteItem = async (id: string, scope?: RoutineUpdateScope) => {
    await api.deleteItem(id, scope);
    showToast("日程已删除");
    await loadData();
  };

  /** 按选定范围删除系列 occurrence，同时保留已完成历史。 */
  const deleteScheduleOccurrence = async (
    seriesId: string,
    originalStartAt: number,
    scope: ScheduleSeriesUpdateScope,
    itemId?: string,
  ) => {
    await api.deleteScheduleOccurrence(seriesId, originalStartAt, scope, itemId);
    showToast(scope === "onlyThis" ? "本次日程已删除" : "重复日程已更新");
    await loadData();
  };

  const completeItem = async (item: ScheduledItem) => {
    try {
      await api.setItemStatus(item.id, "completed");
      showToast(`已完成“${item.title}”`);
      await loadData();
    } catch (error) {
      showToast(`操作失败：${error instanceof Error ? error.message : String(error)}`, "error");
    }
  };

  /** 只允许已经落库的月历条目标记完成。 */
  const completeCalendarEntry = async (entry: CalendarEntry) => {
    const item = entry.itemId ? items.find((current) => current.id === entry.itemId) : undefined;
    if (item) await completeItem(item);
  };

  const changeScheduleDate = (date: Date) => {
    setSelectedDate(date);
    setViewDate(date);
  };

  const skipCalendarEntry = async (entry: CalendarEntry) => {
    try {
      await api.skipCalendarEntry({
        itemId: entry.itemId,
        seriesId: entry.seriesId,
        originalStartAt: entry.originalStartAt,
        templateId: entry.templateId,
        serviceDate: entry.serviceDate,
        routineOccurrenceKey: entry.routineOccurrenceKey,
        title: entry.title,
        startAt: entry.startAt,
        endAt: entry.endAt,
        notes: entry.notes,
        color: entry.color,
      });
      showToast(`已跳过“${entry.title}”`);
      await loadData();
    } catch (error) {
      showToast(`跳过失败：${error instanceof Error ? error.message : String(error)}`, "error");
    }
  };

  const skipPointOccurrence = async (occurrence: PointReminderOccurrence) => {
    try {
      await api.respondPointReminder({
        occurrenceId: occurrence.id,
        reminderId: occurrence.reminderId,
        dueAt: occurrence.dueAt,
        action: "skipped",
      });
      showToast(`已跳过“${occurrence.title}”`);
      await loadData();
    } catch (error) {
      showToast(`跳过失败：${error instanceof Error ? error.message : String(error)}`, "error");
    }
  };

  const saveTemplate = async (input: SaveRoutineTemplateInput) => {
    await api.saveTemplate(input);
    showToast(input.id ? "模板已更新" : "模板已创建");
    await loadData();
  };

  const deleteTemplate = async (id: string) => {
    await api.deleteTemplate(id);
    showToast("模板已删除");
    await loadData();
  };

  const openCycle = (cycle: RoutineCycle) => {
    const cycleDate = new Date(cycle.anchorAt);
    setSelectedDate(cycleDate);
    setViewDate(cycleDate);
    setActiveSection("calendar");
  };

  const mainContent = (() => {
    if (activeSection === "schedule") {
      return (
        <AllSchedulePanel
          date={selectedDate}
          reminders={selectedPointOccurrences}
          entries={selectedCalendarEntries}
          onPreviousDay={() => changeScheduleDate(addDays(selectedDate, -1))}
          onToday={() => changeScheduleDate(new Date())}
          onNextDay={() => changeScheduleDate(addDays(selectedDate, 1))}
          onEditReminder={openPointEdit}
          onEditEntry={openCalendarEntry}
          onCompleteEntry={completeCalendarEntry}
          onSkipReminder={(occurrence) => void skipPointOccurrence(occurrence)}
          onSkipEntry={(entry) => void skipCalendarEntry(entry)}
        />
      );
    }
    if (activeSection === "routines") {
      return (
        <RoutinePanel
          templates={templates}
          cycles={cycles}
          onCreate={() => setEditingRoutineTemplate("new")}
          onEdit={setEditingRoutineTemplate}
          onStart={async (id) => {
            const result = await api.startRoutine(id);
            showToast(
              result.outcome === "queued"
                ? "日常计划已排队"
                : result.outcome === "alreadyRunning"
                  ? "已打开正在运行的计划"
                  : "日常计划已开始",
            );
            await loadData();
            openCycle(result.cycle);
            return result;
          }}
          onOpenCycle={openCycle}
        />
      );
    }
    if (activeSection === "activity") {
      return (
        <ActivityPanel
          activities={activities}
          onDelete={async (ids) => {
            const deleted = await api.deleteActivityRecords(ids);
            showToast(`已清理 ${deleted} 条提醒记录`);
            await loadData();
          }}
          onClear={async () => {
            const deleted = await api.clearActivityRecords();
            showToast(`已清空 ${deleted} 条提醒记录`);
            await loadData();
          }}
        />
      );
    }
    if (activeSection === "settings") {
      return (
        <SettingsPanel
          settings={settings}
          onChange={async (next) => {
            const previous = settings;
            setSettings(next);
            try {
              const saved = await api.saveSettings(next);
              setSettings(saved);
              showToast("设置已保存");
            } catch (error) {
              setSettings(previous);
              showToast(
                `设置保存失败：${error instanceof Error ? error.message : String(error)}`,
                "error",
              );
              throw error;
            }
          }}
        />
      );
    }
    return (
      <>
        <MonthCalendar
          viewDate={viewDate}
          selectedDate={selectedDate}
          entries={calendarEntries}
          pointReminders={pointReminders}
          pointOccurrences={pointOccurrences}
          onViewDateChange={setViewDate}
          onDateSelect={selectDate}
          onCreate={openCreate}
          onEntrySelect={openCalendarEntry}
          onReminderSelect={openPointEdit}
        />
        <TodayOverview
          date={selectedDate}
          entries={selectedCalendarEntries}
          occurrences={selectedPointOccurrences}
          onEditEntry={openCalendarEntry}
          onEditReminderOccurrence={openPointEdit}
          onCompleteEntry={completeCalendarEntry}
        />
      </>
    );
  })();

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${loading ? "is-loading" : ""}`}
    >
      <WindowChrome
        title={activeSection === "calendar" ? formatMonth(viewDate) : sectionTitles[activeSection]}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
        onCreate={activeSection === "calendar" ? () => setCreateTypeOpen(true) : undefined}
        onError={(message) => showToast(message, "error")}
      />
      <div className="app-body">
        <Sidebar
          collapsed={sidebarCollapsed}
          activeSection={activeSection}
          selectedDate={selectedDate}
          viewDate={viewDate}
          stats={sidebarStats}
          onSectionChange={(section) => {
            if (section === "calendar" || section === "schedule") {
              const today = new Date();
              setSelectedDate(today);
              setViewDate(today);
            }
            setActiveSection(section);
          }}
          onDateSelect={selectDate}
          onViewDateChange={setViewDate}
        />
        <main
          className={`main-workspace section-${activeSection}`}
          data-selected-date={dateKey(selectedDate)}
        >
          {mainContent}
        </main>
      </div>

      <CreateTypeDialog
        open={createTypeOpen}
        onClose={() => setCreateTypeOpen(false)}
        onChooseReminder={() => {
          setCreateTypeOpen(false);
          openCreate(selectedDate);
        }}
        onChooseRoutine={() => {
          setCreateTypeOpen(false);
          setEditingRoutineTemplate("new");
        }}
      />
      <UnifiedItemEditor
        open={itemEditorOpen}
        date={editorDate}
        item={editingItem}
        series={editingSeries}
        originalStartAt={editingOriginalStartAt}
        reminder={editingPointReminder}
        onClose={() => setItemEditorOpen(false)}
        onSaveItem={saveItem}
        onSaveSeries={saveScheduleSeries}
        onSaveSeriesOccurrence={saveScheduleOccurrence}
        onSaveReminder={savePointReminder}
        onDeleteItem={deleteItem}
        onDeleteSeriesOccurrence={deleteScheduleOccurrence}
        onDeleteReminder={deletePointReminder}
      />
      {editingRoutineTemplate ? (
        <RoutineEditor
          template={editingRoutineTemplate === "new" ? null : editingRoutineTemplate}
          onClose={() => setEditingRoutineTemplate(null)}
          onSave={saveTemplate}
          onDelete={deleteTemplate}
        />
      ) : null}
      {toast ? (
        <div
          className={`app-toast liquid-bar toast-${toast.kind}`}
          role={toast.kind === "error" ? "alert" : "status"}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
