use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledItem {
    pub id: String,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
    pub status: String,
    pub source: String,
    pub cycle_id: Option<String>,
    pub block_id: Option<String>,
    pub series_id: Option<String>,
    pub original_start_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveItemInput {
    pub id: Option<String>,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
    pub routine_update_scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineBlock {
    pub id: String,
    pub title: String,
    pub duration_minutes: i64,
    pub position: i64,
    pub color: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineTemplate {
    pub id: String,
    pub name: String,
    pub weekdays: Vec<u32>,
    pub anchor_mode: String,
    pub fixed_start: Option<String>,
    pub end_date: Option<String>,
    pub enabled: bool,
    pub blocks: Vec<RoutineBlock>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineCycleSummary {
    pub id: String,
    pub template_id: String,
    pub service_date: String,
    pub anchor_at: i64,
    pub end_at: i64,
    pub status: String,
    pub item_count: i64,
    pub start_reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineStartResult {
    pub outcome: String,
    pub cycle: RoutineCycleSummary,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedItems {
    pub items: Vec<ScheduledItem>,
    pub total: i64,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarStats {
    pub pending_count: i64,
    pub completed_this_month: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRoutineBlockInput {
    pub id: Option<String>,
    pub title: String,
    pub duration_minutes: i64,
    pub color: String,
    pub notes: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRoutineTemplateInput {
    pub id: Option<String>,
    pub name: String,
    pub weekdays: Vec<u32>,
    pub anchor_mode: String,
    pub fixed_start: Option<String>,
    pub end_date: Option<String>,
    pub enabled: bool,
    pub blocks: Vec<SaveRoutineBlockInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityRecord {
    pub id: String,
    pub item_id: Option<String>,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub occurred_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub reduce_transparency: bool,
    pub reduce_motion: bool,
    pub sound_enabled: bool,
    pub point_reminder_timeout_seconds: u64,
    pub autostart_enabled: bool,
    pub reminders_paused: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            reduce_transparency: false,
            reduce_motion: false,
            sound_enabled: true,
            point_reminder_timeout_seconds: 60,
            autostart_enabled: true,
            reminders_paused: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderPayload {
    pub event_id: String,
    pub item: ScheduledItem,
    pub phase: String,
    pub due_at: i64,
    pub queue_remaining: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderResponseInput {
    pub event_id: String,
    pub action: String,
    pub defer_minutes: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct DueReminder {
    pub event_id: String,
    pub phase: String,
    pub due_at: i64,
    pub item: ScheduledItem,
}
