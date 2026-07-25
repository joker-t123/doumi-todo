import type { RepeatPreset } from "../types";
import { presetWeekdays } from "../lib/scheduleRecurrence";

const PRESETS: Array<[RepeatPreset, string]> = [
  ["once", "不重复"],
  ["daily", "每天"],
  ["weekdays", "工作日"],
  ["weekends", "周末"],
  ["single_weekend", "单周末"],
];

const WEEKDAY_OPTIONS = [
  ["一", "周一", 1],
  ["二", "周二", 2],
  ["三", "周三", 3],
  ["四", "周四", 4],
  ["五", "周五", 5],
  ["六", "周六", 6],
  ["日", "周日", 0],
] as const;

/** 根据星期组合判断应高亮的快捷项，任意组合保留为自选。 */
function inferPreset(weekdays: number[]): Exclude<RepeatPreset, "once"> {
  const normalized = [...new Set(weekdays)].sort((a, b) => a - b).join(",");
  if (normalized === "0,1,2,3,4,5,6") return "daily";
  if (normalized === "1,2,3,4,5") return "weekdays";
  if (normalized === "0,6") return "weekends";
  if (normalized === "0" || normalized === "6") return "single_weekend";
  return "custom";
}

interface RepeatRulePickerProps {
  value: RepeatPreset;
  weekdays: number[];
  allowOnce?: boolean;
  label?: string;
  onChange: (value: RepeatPreset, weekdays: number[]) => void;
}

/** 提供日程与提醒共用的可见重复规则选择器。 */
export function RepeatRulePicker({
  value,
  weekdays,
  allowOnce = true,
  label = "重复方式",
  onChange,
}: RepeatRulePickerProps) {
  const presets = allowOnce ? PRESETS : PRESETS.filter(([preset]) => preset !== "once");
  const activeWeekdays = value === "once" ? [] : weekdays;
  /** 应用快捷项时同步更新星期圆角开关。 */
  const applyPreset = (preset: RepeatPreset) => {
    if (preset === "once") {
      onChange("once", []);
      return;
    }
    if (preset === "single_weekend") {
      const selectedWeekend = activeWeekdays.length === 1 && activeWeekdays[0] === 0 ? 0 : 6;
      onChange("single_weekend", [selectedWeekend]);
      return;
    }
    onChange(preset, presetWeekdays(preset));
  };

  /** 单独切换星期时自动匹配每天、工作日、周末或单周末快捷状态。 */
  const toggleWeekday = (weekday: number) => {
    const nextWeekdays = activeWeekdays.includes(weekday)
      ? activeWeekdays.filter((day) => day !== weekday)
      : [...activeWeekdays, weekday];
    const normalized = [...new Set(nextWeekdays)].sort((a, b) => a - b);
    onChange(inferPreset(normalized), normalized);
  };

  return (
    <fieldset className="repeat-rule-picker">
      <legend>{label}</legend>
      <div className="repeat-presets" role="group" aria-label={`${label}快捷选择`}>
        {presets.map(([preset, text]) => (
          <button
            key={preset}
            type="button"
            aria-pressed={value === preset}
            className={`repeat-preset ${value === preset ? "selected" : ""}`}
            onClick={() => applyPreset(preset)}
          >
            {text}
          </button>
        ))}
      </div>
      <div className="weekday-switches" role="group" aria-label="适用星期">
        <span>适用星期</span>
        <div>
          {WEEKDAY_OPTIONS.map(([text, accessibleName, weekday]) => (
            <button
              key={weekday}
              type="button"
              aria-label={accessibleName}
              aria-pressed={activeWeekdays.includes(weekday)}
              className={activeWeekdays.includes(weekday) ? "selected" : ""}
              onClick={() => toggleWeekday(weekday)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      {value === "single_weekend" ? (
        <div className="single-weekend-choice" role="radiogroup" aria-label="选择单周末日期">
          <span>这周休哪一天</span>
          <div>
            {[6, 0].map((weekday) => (
              <button
                key={weekday}
                type="button"
                role="radio"
                aria-checked={activeWeekdays[0] === weekday}
                aria-label={`单周末选择${weekday === 6 ? "周六" : "周日"}`}
                className={activeWeekdays[0] === weekday ? "selected" : ""}
                onClick={() => onChange("single_weekend", [weekday])}
              >
                {weekday === 6 ? "周六" : "周日"}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
