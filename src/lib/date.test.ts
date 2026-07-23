import { describe, expect, it } from "vitest";
import {
  dateKey,
  formatSystemClock,
  fromDateAndTime,
  getSystemTimeZone,
  monthGrid,
  roundMinutes,
  startOfWeekMonday,
  timeKey,
} from "./date";

describe("date helpers", () => {
  it("builds a 42-day Monday-first month grid", () => {
    const grid = monthGrid(new Date(2026, 6, 1));
    expect(grid).toHaveLength(42);
    expect(grid[0].getDay()).toBe(1);
    expect(dateKey(grid[0])).toBe("2026-06-29");
  });

  it("finds the Monday for Sunday", () => {
    expect(dateKey(startOfWeekMonday(new Date(2026, 6, 5)))).toBe("2026-06-29");
  });

  it("combines and rounds local date time", () => {
    const timestamp = fromDateAndTime("2026-07-22", "09:08");
    expect(dateKey(timestamp)).toBe("2026-07-22");
    expect(timeKey(roundMinutes(timestamp))).toBe("09:15");
  });

  it("formats the same instant in the selected system time zone", () => {
    const timestamp = Date.UTC(2026, 6, 23, 4, 5, 6);

    expect(formatSystemClock(timestamp, "UTC").time).toBe("04:05:06");
    expect(formatSystemClock(timestamp, "Asia/Shanghai").time).toBe("12:05:06");
    expect(getSystemTimeZone()).not.toHaveLength(0);
  });
});
