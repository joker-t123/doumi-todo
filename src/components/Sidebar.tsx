import {
  BellDot,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Clock3,
  ListTodo,
  Settings2,
  Sparkles,
} from "lucide-react";
import type { SidebarSection, SidebarStats } from "../types";
import { WEEKDAY_LABELS, addMonths, dateKey, isSameDay, monthGrid } from "../lib/date";

interface SidebarProps {
  collapsed: boolean;
  activeSection: SidebarSection;
  selectedDate: Date;
  viewDate: Date;
  stats: SidebarStats;
  onSectionChange: (section: SidebarSection) => void;
  onDateSelect: (date: Date) => void;
  onViewDateChange: (date: Date) => void;
}

const navigation = [
  { id: "calendar" as const, label: "今天", icon: CalendarDays },
  { id: "upcoming" as const, label: "即将到来", icon: Clock3 },
  { id: "all" as const, label: "全部待办", icon: ListTodo },
  { id: "routines" as const, label: "日常计划", icon: CalendarRange },
  { id: "activity" as const, label: "通知记录", icon: BellDot },
  { id: "settings" as const, label: "设置", icon: Settings2 },
];

export function Sidebar({
  collapsed,
  activeSection,
  selectedDate,
  viewDate,
  stats,
  onSectionChange,
  onDateSelect,
  onViewDateChange,
}: SidebarProps) {
  const miniDays = monthGrid(viewDate);
  const visibleMiniDays = miniDays.filter((day) => day.getMonth() === viewDate.getMonth());

  return (
    <aside
      className={`sidebar liquid-glass ${collapsed ? "is-collapsed" : ""}`}
      aria-hidden={collapsed}
    >
      <div className="brand-row">
        <div className="brand-mark">
          <Sparkles size={15} fill="currentColor" />
        </div>
        <div>
          <strong>豆米</strong>
          <span>把今天过清楚</span>
        </div>
      </div>

      <section className="mini-calendar" aria-label="迷你月历">
        <div className="mini-calendar-header">
          <button aria-label="上个月" onClick={() => onViewDateChange(addMonths(viewDate, -1))}>
            ‹
          </button>
          <strong>
            {viewDate.getFullYear()}年 {viewDate.getMonth() + 1}月
          </strong>
          <button aria-label="下个月" onClick={() => onViewDateChange(addMonths(viewDate, 1))}>
            ›
          </button>
        </div>
        <div className="mini-weekdays">
          {WEEKDAY_LABELS.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="mini-days">
          {Array.from({
            length: new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getDay() || 7,
          })
            .slice(1)
            .map((_, index) => (
              <span key={`blank-${index}`} />
            ))}
          {visibleMiniDays.map((day) => (
            <button
              key={dateKey(day)}
              className={`${isSameDay(day, selectedDate) ? "selected" : ""} ${isSameDay(day, new Date()) ? "today" : ""}`}
              onClick={() => onDateSelect(day)}
            >
              {day.getDate()}
            </button>
          ))}
        </div>
      </section>

      <nav className="sidebar-nav" aria-label="主要导航">
        <p className="sidebar-label">日历</p>
        {navigation.slice(0, 3).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={activeSection === id ? "active" : ""}
            onClick={() => onSectionChange(id)}
          >
            <Icon size={17} strokeWidth={1.8} />
            <span>{label}</span>
            {id === "all" && stats.pendingCount > 0 ? <em>{stats.pendingCount}</em> : null}
          </button>
        ))}
        <p className="sidebar-label">管理</p>
        {navigation.slice(3).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={activeSection === id ? "active" : ""}
            onClick={() => onSectionChange(id)}
          >
            <Icon size={17} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-summary">
        <CheckCircle2 size={17} />
        <div>
          <strong>{stats.completedThisMonth}</strong>
          <span>本月已完成</span>
        </div>
      </div>
    </aside>
  );
}
