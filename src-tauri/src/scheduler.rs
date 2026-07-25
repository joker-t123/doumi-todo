use std::{collections::VecDeque, sync::Arc, time::Duration};

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::Notify;

use crate::{
    db::Database,
    models::ReminderPayload,
    point_reminders::{DuePointReminder, PointReminderPayload},
};

#[derive(Clone)]
pub struct CurrentReminder {
    pub payload: ReminderPayload,
    pub shown_at: i64,
}

/// 当前正在展示的时间点提醒及其展示时间。
#[derive(Clone)]
pub struct CurrentPointReminder {
    pub payload: PointReminderPayload,
    pub expires_at: i64,
    pub interaction_started_at: Option<i64>,
}

pub struct AppState {
    pub db: Arc<Database>,
    pub wake: Arc<Notify>,
    pub queue: std::sync::Mutex<VecDeque<crate::models::DueReminder>>,
    pub current: std::sync::Mutex<Option<CurrentReminder>>,
    pub point_queue: std::sync::Mutex<VecDeque<DuePointReminder>>,
    pub point_current: std::sync::Mutex<Option<CurrentPointReminder>>,
    pub quitting: std::sync::atomic::AtomicBool,
}

impl AppState {
    pub fn new(db: Database) -> Self {
        Self {
            db: Arc::new(db),
            wake: Arc::new(Notify::new()),
            queue: std::sync::Mutex::new(VecDeque::new()),
            current: std::sync::Mutex::new(None),
            point_queue: std::sync::Mutex::new(VecDeque::new()),
            point_current: std::sync::Mutex::new(None),
            quitting: std::sync::atomic::AtomicBool::new(false),
        }
    }

    pub fn wake_scheduler(&self) {
        self.wake.notify_one();
    }
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            let sleep_duration = match tick(&app).await {
                Ok(duration) => duration,
                Err(error) => {
                    log::error!("scheduler tick failed: {error}");
                    Duration::from_secs(30)
                }
            };
            let state = app.state::<AppState>();
            tokio::select! {
                _ = tokio::time::sleep(sleep_duration) => {},
                _ = state.wake.notified() => {},
            }
        }
    });
}

async fn tick(app: &AppHandle) -> Result<Duration, String> {
    let now = chrono::Utc::now().timestamp_millis();
    let state = app.state::<AppState>();
    // 重复日程只在临近触发时物化，避免提前写入大量未来实例。
    let materialized_series = state.db.materialize_due_schedule_series(now)?;
    let created_cycle = state.db.ensure_routine_cycle(now)?;
    if created_cycle.is_some() || materialized_series > 0 {
        let _ = app.emit("data:changed", ());
    }

    let settings = state.db.get_settings()?;
    if !settings.reminders_paused {
        let due = state.db.take_due_reminders(now)?;
        if !due.is_empty() {
            let mut queue = state
                .queue
                .lock()
                .map_err(|_| "提醒队列锁已损坏".to_string())?;
            queue.extend(due);
        }
        let due_points = state.db.take_due_point_reminders(
            now,
            settings.point_reminder_timeout_seconds as i64,
            settings.sound_enabled,
        )?;
        if !due_points.is_empty() {
            let mut queue = state
                .point_queue
                .lock()
                .map_err(|_| "时间点提醒队列锁已损坏".to_string())?;
            queue.extend(due_points);
        }
        replace_acknowledgement_with_final(app)?;
        expire_current_if_needed(app, now)?;
        expire_point_current_if_needed(app, now, settings.point_reminder_timeout_seconds)?;
        show_next(app)?;
    }

    let next_due = state.db.next_pending_due()?;
    let next_point_due = state.db.next_pending_point_due()?;
    let next_series_due = state.db.next_schedule_series_due()?;
    let current_expiry = state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())?
        .as_ref()
        .filter(|current| current.payload.phase == "final")
        .map(|current| current.shown_at + 60_000);
    let point_expiry = state
        .point_current
        .lock()
        .map_err(|_| "当前时间点提醒锁已损坏".to_string())?
        .as_ref()
        .filter(|current| current.interaction_started_at.is_none())
        .map(|current| current.expires_at);

    let wake_at = [
        next_due,
        next_point_due,
        next_series_due,
        current_expiry,
        point_expiry,
    ]
    .into_iter()
    .flatten()
    .min();
    let milliseconds = wake_at
        .map(|timestamp| (timestamp - now).clamp(250, 60_000))
        .unwrap_or(60_000);
    Ok(Duration::from_millis(milliseconds as u64))
}

fn replace_acknowledgement_with_final(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let current = state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())?
        .clone();
    let Some(current) = current.filter(|entry| entry.payload.phase == "acknowledge") else {
        return Ok(());
    };
    let replacement = {
        let mut queue = state
            .queue
            .lock()
            .map_err(|_| "提醒队列锁已损坏".to_string())?;
        let position = queue.iter().position(|candidate| {
            candidate.phase == "final" && candidate.item.id == current.payload.item.id
        });
        position.and_then(|index| queue.remove(index))
    };
    let Some(replacement) = replacement else {
        return Ok(());
    };
    state.db.supersede_reminder(&current.payload.event_id)?;
    *state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())? = None;
    state
        .queue
        .lock()
        .map_err(|_| "提醒队列锁已损坏".to_string())?
        .push_front(replacement);
    Ok(())
}

