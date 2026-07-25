import { PanelLeft, Plus } from "lucide-react";
import { api } from "../lib/api";
import { useGradientPointer } from "../hooks/useGradientPointer";

interface WindowChromeProps {
  title: string;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onCreate?: () => void;
  onError: (message: string) => void;
}

export function WindowChrome({
  title,
  sidebarCollapsed,
  onToggleSidebar,
  onCreate,
  onError,
}: WindowChromeProps) {
  const gradientPointer = useGradientPointer<HTMLButtonElement>();
  const controlWindow = async (
    action: "close" | "minimize" | "toggle_maximize" | "start_dragging",
  ) => {
    try {
      await api.windowControl(action);
    } catch (reason) {
      onError(`窗口操作失败：${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };
  return (
    <header
      className="window-chrome"
      data-tauri-drag-region
      onDoubleClick={() => void controlWindow("toggle_maximize")}
    >
      <div className="traffic-lights" aria-label="窗口控制">
        <button
          className="traffic-light close"
          aria-label="关闭到托盘"
          onClick={() => void controlWindow("close")}
        >
          <span>×</span>
        </button>
        <button
          className="traffic-light minimize"
          aria-label="最小化"
          onClick={() => void controlWindow("minimize")}
        >
          <span>−</span>
        </button>
        <button
          className="traffic-light maximize"
          aria-label="最大化或还原"
          onClick={() => void controlWindow("toggle_maximize")}
        >
          <span>↗</span>
        </button>
      </div>

      <button
        className={`chrome-icon ${sidebarCollapsed ? "is-active" : ""}`}
        aria-label="切换侧边栏"
        title="切换侧边栏"
        onClick={onToggleSidebar}
      >
        <PanelLeft size={16} strokeWidth={1.8} />
      </button>
      <div className="chrome-title" data-tauri-drag-region>
        {title}
      </div>
      {onCreate ? (
        <button
          className="chrome-icon primary"
          aria-label="新建"
          title="新建 (Ctrl+N)"
          {...gradientPointer}
          onClick={onCreate}
        >
          <Plus size={18} strokeWidth={2} />
        </button>
      ) : (
        <span className="chrome-action-spacer" aria-hidden="true" />
      )}
    </header>
  );
}
