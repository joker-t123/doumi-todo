import { useEffect, useMemo, useState } from "react";
import { Clock3 } from "lucide-react";
import { formatSystemClock, getSystemTimeZone } from "../lib/date";

export function SystemClock() {
  const [now, setNow] = useState(() => Date.now());
  const [timeZone, setTimeZone] = useState(getSystemTimeZone);

  useEffect(() => {
    let timeout = 0;

    const tick = () => {
      const timestamp = Date.now();
      setNow(timestamp);
      setTimeZone(getSystemTimeZone());
      timeout = window.setTimeout(tick, 1000 - (timestamp % 1000) + 16);
    };
    const sync = () => {
      window.clearTimeout(timeout);
      tick();
    };
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") sync();
    };

    tick();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", syncWhenVisible);
    };
  }, []);

  const display = useMemo(() => formatSystemClock(now, timeZone), [now, timeZone]);

  return (
    <div
      className="system-clock"
      role="timer"
      aria-label={`系统时间 ${display.date} ${display.time}，${display.zone}`}
      title={`${display.timeZone} · 自动跟随系统时区`}
    >
      <Clock3 size={18} strokeWidth={1.8} aria-hidden="true" />
      <div className="system-clock-content">
        <time dateTime={new Date(now).toISOString()}>{display.time}</time>
        <span>
          {display.date} · {display.zone}
        </span>
      </div>
    </div>
  );
}
