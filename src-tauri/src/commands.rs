use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

use crate::{
    error::AppResult,
    models::{
        ActivityRecord, AppSettings, PaginatedItems, ReminderPayload, ReminderResponseInput,
        RoutineCycleSummary, RoutineStartResult, RoutineTemplate, SaveItemInput,
        SaveRoutineTemplateInput, ScheduledItem, SidebarStats,
    },
    platform,
    point_reminders::{
        PointReminderDefinition, PointReminderOccurrence, PointReminderPayload,
        PointReminderResponseInput, SavePointReminderInput,
    },
    schedule_series::{SaveScheduleSeriesInput, ScheduleSeries},
    schedule_series_db::{
        CalendarEntry, SaveScheduleOccurrenceInput, ScheduleMutationResult, SkipCalendarEntryInput,
    },
    scheduler::{self, AppState},
    window_frame::{self, WindowFrameKind},
};

#[tauri::command(rename_all = "camelCase")]
pub fn list_items(
    state: State<'_, AppState>,
    range_start: i64,
    range_end: i64,
) -> AppResult<Vec<ScheduledItem>> {
    state.db.list_items(range_start, range_end)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_items_page(
    state: State<'_, AppState>,
    mode: String,
    offset: i64,
    limit: i64,
) -> AppResult<PaginatedItems> {
    state
        .db
        .list_items_page(&mode, offset, limit, chrono::Utc::now().timestamp_millis())
}

#[tauri::command(rename_all = "camelCase")]
pub fn get_sidebar_stats(
    state: State<'_, AppState>,
    month_start: i64,
    month_end: i64,
) -> AppResult<SidebarStats> {
    state.db.get_sidebar_stats(month_start, month_end)
}

#[tauri::command]
pub fn save_item(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveItemInput,
) -> AppResult<ScheduledItem> {
    let mutation = state.db.save_item_mutation(input)?;
    scheduler::invalidate_items(&app, &mutation.affected_item_ids)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(mutation.item)
}

#[tauri::command(rename_all = "camelCase")]
pub fn delete_item(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    routine_update_scope: Option<String>,
) -> AppResult<()> {
    let affected = state.db.delete_item(&id, routine_update_scope.as_deref())?;
    scheduler::invalidate_items(&app, &affected)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

#[tauri::command]
pub fn set_item_status(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> AppResult<()> {
    state.db.set_item_status(&id, &status)?;
    scheduler::invalidate_items(&app, &[id])?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

#[tauri::command]
pub fn list_routine_templates(state: State<'_, AppState>) -> AppResult<Vec<RoutineTemplate>> {
    state.db.list_templates()
}

#[tauri::command]
pub fn save_routine_template(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveRoutineTemplateInput,
) -> AppResult<RoutineTemplate> {
    let template = state.db.save_template(input)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(template)
}

#[tauri::command]
pub fn delete_routine_template(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    state.db.delete_template(&id)?;
    let _ = app.emit("data:changed", ());
    Ok(())
}

#[tauri::command]
pub fn start_routine(
    app: AppHandle,
    state: State<'_, AppState>,
    template_id: String,
) -> AppResult<RoutineStartResult> {
    let result = state
        .db
        .start_routine(&template_id, chrono::Utc::now().timestamp_millis())?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(result)
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_routine_cycles(
    state: State<'_, AppState>,
    range_start: i64,
    range_end: i64,
) -> AppResult<Vec<RoutineCycleSummary>> {
    state.db.list_routine_cycles(
        range_start,
        range_end,
        chrono::Utc::now().timestamp_millis(),
    )
}

#[tauri::command]
pub fn list_activities(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> AppResult<Vec<ActivityRecord>> {
    state.db.list_activities(limit.unwrap_or(100))
}

/// 清理用户勾选的通知记录。
#[tauri::command]
pub fn delete_activity_records(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> AppResult<usize> {
    let deleted = state.db.delete_activity_records(&ids)?;
    let _ = app.emit("data:changed", ());
    Ok(deleted)
}

/// 清空通知中心的全部展示记录。
#[tauri::command]
pub fn clear_activity_records(app: AppHandle, state: State<'_, AppState>) -> AppResult<usize> {
    let deleted = state.db.clear_activity_records()?;
    let _ = app.emit("data:changed", ());
    Ok(deleted)
}

/// 查询重复日程系列定义。
#[tauri::command(rename_all = "camelCase")]
pub fn list_schedule_series(
    state: State<'_, AppState>,
    include_archived: bool,
) -> AppResult<Vec<ScheduleSeries>> {
    state.db.list_schedule_series(include_archived)
}

/// 创建或更新重复日程系列，并立即唤醒调度器重算。
#[tauri::command]
pub fn save_schedule_series(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveScheduleSeriesInput,
) -> AppResult<ScheduleSeries> {
    let series = state
        .db
        .save_schedule_series(input, chrono::Utc::now().timestamp_millis())?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(series)
}

/// 按“仅本次 / 本次及以后 / 整个系列”修改一个 occurrence。
#[tauri::command]
pub fn save_schedule_occurrence(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveScheduleOccurrenceInput,
) -> AppResult<ScheduleMutationResult> {
    let result = state
        .db
        .save_schedule_occurrence(input, chrono::Utc::now().timestamp_millis())?;
    scheduler::invalidate_items(&app, &result.affected_item_ids)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(result)
}

/// 删除普通日程，或按范围删除重复日程 occurrence。
#[tauri::command(rename_all = "camelCase")]
pub fn delete_schedule_item(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: Option<String>,
    series_id: Option<String>,
    original_start_at: Option<i64>,
    scope: String,
) -> AppResult<()> {
    let affected = state.db.delete_schedule_item(
        item_id.as_deref(),
        series_id.as_deref(),
        original_start_at,
        &scope,
        chrono::Utc::now().timestamp_millis(),
    )?;
    scheduler::invalidate_items(&app, &affected)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

/// 返回真实日程、重复系列和日常计划合并去重后的月历条目。
#[tauri::command(rename_all = "camelCase")]
pub fn list_calendar_entries(
    state: State<'_, AppState>,
    range_start: i64,
    range_end: i64,
) -> AppResult<Vec<CalendarEntry>> {
    state.db.list_calendar_entries(range_start, range_end)
}

/// 跳过统一日程中的单个真实条目或预览 occurrence。
#[tauri::command]
pub fn skip_calendar_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SkipCalendarEntryInput,
) -> AppResult<()> {
    let affected = state
        .db
        .skip_calendar_entry(input, chrono::Utc::now().timestamp_millis())?;
    scheduler::invalidate_items(&app, &affected)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    state.db.get_settings()
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    state.db.save_settings(&settings)?;
    if !cfg!(debug_assertions) {
        platform::sync_autostart(&settings)?;
    }
    state.wake_scheduler();
    let _ = app.emit("settings:changed", settings.clone());
    Ok(settings)
}

/// 查询时间点提醒定义，默认不包含已经归档的记录。
#[tauri::command(rename_all = "camelCase")]
pub fn list_point_reminders(
    state: State<'_, AppState>,
    include_archived: bool,
) -> AppResult<Vec<PointReminderDefinition>> {
    state.db.list_point_reminders(include_archived)
}

/// 创建或更新时间点提醒，并使调度器立即按新规则重新计算。
#[tauri::command]
pub fn save_point_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SavePointReminderInput,
) -> AppResult<PointReminderDefinition> {
    let reminder = state
        .db
        .save_point_reminder(input, chrono::Utc::now().timestamp_millis())?;
    scheduler::invalidate_point_reminders(&app, std::slice::from_ref(&reminder.id))?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(reminder)
}

/// 归档时间点提醒；历史完成、错过和稍后提醒记录会继续保留。
#[tauri::command]
pub fn delete_point_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    state
        .db
        .archive_point_reminder(&id, chrono::Utc::now().timestamp_millis())?;
    scheduler::invalidate_point_reminders(&app, &[id])?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

/// 查询指定时间范围内的时间点提醒 occurrence。
#[tauri::command(rename_all = "camelCase")]
pub fn list_point_occurrences(
    state: State<'_, AppState>,
    range_start: i64,
    range_end: i64,
    reminder_id: Option<String>,
) -> AppResult<Vec<PointReminderOccurrence>> {
    state
        .db
        .list_point_occurrences(range_start, range_end, reminder_id.as_deref())
}

/// 返回提醒窗口中当前正在展示的时间点提醒。
#[tauri::command]
pub fn get_current_point_reminder(
    state: State<'_, AppState>,
) -> AppResult<Option<PointReminderPayload>> {
    Ok(state
        .point_current
        .lock()
        .map_err(|_| "当前时间点提醒锁已损坏".to_string())?
        .as_ref()
        .map(|entry| entry.payload.clone()))
}

/// 完成或稍后处理单次 occurrence，不改变其所属定义的后续重复计划。
#[tauri::command]
pub fn respond_point_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    input: PointReminderResponseInput,
) -> AppResult<()> {
    let now = chrono::Utc::now().timestamp_millis();
    match input.action.as_str() {
        "completed" => {
            let occurrence_id = input
                .occurrence_id
                .as_deref()
                .ok_or_else(|| "缺少时间点提醒 occurrence ID".to_string())?;
            state.db.complete_point_occurrence(occurrence_id, now)?;
        }
        "snoozed" => {
            let occurrence_id = input
                .occurrence_id
                .as_deref()
                .ok_or_else(|| "缺少时间点提醒 occurrence ID".to_string())?;
            state.db.snooze_point_occurrence(
                occurrence_id,
                input.snooze_minutes.unwrap_or(10),
                now,
            )?;
        }
        "skipped" => {
            state.db.skip_point_occurrence(
                input.occurrence_id.as_deref(),
                input.reminder_id.as_deref(),
                input.due_at,
                now,
            )?;
        }
        _ => return Err("无效的时间点提醒操作".into()),
    }
    if let Some(occurrence_id) = input.occurrence_id.as_deref() {
        scheduler::clear_point_current(&app, occurrence_id)?;
    }
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

/// 在拖动滑块期间暂停或恢复当前提醒的超时计时。
#[tauri::command(rename_all = "camelCase")]
pub fn set_point_reminder_interaction(
    app: AppHandle,
    occurrence_id: String,
    active: bool,
) -> AppResult<()> {
    scheduler::set_point_interaction(&app, &occurrence_id, active)
}

#[tauri::command]
pub fn get_current_reminder(state: State<'_, AppState>) -> AppResult<Option<ReminderPayload>> {
    Ok(state
        .current
        .lock()
        .map_err(|_| "当前提醒锁已损坏".to_string())?
        .as_ref()
        .map(|entry| entry.payload.clone()))
}

#[tauri::command]
pub fn respond_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ReminderResponseInput,
) -> AppResult<()> {
    let processed_item_id = match input.action.as_str() {
        "understood" => {
            let item = state.db.acknowledge_reminder(&input.event_id)?;
            let _ = app
                .notification()
                .builder()
                .title(&item.title)
                .body(format!(
                    "{} – {}",
                    format_time(item.start_at),
                    format_time(item.end_at)
                ))
                .show();
            item.id
        }
        "completed" => {
            let item = state.db.finish_reminder(&input.event_id, "completed")?;
            item.id
        }
        "overdue" => {
            let item = state.db.finish_reminder(&input.event_id, "overdue")?;
            item.id
        }
        "deferred" => {
            let item = state
                .db
                .defer_reminder(&input.event_id, input.defer_minutes.unwrap_or(10))?;
            item.id
        }
        _ => return Err("无效的提醒操作".into()),
    };
    if input.action != "understood" {
        scheduler::discard_queued_for_item(&state, &processed_item_id)?;
    }
    scheduler::clear_current(&app, &input.event_id)?;
    state.wake_scheduler();
    let _ = app.emit("data:changed", ());
    Ok(())
}

#[tauri::command]
pub fn window_control(window: tauri::WebviewWindow, action: String) -> AppResult<()> {
    match action.as_str() {
        "close" => window.destroy().map_err(|error| error.to_string()),
        "minimize" => window.minimize().map_err(|error| error.to_string()),
        "toggle_maximize" => {
            if window.is_maximized().map_err(|error| error.to_string())? {
                window.unmaximize().map_err(|error| error.to_string())
            } else {
                window.maximize().map_err(|error| error.to_string())
            }
        }
        "start_dragging" => window.start_dragging().map_err(|error| error.to_string()),
        _ => Err("无效的窗口操作".into()),
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    match WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("豆米")
        .inner_size(1280.0, 800.0)
        .min_inner_size(960.0, 640.0)
        .center()
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .resizable(true)
        .build()
    {
        Ok(window) => {
            window_frame::configure(&window, WindowFrameKind::Main);
            let _ = window.show();
            let _ = window.set_focus();
        }
        Err(error) => {
            log::error!("failed to create main window: {error}");
        }
    }
}

fn format_time(timestamp: i64) -> String {
    use chrono::TimeZone;
    chrono::Local
        .timestamp_millis_opt(timestamp)
        .single()
        .map(|date| date.format("%H:%M").to_string())
        .unwrap_or_else(|| "--:--".into())
}
