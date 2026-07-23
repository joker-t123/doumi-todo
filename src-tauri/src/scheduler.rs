use std::{collections::VecDeque, sync::Arc, time::Duration};

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::Notify;

use crate::{db::Database, models::ReminderPayload};

#[derive(Clone)]
pub struct CurrentReminder {
    pub payload: ReminderPayload,
    pub shown_at: i64,
}

pub struct AppState {
    pub db: Arc<Database>,
    pub wake: Arc<Notify>,
    pub queue: std::sync::Mutex<VecDeque<crate::models::DueReminder>>,
    pub current: std::sync::Mutex<Option<CurrentReminder>>,
    pub quitting: std::sync::atomic::AtomicBool,
}

impl AppState {
    pub fn new(db: Database) -> Self {
        Self {
            db: Arc::new(db),
            wake: Arc::new(Notify::new()),
            queue: std::sync::Mutex::new(VecDeque::new()),
            current: std::sync::Mutex::new(None),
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
    let created_cycle = state.db.ensure_routine_cycle(now)?;
    if created_cycle.is_some() {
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
        replace_acknowledgement_with_final(app)?;
        expire_current_if_needed(app, now)?;
        show_next(app)?;
    }

    let next_due = state.db.next_pending_due()?;
    let current_expiry = state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())?
        .as_ref()
        .filter(|current| current.payload.phase == "final")
        .map(|current| current.shown_at + 60_000);

    let wake_at = match (next_due, current_expiry) {
        (Some(left), Some(right)) => Some(left.min(right)),
        (Some(value), None) | (None, Some(value)) => Some(value),
        (None, None) => None,
    };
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

pub fn show_next(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    {
        let current = state
            .current
            .lock()
            .map_err(|_| "当前提醒锁已损坏".to_string())?;
        if current.is_some() {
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
    let Some(next) = next else {
        return Ok(());
    };
    let now = chrono::Utc::now().timestamp_millis();
    state.db.mark_showing(&next.event_id, now)?;
    let payload = ReminderPayload {
        event_id: next.event_id,
        item: next.item,
        phase: next.phase,
        due_at: next.due_at,
        queue_remaining: remaining,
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
            .is_some();
        if !has_next {
            if let Some(window) = app.get_webview_window("reminder") {
                let _ = window.destroy();
            }
        }
    }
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
