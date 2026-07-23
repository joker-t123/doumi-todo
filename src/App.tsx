import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityRecord,
  AppSettings,
  RoutineCycle,
  RoutineTemplate,
  RoutineUpdateScope,
  SaveItemInput,
  SaveRoutineTemplateInput,
  ScheduledItem,
  SidebarStats,
  SidebarSection,
} from "./types";
import { api, listenForDataChanges, listenForSettingsChanges } from "./lib/api";
import { addDays, dateKey, formatMonth, startOfDay } from "./lib/date";
import { WindowChrome } from "./components/WindowChrome";
import { Sidebar } from "./components/Sidebar";
import { MonthCalendar } from "./components/MonthCalendar";
import { DayTimeline } from "./components/DayTimeline";
import { EventEditor } from "./components/EventEditor";
import { UpcomingPanel } from "./components/UpcomingPanel";
import { RoutinePanel } from "./components/RoutinePanel";
import { ActivityPanel } from "./components/ActivityPanel";
import { SettingsPanel } from "./components/SettingsPanel";

const sectionTitles: Record<SidebarSection, string> = {
  calendar: "日历",
  upcoming: "即将到来",
  all: "全部待办",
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
  const [listItems, setListItems] = useState<ScheduledItem[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listHasMore, setListHasMore] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [templates, setTemplates] = useState<RoutineTemplate[]>([]);
  const [cycles, setCycles] = useState<RoutineCycle[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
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
  });
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorDate, setEditorDate] = useState(() => new Date());
  const [editingItem, setEditingItem] = useState<ScheduledItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const dataRequest = useRef(0);
  const listRequest = useRef(0);

  const showToast = useCallback((message: string, kind: "success" | "error" = "success") => {
    setToast({ message, kind });
  }, []);

  const loadData = useCallback(async () => {
    const request = ++dataRequest.current;
    const rangeStart = new Date(viewDate.getFullYear() - 1, 0, 1).getTime();
    const rangeEnd = new Date(viewDate.getFullYear() + 2, 11, 31, 23, 59, 59).getTime();
    const current = new Date();
    const monthStart = new Date(current.getFullYear(), current.getMonth(), 1).getTime();
    const monthEnd = new Date(current.getFullYear(), current.getMonth() + 1, 1).getTime();
    try {
      const [nextItems, nextTemplates, nextCycles, nextActivities, nextSettings, nextStats] =
        await Promise.all([
          api.listItems(rangeStart, rangeEnd),
          api.listTemplates(),
          api.listRoutineCycles(rangeStart, rangeEnd),
          api.listActivities(),
          api.getSettings(),
          api.getSidebarStats(monthStart, monthEnd),
        ]);
      if (request !== dataRequest.current) return;
      setItems(nextItems);
      setTemplates(nextTemplates);
      setCycles(nextCycles);
      setActivities(nextActivities);
      setSettings(nextSettings);
      setSidebarStats(nextStats);
    } catch (error) {
      if (request === dataRequest.current) {
        showToast(`加载失败：${error instanceof Error ? error.message : String(error)}`, "error");
      }
    } finally {
      if (request === dataRequest.current) setLoading(false);
    }
  }, [showToast, viewDate]);

  const loadList = useCallback(
    async (mode: "upcoming" | "all", offset = 0) => {
      const request = ++listRequest.current;
      setListLoading(true);
      try {
        const page = await api.listItemsPage(mode, offset, 50);
        if (request !== listRequest.current) return;
        setListItems((current) => (offset === 0 ? page.items : [...current, ...page.items]));
        setListTotal(page.total);
        setListHasMore(page.hasMore);
      } catch (error) {
        if (request === listRequest.current) {
          showToast(
            `列表加载失败：${error instanceof Error ? error.message : String(error)}`,
            "error",
          );
        }
      } finally {
        if (request === listRequest.current) setListLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeSection === "upcoming" || activeSection === "all") {
      void loadList(activeSection, 0);
    }
  }, [activeSection, loadList]);

  useEffect(() => {
    let unlistenData: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;
    void listenForDataChanges(() => {
      void loadData();
      if (activeSection === "upcoming" || activeSection === "all") {
        void loadList(activeSection, 0);
      }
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
  }, [activeSection, loadData, loadList, showToast]);

  useEffect(() => {
    const refresh = () => {
      void loadData();
      if (activeSection === "upcoming" || activeSection === "all") {
        void loadList(activeSection, 0);
      }
    };
    const refreshVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [activeSection, loadData, loadList]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.classList.toggle("reduce-transparency", settings.reduceTransparency);
    document.documentElement.classList.toggle("reduce-motion", settings.reduceMotion);
  }, [settings]);

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        openCreate(selectedDate);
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
    setEditorDate(date);
    setEditorOpen(true);
  };

  const openEdit = (item: ScheduledItem) => {
    setEditingItem(item);
    setEditorDate(new Date(item.startAt));
    setEditorOpen(true);
  };

  const selectDate = (date: Date) => {
    setSelectedDate(date);
    setViewDate(new Date(date.getFullYear(), date.getMonth(), 1));
    setActiveSection("calendar");
  };

  const selectedItems = useMemo(() => {
    const start = startOfDay(selectedDate).getTime();
    const end = addDays(startOfDay(selectedDate), 1).getTime();
    return items.filter((item) => item.endAt > start && item.startAt < end);
  }, [items, selectedDate]);

  const saveItem = async (input: SaveItemInput) => {
    await api.saveItem(input);
    showToast(input.id ? "日程已更新" : "日程已创建");
    await loadData();
  };

  const deleteItem = async (id: string, scope?: RoutineUpdateScope) => {
    await api.deleteItem(id, scope);
    showToast("日程已删除");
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

  const moveItem = async (
    item: ScheduledItem,
    deltaMinutes: number,
    scope?: RoutineUpdateScope,
  ) => {
    await api.saveItem({
      id: item.id,
      title: item.title,
      startAt: item.startAt + deltaMinutes * 60_000,
      endAt: item.endAt + deltaMinutes * 60_000,
      notes: item.notes,
      color: item.color,
      routineUpdateScope: scope,
    });
    await loadData();
  };

  const saveTemplate = async (input: SaveRoutineTemplateInput) => {
    await api.saveTemplate(input);
    showToast(input.id ? "模板已更新" : "模板已创建");
    await loadData();
  };

  const openCycle = (cycle: RoutineCycle) => {
    const cycleDate = new Date(cycle.anchorAt);
    setSelectedDate(cycleDate);
    setViewDate(cycleDate);
    setActiveSection("calendar");
  };

  const mainContent = (() => {
    if (activeSection === "upcoming" || activeSection === "all") {
      return (
        <UpcomingPanel
          mode={activeSection}
          items={listItems}
          total={listTotal}
          hasMore={listHasMore}
          loading={listLoading}
          onEdit={openEdit}
          onComplete={completeItem}
          onCreate={() => openCreate(selectedDate)}
          onLoadMore={() => void loadList(activeSection, listItems.length)}
        />
      );
    }
    if (activeSection === "routines") {
      return (
        <RoutinePanel
          templates={templates}
          cycles={cycles}
          onSave={saveTemplate}
          onDelete={async (id) => {
            await api.deleteTemplate(id);
            showToast("模板已删除");
            await loadData();
          }}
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
    if (activeSection === "activity") return <ActivityPanel activities={activities} />;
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
          items={items}
          onViewDateChange={setViewDate}
          onDateSelect={selectDate}
          onCreate={openCreate}
          onItemSelect={openEdit}
        />
        <DayTimeline
          date={selectedDate}
          items={selectedItems}
          onEdit={openEdit}
          onMove={moveItem}
          onComplete={completeItem}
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
        onCreate={() => openCreate(selectedDate)}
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
            if (section === "calendar") {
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

      <EventEditor
        open={editorOpen}
        date={editorDate}
        item={editingItem}
        onClose={() => setEditorOpen(false)}
        onSave={saveItem}
        onDelete={deleteItem}
      />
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
