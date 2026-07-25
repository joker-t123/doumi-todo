import { useEffect, useState } from "react";
import { startOfDay } from "../lib/date";

/** 返回 Windows 当前本地自然日的起点，并只在跨日或窗口重新可见时更新。 */
export function useLocalTodayStart(): number {
  const [todayStart, setTodayStart] = useState(() => startOfDay(new Date()).getTime());

  useEffect(() => {
    let midnightTimer = 0;

    /** 同步本地自然日起点，并把下一次更新安排在下一天开始之后。 */
    const syncToday = () => {
      window.clearTimeout(midnightTimer);
      if (document.visibilityState !== "visible") return;

      const now = new Date();
      setTodayStart(startOfDay(now).getTime());
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      midnightTimer = window.setTimeout(syncToday, Math.max(1_000, nextMidnight - Date.now() + 50));
    };

    /** 页面隐藏时停止计时，恢复可见时立即校准系统日期。 */
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") syncToday();
      else window.clearTimeout(midnightTimer);
    };

    syncToday();
    window.addEventListener("focus", syncToday);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      window.clearTimeout(midnightTimer);
      window.removeEventListener("focus", syncToday);
      document.removeEventListener("visibilitychange", syncWhenVisible);
    };
  }, []);

  return todayStart;
}