fn expire_current_if_needed(app: &AppHandle, now: i64) -> Result<(), String> {
    let state = app.state::<AppState>();
    let expired_event = {
        let current = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?;
        current
            .as_ref()
            .filter(|entry| entry.payload.phase == "final" && now - entry.shown_at >= 60_000)
            .map(|entry| entry.payload.event_id.clone())
    };
    if let Some(event_id) = expired_event {
        state.db.finish_reminder(&event_id, "overdue")?;
        clear_current(app, &event_id)?;
        let _ = app.emit("data:changed", ());
    }
    Ok(())
}

/// 在达到全局超时时间后，将当前时间点提醒记为错过。
fn expire_point_current_if_needed(
    app: &AppHandle,
    now: i64,
    timeout_seconds: u64,
) -> Result<(), String> {
    let state = app.state::<AppState>();
    let expired_occurrence = {
        let current = state
            .point_current
            .lock()
            .map_err(|_| "当前时间点提醒锁已损坏".to_string())?;
        current
            .as_ref()
            .filter(|entry| {
                entry.interaction_started_at.is_none()
                    && now >= entry.expires_at
                    && timeout_seconds > 0
            })
            .map(|entry| entry.payload.occurrence.id.clone())
    };
    if let Some(occurrence_id) = expired_occurrence {
        state.db.miss_point_occurrence(&occurrence_id, now)?;
        clear_point_current(app, &occurrence_id)?;
        let _ = app.emit("data:changed", ());
    }
    Ok(())
}

pub fn show_next(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    {
        let current = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?;
        let point_current = state
            .point_current
            .lock()
            .map_err(|_| "当前时间点提醒锁已损坏".to_string())?;
        if current.is_some() || point_current.is_some() {
            return Ok(());
        }
    }

    let (next, remaining) = {
        let mut queue = state
            .queue
            .lock()
            .map_err(|_| "提醒队列锁已损坏".to_string())?;
        let next = queue.pop_front();
        let remaining = queue.len();
        (next, remaining)
    };
    if let Some(next) = next {
        let now = chrono::Utc::now().timestamp_millis();
        state.db.mark_showing(&next.event_id, now)?;
        let point_queue_len = state
            .point_queue
            .lock()
            .map_err(|_| "时间点提醒队列锁已损坏".to_string())?
            .len();
        let payload = ReminderPayload {
            event_id: next.event_id,
            item: next.item,
            phase: next.phase,
            due_at: next.due_at,
            queue_remaining: remaining + point_queue_len,
        };
        *state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())? = Some(CurrentReminder {
            payload: payload.clone(),
            shown_at: now,
        });

        if let Some(window) = reminder_window(app)? {
            let _ = window.center();
            let _ = window.set_always_on_top(true);
            let _ = window.show();
            let _ = window.set_focus();
            window
                .emit("reminder:changed", Some(payload))
                .map_err(|error| error.to_string())?;
            if state.db.get_settings()?.sound_enabled {
                crate::platform::play_notification_sound();
            }
        }
        return Ok(());
    }

    let (next_point, point_remaining) = {
        let mut queue = state
            .point_queue
            .lock()
            .map_err(|_| "时间点提醒队列锁已损坏".to_string())?;
        let next = queue.pop_front();
        let remaining = queue.len();
        (next, remaining)
    };
    let Some(next_point) = next_point else {
        return Ok(());
    };
    let now = chrono::Utc::now().timestamp_millis();
    state
        .db
        .mark_point_showing(&next_point.occurrence.id, now)?;
    let schedule_queue_len = state
        .queue
        .lock()
        .map_err(|_| "提醒队列锁已损坏".to_string())?
        .len();
    let timeout_seconds = state.db.get_settings()?.point_reminder_timeout_seconds;
    let sound_enabled = next_point.sound_enabled;
    let payload = PointReminderPayload {
        occurrence: next_point.occurrence,
        queue_remaining: point_remaining + schedule_queue_len,
        timeout_seconds,
        sound_enabled,
    };
    *state
        .point_current
        .lock()
        .map_err(|_| "当前时间点提醒锁已损坏".to_string())? = Some(CurrentPointReminder {
        payload: payload.clone(),
        expires_at: now + timeout_seconds.max(1) as i64 * 1_000,
        interaction_started_at: None,
    });
    if let Some(window) = reminder_window(app)? {
        let _ = window.center();
        let _ = window.set_always_on_top(true);
        let _ = window.show();
        let _ = window.set_focus();
        window
            .emit("point-reminder:changed", Some(payload))
            .map_err(|error| error.to_string())?;
        if sound_enabled {
            crate::platform::play_notification_sound();
        }
    }
    Ok(())
}

