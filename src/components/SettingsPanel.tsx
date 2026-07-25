import { BellRing, Contrast, Gauge, MoonStar, PlayCircle, Power, SunMedium } from "lucide-react";
import { useState } from "react";
import type { AppSettings, ThemeMode } from "../types";

interface SettingsPanelProps {
  settings: AppSettings;
  onChange: (settings: AppSettings) => Promise<void>;
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      className={`toggle ${checked ? "on" : ""}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function SettingsPanel({ settings, onChange }: SettingsPanelProps) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const apply = async (next: AppSettings) => {
    if (working) return;
    setWorking(true);
    setError("");
    try {
      await onChange(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setWorking(false);
    }
  };
  const setTheme = (theme: ThemeMode) => void apply({ ...settings, theme });
  return (
    <section className="content-page settings-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">偏好设置</span>
          <h1>设置</h1>
          <p>让提醒和界面更适合你的节奏。</p>
        </div>
      </header>

      <div className="settings-card">
        <div className="settings-section-title">
          <MoonStar size={18} />
          <div>
            <strong>外观</strong>
            <span>切换液态玻璃的明暗表现</span>
          </div>
        </div>
        <div className="theme-picker">
          <button
            className={settings.theme === "system" ? "selected" : ""}
            disabled={working}
            onClick={() => setTheme("system")}
          >
            <Contrast size={20} />
            <span>跟随系统</span>
          </button>
          <button
            className={settings.theme === "light" ? "selected" : ""}
            disabled={working}
            onClick={() => setTheme("light")}
          >
            <SunMedium size={20} />
            <span>浅色</span>
          </button>
          <button
            className={settings.theme === "dark" ? "selected" : ""}
            disabled={working}
            onClick={() => setTheme("dark")}
          >
            <MoonStar size={20} />
            <span>深色</span>
          </button>
        </div>
        <SettingRow
          icon={Contrast}
          title="减少透明度"
          description="使用更实的背景，提高可读性"
          control={
            <Toggle
              checked={settings.reduceTransparency}
              disabled={working}
              label="减少透明度"
              onChange={(value) => void apply({ ...settings, reduceTransparency: value })}
            />
          }
        />
        <SettingRow
          icon={PlayCircle}
          title="减少动态效果"
          description="以短暂淡入替代位移与弹簧动效"
          control={
            <Toggle
              checked={settings.reduceMotion}
              disabled={working}
              label="减少动态效果"
              onChange={(value) => void apply({ ...settings, reduceMotion: value })}
            />
          }
        />
      </div>

      <div className="settings-card">
        <div className="settings-section-title">
          <BellRing size={18} />
          <div>
            <strong>提醒</strong>
            <span>控制后台提醒与声音</span>
          </div>
        </div>
        <SettingRow
          icon={Power}
          title="登录后自动启动"
          description="随 Windows 登录静默进入托盘"
          control={
            <Toggle
              checked={settings.autostartEnabled}
              disabled={working}
              label="登录后自动启动"
              onChange={(value) => void apply({ ...settings, autostartEnabled: value })}
            />
          }
        />
        <SettingRow
          icon={BellRing}
          title="提醒声音"
          description="弹出中央提醒时播放简短提示音"
          control={
            <Toggle
              checked={settings.soundEnabled}
              disabled={working}
              label="提醒声音"
              onChange={(value) => void apply({ ...settings, soundEnabled: value })}
            />
          }
        />
        <SettingRow
          icon={Gauge}
          title="暂停提醒"
          description="时间仍继续计算，恢复后补报"
          control={
            <Toggle
              checked={settings.remindersPaused}
              disabled={working}
              label="暂停提醒"
              onChange={(value) => void apply({ ...settings, remindersPaused: value })}
            />
          }
        />
        <SettingRow
          icon={Gauge}
          title="时间点提醒超时"
          description="弹窗无人处理后记录为错过"
          control={
            <select
              className="settings-select"
              value={settings.pointReminderTimeoutSeconds}
              disabled={working}
              aria-label="时间点提醒超时"
              onChange={(event) =>
                void apply({
                  ...settings,
                  pointReminderTimeoutSeconds: Number(event.target.value) as 30 | 60 | 120,
                })
              }
            >
              <option value={30}>30 秒</option>
              <option value={60}>60 秒</option>
              <option value={120}>120 秒</option>
            </select>
          }
        />
      </div>

      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}

      <p className="settings-footnote">豆米 0.2.0 · 数据仅保存在这台电脑</p>
    </section>
  );
}

function SettingRow({
  icon: Icon,
  title,
  description,
  control,
}: {
  icon: typeof BellRing;
  title: string;
  description: string;
  control: React.ReactNode;
}) {
  return (
    <div className="setting-row">
      <Icon size={18} />
      <div>
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      {control}
    </div>
  );
}
