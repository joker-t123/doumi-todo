import { Timer } from "lucide-react";
import { dateKey, timeKey } from "../lib/date";

export type DurationPreset = "30" | "60" | "custom";

interface DurationPickerProps {
  durationMinutes: number;
  preset: DurationPreset;
  endAt: number;
  removable: boolean;
  onChange: (durationMinutes: number) => void;
  onPresetChange: (preset: DurationPreset) => void;
  onRemove: () => void;
}

function clampInteger(value: string, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export function DurationPicker({
  durationMinutes,
  preset,
  endAt,
  removable,
  onChange,
  onPresetChange,
  onRemove,
}: DurationPickerProps) {
  const hours = Math.floor(Math.max(0, durationMinutes) / 60);
  const minutes = Math.max(0, durationMinutes) % 60;

  const selectPreset = (next: DurationPreset) => {
    onPresetChange(next);
    if (next !== "custom") onChange(Number(next));
  };

  return (
    <section className="optional-editor-section duration-section" aria-label="持续时间">
      <div className="optional-section-heading">
        <span>
          <Timer size={16} aria-hidden="true" />
          持续时间
        </span>
        {removable ? (
          <button type="button" className="text-action" onClick={onRemove}>
            移除
          </button>
        ) : null}
      </div>
      <div className="duration-presets" role="group" aria-label="持续时间选择">
        {(["30", "60", "custom"] as DurationPreset[]).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={preset === option}
            className={preset === option ? "selected" : ""}
            onClick={() => selectPreset(option)}
          >
            {option === "30" ? "30 分钟" : option === "60" ? "1 小时" : "自定义"}
          </button>
        ))}
      </div>
      {preset === "custom" ? (
        <div className="custom-duration-inputs">
          <label>
            <span className="visually-hidden">自定义小时</span>
            <span className="number-input-with-suffix">
              <input
                aria-label="自定义小时"
                type="number"
                min={0}
                max={999}
                step={1}
                value={hours}
                onChange={(event) =>
                  onChange(clampInteger(event.target.value, 0, 999) * 60 + minutes)
                }
              />
              <span aria-hidden="true">小时</span>
            </span>
          </label>
          <label>
            <span className="visually-hidden">自定义分钟</span>
            <span className="number-input-with-suffix">
              <input
                aria-label="自定义分钟"
                type="number"
                min={0}
                max={59}
                step={1}
                value={minutes}
                onChange={(event) => onChange(hours * 60 + clampInteger(event.target.value, 0, 59))}
              />
              <span aria-hidden="true">分钟</span>
            </span>
          </label>
        </div>
      ) : null}
      <p className="duration-summary">
        预计结束于 {dateKey(endAt)} {timeKey(endAt)}
      </p>
    </section>
  );
}