pub fn clear_current(app: &AppHandle, event_id: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let should_clear = state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())?
        .as_ref()
        .map(|entry| entry.payload.event_id == event_id)
        .unwrap_or(false);
    if should_clear {
        *state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())? = None;
        show_next(app)?;
        let has_next = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?
            .is_some()
            || state
                .point_current
                .lock()
                .map_err(|_| "当前时间点提醒锁已损坏".to_string())?
                .is_some();
        if !has_next {
            if let Some(window) = app.get_webview_window("reminder") {
                let _ = window.destroy();
            }
        }
    }
    Ok(())
}

/// 清除当前时间点提醒并继续展示队列中的下一条。
pub fn clear_point_current(app: &AppHandle, occurrence_id: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let should_clear = state
        .point_current
        .lock()
        .map_err(|_| "当前时间点提醒锁已损坏".to_string())?
        .as_ref()
        .map(|entry| entry.payload.occurrence.id == occurrence_id)
        .unwrap_or(false);
    if should_clear {
        *state
            .point_current
            .lock()
            .map_err(|_| "当前时间点提醒锁已损坏".to_string())? = None;
        show_next(app)?;
        let has_next = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?
            .is_some()
            || state
                .point_current
                .lock()
                .map_err(|_| "当前时间点提醒锁已损坏".to_string())?
                .is_some();
        if !has_next {
            if let Some(window) = app.get_webview_window("reminder") {
                let _ = window.destroy();
            }
        }
    }
    Ok(())
}

/// 更新滑块交互状态；拖动期间暂停超时，释放后补回实际拖动时长。
pub fn set_point_interaction(
    app: &AppHandle,
    occurrence_id: &str,
    active: bool,
) -> Result<(), String> {
    let now = chrono::Utc::now().timestamp_millis();
    let state = app.state::<AppState>();
    let mut current_guard = state
        .point_current
        .lock()
        .map_err(|_| "当前时间点提醒锁已损坏".to_string())?;
    let Some(current) = current_guard
        .as_mut()
        .filter(|entry| entry.payload.occurrence.id == occurrence_id)
    else {
        return Ok(());
    };
    if active {
        current.interaction_started_at.get_or_insert(now);
    } else if let Some(started_at) = current.interaction_started_at.take() {
        current.expires_at += now.saturating_sub(started_at);
    }
    drop(current_guard);
    state.wake_scheduler();
    Ok(())
}

fn reminder_window(app: &AppHandle) -> Result<Option<WebviewWindow>, String> {
    if let Some(window) = app.get_webview_window("reminder") {
        return Ok(Some(window));
    }
    let window = WebviewWindowBuilder::new(
        app,
        "reminder",
        WebviewUrl::App("index.html?window=reminder".into()),
    )
    .title("豆米提醒")
    .inner_size(440.0, 258.0)
    .center()
    .decorations(false)
    .transparent(true)
    // Transparent always-on-top windows can expose a dark DWM backing rectangle
    // when the native shadow extends beyond a custom rounded region.
    .shadow(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .focused(true)
    .build()
    .map_err(|error| error.to_string())?;
    crate::window_frame::configure(&window, crate::window_frame::WindowFrameKind::Reminder);
    Ok(Some(window))
}

pub fn discard_queued_for_item(state: &AppState, item_id: &str) -> Result<(), String> {
    state
        .queue
        .lock()
        .map_err(|_| "提醒队列锁已损坏".to_string())?
        .retain(|entry| entry.item.id != item_id);
    Ok(())
}

pub fn invalidate_items(app: &AppHandle, item_ids: &[String]) -> Result<(), String> {
    if item_ids.is_empty() {
        return Ok(());
    }
    let state = app.state::<AppState>();
    state
        .queue
        .lock()
        .map_err(|_| "提醒队列锁已损坏".to_string())?
        .retain(|entry| !item_ids.contains(&entry.item.id));
    let should_close = {
        let mut current = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?;
        let matches = current
            .as_ref()
            .is_some_and(|entry| item_ids.contains(&entry.payload.item.id));
        if matches {
            *current = None;
        }
        matches
    };
    if should_close {
        if let Some(window) = app.get_webview_window("reminder") {
            let _ = window.destroy();
        }
        show_next(app)?;
    }
    Ok(())
}

/// 清除指定定义产生的待投递与正在展示 occurrence，供编辑和归档后重算使用。
pub fn invalidate_point_reminders(app: &AppHandle, reminder_ids: &[String]) -> Result<(), String> {
    if reminder_ids.is_empty() {
        return Ok(());
    }
    let state = app.state::<AppState>();
    state
        .point_queue
        .lock()
        .map_err(|_| "时间点提醒队列锁已损坏".to_string())?
        .retain(|entry| !reminder_ids.contains(&entry.occurrence.reminder_id));
    let should_close = {
        let mut current = state
            .point_current
            .lock()
            .map_err(|_| "当前时间点提醒锁已损坏".to_string())?;
        let matches = current
            .as_ref()
            .is_some_and(|entry| reminder_ids.contains(&entry.payload.occurrence.reminder_id));
        if matches {
            *current = None;
        }
        matches
    };
    if should_close {
        if let Some(window) = app.get_webview_window("reminder") {
            let _ = window.destroy();
        }
        show_next(app)?;
    }
    Ok(())
}
