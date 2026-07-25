use std::{collections::HashMap, path::Path};

use chrono::{Datelike, Local, NaiveDate, NaiveTime, TimeZone};
use rusqlite::{params, Connection, OptionalExtension, Row, Transaction};
use uuid::Uuid;

use crate::{
    error::{message, AppResult},
    models::{
        ActivityRecord, AppSettings, DueReminder, PaginatedItems, RoutineBlock,
        RoutineCycleSummary, RoutineStartResult, RoutineTemplate, SaveItemInput,
        SaveRoutineTemplateInput, ScheduledItem, SidebarStats,
    },
    point_reminders::{
        self, DuePointReminder, PointReminderDefinition, PointReminderOccurrence,
        SavePointReminderInput,
    },
};

pub struct Database {
    pub(crate) connection: std::sync::Mutex<Connection>,
}

pub struct ItemMutation {
    pub item: ScheduledItem,
    pub affected_item_ids: Vec<String>,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(message)?;
        }
        let connection = Connection::open(path).map_err(message)?;
        connection
            .execute_batch(
                "PRAGMA journal_mode=WAL;
                 PRAGMA synchronous=NORMAL;
                 PRAGMA foreign_keys=ON;
                 PRAGMA busy_timeout=5000;",
            )
            .map_err(message)?;
        let database = Self {
            connection: std::sync::Mutex::new(connection),
        };
        database.migrate()?;
        database.reset_inflight_reminders()?;
        Ok(database)
    }

    pub(crate) fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.connection
            .lock()
            .map_err(|_| "数据库锁已损坏".to_string())
    }

    fn migrate(&self) -> AppResult<()> {
        self.lock()?
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS scheduled_items (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    start_at INTEGER NOT NULL,
                    end_at INTEGER NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL,
                    status TEXT NOT NULL,
                    source TEXT NOT NULL,
                    cycle_id TEXT,
                    block_id TEXT,
                    series_id TEXT,
                    original_start_at INTEGER,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_items_time ON scheduled_items(start_at, end_at);
                CREATE INDEX IF NOT EXISTS idx_items_cycle ON scheduled_items(cycle_id, start_at);
                CREATE TABLE IF NOT EXISTS schedule_series (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL,
                    first_start_at INTEGER NOT NULL,
                    duration_ms INTEGER NOT NULL,
                    repeat_json TEXT NOT NULL,
                    end_date TEXT,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    next_start_at INTEGER,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL,
                    archived_at INTEGER
                );
                CREATE INDEX IF NOT EXISTS idx_schedule_series_next
                    ON schedule_series(enabled, archived_at, next_start_at);

                CREATE TABLE IF NOT EXISTS schedule_series_exceptions (
                    series_id TEXT NOT NULL REFERENCES schedule_series(id),
                    original_start_at INTEGER NOT NULL,
                    kind TEXT NOT NULL,
                    replacement_item_id TEXT,
                    created_at INTEGER NOT NULL,
                    PRIMARY KEY(series_id, original_start_at)
                );

                CREATE TABLE IF NOT EXISTS routine_templates (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    weekdays TEXT NOT NULL,
                    anchor_mode TEXT NOT NULL,
                    fixed_start TEXT,
                    end_date TEXT,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS routine_blocks (
                    id TEXT PRIMARY KEY,
                    template_id TEXT NOT NULL REFERENCES routine_templates(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    duration_minutes INTEGER NOT NULL,
                    position INTEGER NOT NULL,
                    color TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX IF NOT EXISTS idx_blocks_template ON routine_blocks(template_id, position);

                CREATE TABLE IF NOT EXISTS routine_cycles (
                    id TEXT PRIMARY KEY,
                    template_id TEXT NOT NULL REFERENCES routine_templates(id) ON DELETE CASCADE,
                    service_date TEXT NOT NULL,
                    anchor_at INTEGER NOT NULL,
                    end_at INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    start_reason TEXT NOT NULL DEFAULT 'automatic'
                );
                CREATE INDEX IF NOT EXISTS idx_cycles_date ON routine_cycles(service_date);
                CREATE INDEX IF NOT EXISTS idx_cycles_template_status ON routine_cycles(template_id,status,end_at);

                CREATE TABLE IF NOT EXISTS routine_occurrence_states (
                    template_id TEXT NOT NULL,
                    service_date TEXT NOT NULL,
                    occurrence_key TEXT NOT NULL,
                    status TEXT NOT NULL,
                    title TEXT NOT NULL,
                    start_at INTEGER NOT NULL,
                    end_at INTEGER NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY(template_id, service_date, occurrence_key)
                );
                CREATE INDEX IF NOT EXISTS idx_routine_occurrence_states_date
                    ON routine_occurrence_states(service_date);

                CREATE TABLE IF NOT EXISTS reminder_events (
                    id TEXT PRIMARY KEY,
                    item_id TEXT NOT NULL REFERENCES scheduled_items(id) ON DELETE CASCADE,
                    phase TEXT NOT NULL,
                    due_at INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    delivered_at INTEGER,
                    responded_at INTEGER,
                    response TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminder_events(status, due_at);

                CREATE TABLE IF NOT EXISTS point_reminders (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    sound_mode TEXT NOT NULL DEFAULT 'inherit',
                    schedule_json TEXT NOT NULL,
                    next_due_at INTEGER,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL,
                    archived_at INTEGER
                );
                CREATE INDEX IF NOT EXISTS idx_point_reminders_due
                    ON point_reminders(enabled, archived_at, next_due_at);

                CREATE TABLE IF NOT EXISTS point_reminder_occurrences (
                    id TEXT PRIMARY KEY,
                    reminder_id TEXT NOT NULL REFERENCES point_reminders(id),
                    title TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL,
                    due_at INTEGER NOT NULL,
                    deliver_at INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    delivered_at INTEGER,
                    responded_at INTEGER,
                    response TEXT,
                    snoozed_until INTEGER
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_point_occurrence_unique
                    ON point_reminder_occurrences(reminder_id, due_at);
                CREATE INDEX IF NOT EXISTS idx_point_occurrence_delivery
                    ON point_reminder_occurrences(status, deliver_at);
                CREATE INDEX IF NOT EXISTS idx_point_occurrence_history
                    ON point_reminder_occurrences(reminder_id, due_at DESC);

                CREATE TABLE IF NOT EXISTS activity_records (
                    id TEXT PRIMARY KEY,
                    item_id TEXT,
                    kind TEXT NOT NULL,
                    title TEXT NOT NULL,
                    detail TEXT NOT NULL,
                    occurred_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_activity_time ON activity_records(occurred_at DESC);

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                ",
            )
            .map_err(message)?;

        let connection = self.lock()?;
        let item_columns = {
            let mut statement = connection
                .prepare("PRAGMA table_info(scheduled_items)")
                .map_err(message)?;
            let columns = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            columns
        };
        if !item_columns.iter().any(|column| column == "series_id") {
            connection
                .execute_batch(
                    "ALTER TABLE scheduled_items ADD COLUMN series_id TEXT;
                     ALTER TABLE scheduled_items ADD COLUMN original_start_at INTEGER;
                     CREATE UNIQUE INDEX IF NOT EXISTS idx_items_series_occurrence
                        ON scheduled_items(series_id, original_start_at)
                        WHERE series_id IS NOT NULL AND original_start_at IS NOT NULL;",
                )
                .map_err(message)?;
        }
        connection
            .execute_batch(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_items_series_occurrence
                    ON scheduled_items(series_id, original_start_at)
                    WHERE series_id IS NOT NULL AND original_start_at IS NOT NULL;",
            )
            .map_err(message)?;
        let has_start_reason = {
            let mut statement = connection
                .prepare("PRAGMA table_info(routine_cycles)")
                .map_err(message)?;
            let columns = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            columns.iter().any(|column| column == "start_reason")
        };
        if !has_start_reason {
            connection
                .execute_batch(
                    "PRAGMA foreign_keys=OFF;
                     BEGIN IMMEDIATE;
                     CREATE TABLE routine_cycles_v2 (
                        id TEXT PRIMARY KEY,
                        template_id TEXT NOT NULL REFERENCES routine_templates(id) ON DELETE CASCADE,
                        service_date TEXT NOT NULL,
                        anchor_at INTEGER NOT NULL,
                        end_at INTEGER NOT NULL,
                        status TEXT NOT NULL,
                        start_reason TEXT NOT NULL DEFAULT 'automatic'
                     );
                     INSERT INTO routine_cycles_v2(id,template_id,service_date,anchor_at,end_at,status,start_reason)
                        SELECT id,template_id,service_date,anchor_at,end_at,status,'automatic' FROM routine_cycles;
                     DROP TABLE routine_cycles;
                     ALTER TABLE routine_cycles_v2 RENAME TO routine_cycles;
                     CREATE INDEX idx_cycles_date ON routine_cycles(service_date);
                     CREATE INDEX idx_cycles_template_status ON routine_cycles(template_id,status,end_at);
                     COMMIT;
                     PRAGMA foreign_keys=ON;",
                )
                .map_err(message)?;
        }
        let has_routine_end_date = {
            let mut statement = connection
                .prepare("PRAGMA table_info(routine_templates)")
                .map_err(message)?;
            let columns = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            columns.iter().any(|column| column == "end_date")
        };
        if !has_routine_end_date {
            connection
                .execute_batch("ALTER TABLE routine_templates ADD COLUMN end_date TEXT;")
                .map_err(message)?;
        }
        connection
            .execute(
                "UPDATE routine_cycles SET status='cancelled'
                 WHERE status<>'cancelled' AND NOT EXISTS(
                    SELECT 1 FROM scheduled_items WHERE scheduled_items.cycle_id=routine_cycles.id
                 )",
                [],
            )
            .map_err(message)?;
        connection
            .execute_batch("PRAGMA user_version=5;")
            .map_err(message)
    }

    pub fn list_items(&self, range_start: i64, range_end: i64) -> AppResult<Vec<ScheduledItem>> {
        let connection = self.lock()?;
        let mut statement = connection
            .prepare(
                "SELECT id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at
                 FROM scheduled_items WHERE end_at > ?1 AND start_at < ?2 ORDER BY start_at ASC",
            )
            .map_err(message)?;
        let items = statement
            .query_map(params![range_start, range_end], row_to_item)
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(items)
    }

    pub fn list_items_page(
        &self,
        mode: &str,
        offset: i64,
        limit: i64,
        now: i64,
    ) -> AppResult<PaginatedItems> {
        if !matches!(mode, "upcoming" | "all") {
            return Err("无效的列表类型".into());
        }
        let offset = offset.max(0);
        let limit = limit.clamp(1, 200);
        let connection = self.lock()?;
        let (items, total) = if mode == "upcoming" {
            let total = connection
                .query_row(
                    "SELECT COUNT(*) FROM scheduled_items
                     WHERE end_at>=?1 AND status NOT IN ('completed','overdue','skipped')",
                    [now],
                    |row| row.get(0),
                )
                .map_err(message)?;
            let mut statement = connection
                .prepare(
                    "SELECT id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at
                     FROM scheduled_items
                     WHERE end_at>=?1 AND status NOT IN ('completed','overdue','skipped')
                     ORDER BY start_at ASC LIMIT ?2 OFFSET ?3",
                )
                .map_err(message)?;
            let items = statement
                .query_map(params![now, limit, offset], row_to_item)
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            (items, total)
        } else {
            let total = connection
                .query_row("SELECT COUNT(*) FROM scheduled_items", [], |row| row.get(0))
                .map_err(message)?;
            let mut statement = connection
                .prepare(
                    "SELECT id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at
                     FROM scheduled_items ORDER BY start_at DESC LIMIT ?1 OFFSET ?2",
                )
                .map_err(message)?;
            let items = statement
                .query_map(params![limit, offset], row_to_item)
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            (items, total)
        };
        Ok(PaginatedItems {
            has_more: offset + (items.len() as i64) < total,
            items,
            total,
        })
    }

    pub fn get_sidebar_stats(&self, month_start: i64, month_end: i64) -> AppResult<SidebarStats> {
        if month_end <= month_start {
            return Err("月份范围无效".into());
        }
        let connection = self.lock()?;
        let pending_count = connection
            .query_row(
                "SELECT COUNT(*) FROM scheduled_items WHERE status NOT IN ('completed','overdue','skipped')",
                [],
                |row| row.get(0),
            )
            .map_err(message)?;
        let completed_this_month = connection
            .query_row(
                "SELECT COUNT(*) FROM scheduled_items
                 WHERE status='completed' AND start_at>=?1 AND start_at<?2",
                params![month_start, month_end],
                |row| row.get(0),
            )
            .map_err(message)?;
        Ok(SidebarStats {
            pending_count,
            completed_this_month,
        })
    }

    #[cfg(test)]
    pub fn save_item(&self, input: SaveItemInput) -> AppResult<ScheduledItem> {
        self.save_item_mutation(input).map(|mutation| mutation.item)
    }

    pub fn save_item_mutation(&self, input: SaveItemInput) -> AppResult<ItemMutation> {
        validate_item(&input)?;
        let now = chrono::Utc::now().timestamp_millis();
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let existing = input
            .id
            .as_deref()
            .map(|id| {
                transaction
                    .query_row(
                        "SELECT id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at FROM scheduled_items WHERE id=?1",
                        [id],
                        row_to_item,
                    )
                    .optional()
                    .map_err(message)
            })
            .transpose()?
            .flatten();
        let mut item = ScheduledItem {
            id: existing
                .as_ref()
                .map(|item| item.id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string()),
            title: input.title.trim().to_string(),
            start_at: input.start_at,
            end_at: input.end_at,
            notes: input.notes.trim().to_string(),
            color: input.color,
            status: existing
                .as_ref()
                .map(|item| item.status.clone())
                .unwrap_or_else(|| "scheduled".into()),
            source: existing
                .as_ref()
                .map(|item| item.source.clone())
                .unwrap_or_else(|| "one_off".into()),
            cycle_id: existing.as_ref().and_then(|item| item.cycle_id.clone()),
            block_id: existing.as_ref().and_then(|item| item.block_id.clone()),
            series_id: existing.as_ref().and_then(|item| item.series_id.clone()),
            original_start_at: existing.as_ref().and_then(|item| item.original_start_at),
            created_at: existing.as_ref().map(|item| item.created_at).unwrap_or(now),
            updated_at: now,
        };
        let scope = input.routine_update_scope.as_deref();
        if existing
            .as_ref()
            .is_some_and(|value| value.source == "routine")
            && !matches!(scope, Some("cycleOnly" | "cycleAndTemplate"))
        {
            return Err("请选择日常事项修改范围".into());
        }
        let mut affected_item_ids = vec![item.id.clone()];
        transaction
            .execute(
                "INSERT INTO scheduled_items(id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,created_at,updated_at)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
                 ON CONFLICT(id) DO UPDATE SET title=excluded.title,start_at=excluded.start_at,end_at=excluded.end_at,
                 notes=excluded.notes,color=excluded.color,updated_at=excluded.updated_at",
                params![item.id,item.title,item.start_at,item.end_at,item.notes,item.color,item.status,item.source,item.cycle_id,item.block_id,item.created_at,item.updated_at],
            )
            .map_err(message)?;

        if let Some(previous) = existing.as_ref().filter(|value| value.source == "routine") {
            if let Some(cycle_id) = previous.cycle_id.as_deref() {
                let tail_delta = item.end_at - previous.end_at;
                if tail_delta != 0 {
                    let mut statement = transaction
                        .prepare(
                            "SELECT id FROM scheduled_items
                             WHERE cycle_id=?1 AND id<>?2 AND start_at>=?3 AND start_at>?4
                               AND status NOT IN ('completed','overdue','skipped')
                             ORDER BY start_at",
                        )
                        .map_err(message)?;
                    let shifted_ids = statement
                        .query_map(params![cycle_id, item.id, previous.end_at, now], |row| {
                            row.get::<_, String>(0)
                        })
                        .map_err(message)?
                        .collect::<Result<Vec<_>, _>>()
                        .map_err(message)?;
                    drop(statement);
                    transaction
                        .execute(
                            "UPDATE scheduled_items
                             SET start_at=start_at+?1,end_at=end_at+?1,updated_at=?2
                             WHERE cycle_id=?3 AND id<>?4 AND start_at>=?5 AND start_at>?2
                               AND status NOT IN ('completed','overdue','skipped')",
                            params![tail_delta, now, cycle_id, item.id, previous.end_at],
                        )
                        .map_err(message)?;
                    affected_item_ids.extend(shifted_ids);
                }
                if scope == Some("cycleAndTemplate") {
                    update_template_block_from_item(&transaction, previous, &item)?;
                }
                refresh_cycle_bounds(&transaction, cycle_id, now)?;
            }
        }
        item = get_item(&transaction, &item.id)?.ok_or_else(|| "待办不存在".to_string())?;
        for affected_id in &affected_item_ids {
            if let Some(affected) = get_item(&transaction, affected_id)? {
                rebuild_reminders(&transaction, &affected, affected.start_at > now)?;
            }
        }
        transaction.commit().map_err(message)?;
        Ok(ItemMutation {
            item,
            affected_item_ids,
        })
    }

    pub fn delete_item(
        &self,
        id: &str,
        routine_update_scope: Option<&str>,
    ) -> AppResult<Vec<String>> {
        let now = chrono::Utc::now().timestamp_millis();
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let item = get_item(&transaction, id)?.ok_or_else(|| "待办不存在".to_string())?;
        if item.source != "routine" {
            transaction
                .execute("DELETE FROM scheduled_items WHERE id=?1", [id])
                .map_err(message)?;
            transaction.commit().map_err(message)?;
            return Ok(vec![id.to_string()]);
        }
        if !matches!(routine_update_scope, Some("cycleOnly" | "cycleAndTemplate")) {
            return Err("请选择日常事项删除范围".into());
        }
        let cycle_id = item
            .cycle_id
            .as_deref()
            .ok_or_else(|| "日常事项缺少周期信息".to_string())?;
        if routine_update_scope == Some("cycleAndTemplate") {
            delete_template_block_for_item(&transaction, &item)?;
        }
        let duration = item.end_at - item.start_at;
        let mut statement = transaction
            .prepare(
                "SELECT id FROM scheduled_items
                 WHERE cycle_id=?1 AND id<>?2 AND start_at>=?3 AND start_at>?4
                   AND status NOT IN ('completed','overdue','skipped')
                 ORDER BY start_at",
            )
            .map_err(message)?;
        let shifted_ids = statement
            .query_map(params![cycle_id, id, item.end_at, now], |row| {
                row.get::<_, String>(0)
            })
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        drop(statement);
        transaction
            .execute("DELETE FROM scheduled_items WHERE id=?1", [id])
            .map_err(message)?;
        if duration > 0 && !shifted_ids.is_empty() {
            transaction
                .execute(
                    "UPDATE scheduled_items
                     SET start_at=start_at-?1,end_at=end_at-?1,updated_at=?2
                     WHERE cycle_id=?3 AND start_at>=?4 AND start_at>?2
                       AND status NOT IN ('completed','overdue','skipped')",
                    params![duration, now, cycle_id, item.end_at],
                )
                .map_err(message)?;
        }
        refresh_cycle_bounds(&transaction, cycle_id, now)?;
        for affected_id in &shifted_ids {
            if let Some(affected) = get_item(&transaction, affected_id)? {
                rebuild_reminders(&transaction, &affected, affected.start_at > now)?;
            }
        }
        insert_activity(
            &transaction,
            None,
            "system",
            &format!("已删除 · {}", item.title),
            "已重新排列当前日常周期",
            now,
        )?;
        transaction.commit().map_err(message)?;
        let mut affected = vec![id.to_string()];
        affected.extend(shifted_ids);
        Ok(affected)
    }

    pub fn set_item_status(&self, id: &str, status: &str) -> AppResult<()> {
        if ![
            "scheduled",
            "in_progress",
            "completed",
            "overdue",
            "deferred",
            "skipped",
        ]
        .contains(&status)
        {
            return Err("无效的待办状态".into());
        }
        let now = chrono::Utc::now().timestamp_millis();
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let item = get_item(&transaction, id)?.ok_or_else(|| "待办不存在".to_string())?;
        transaction
            .execute(
                "UPDATE scheduled_items SET status=?1,updated_at=?2 WHERE id=?3",
                params![status, now, id],
            )
            .map_err(message)?;
        if matches!(status, "completed" | "overdue" | "skipped") {
            transaction
                .execute(
                    "UPDATE reminder_events SET status='skipped',responded_at=?1,response=?2 WHERE item_id=?3 AND status IN ('pending','queued','showing')",
                    params![now,status,id],
                )
                .map_err(message)?;
            let activity_title = match status {
                "completed" => format!("已完成 · {}", item.title),
                "overdue" => format!("已逾期 · {}", item.title),
                _ => format!("已跳过 · {}", item.title),
            };
            insert_activity(
                &transaction,
                Some(id),
                status,
                &activity_title,
                "在日程中更新状态",
                now,
            )?;
        }
        if let Some(cycle_id) = item.cycle_id.as_deref() {
            refresh_cycle_bounds(&transaction, cycle_id, now)?;
        }
        transaction.commit().map_err(message)
    }

    pub fn list_templates(&self) -> AppResult<Vec<RoutineTemplate>> {
        let connection = self.lock()?;
        load_templates(&connection)
    }

    pub fn save_template(&self, input: SaveRoutineTemplateInput) -> AppResult<RoutineTemplate> {
        validate_template(&input)?;
        let now = chrono::Utc::now().timestamp_millis();
        let today = Local::now().date_naive();
        let input_is_current = parse_routine_end_date(input.end_date.as_deref())?
            .map(|end| end >= today)
            .unwrap_or(true);
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        if input.enabled && input_is_current {
            let mut statement = transaction
                .prepare(
                    "SELECT id,name,weekdays,end_date FROM routine_templates WHERE enabled=1 AND id<>?1",
                )
                .map_err(message)?;
            let rows = statement
                .query_map([&id], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                    ))
                })
                .map_err(message)?;
            for row in rows {
                let (_, other_name, weekdays_json, other_end_date) = row.map_err(message)?;
                if parse_routine_end_date(other_end_date.as_deref())?.is_some_and(|end| end < today)
                {
                    continue;
                }
                let weekdays: Vec<u32> = serde_json::from_str(&weekdays_json).map_err(message)?;
                if weekdays.iter().any(|day| input.weekdays.contains(day)) {
                    return Err(format!("与已启用模板“{other_name}”的星期设置冲突"));
                }
            }
        }
        let created_at = transaction
            .query_row(
                "SELECT created_at FROM routine_templates WHERE id=?1",
                [&id],
                |row| row.get(0),
            )
            .optional()
            .map_err(message)?
            .unwrap_or(now);
        let weekdays_json = serde_json::to_string(&input.weekdays).map_err(message)?;
        transaction
            .execute(
                "INSERT INTO routine_templates(id,name,weekdays,anchor_mode,fixed_start,end_date,enabled,created_at,updated_at)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name,weekdays=excluded.weekdays,anchor_mode=excluded.anchor_mode,
                 fixed_start=excluded.fixed_start,end_date=excluded.end_date,enabled=excluded.enabled,updated_at=excluded.updated_at",
                params![id,input.name.trim(),weekdays_json,input.anchor_mode,input.fixed_start,input.end_date,input.enabled as i32,created_at,now],
            )
            .map_err(message)?;
        transaction
            .execute("DELETE FROM routine_blocks WHERE template_id=?1", [&id])
            .map_err(message)?;
        let mut blocks = Vec::with_capacity(input.blocks.len());
        for (index, block) in input.blocks.into_iter().enumerate() {
            let block_id = block.id.unwrap_or_else(|| Uuid::new_v4().to_string());
            let position = index as i64;
            transaction
                .execute(
                    "INSERT INTO routine_blocks(id,template_id,title,duration_minutes,position,color,notes) VALUES(?1,?2,?3,?4,?5,?6,?7)",
                    params![block_id,id,block.title.trim(),block.duration_minutes,position,block.color,block.notes.trim()],
                )
                .map_err(message)?;
            blocks.push(RoutineBlock {
                id: block_id,
                title: block.title.trim().to_string(),
                duration_minutes: block.duration_minutes,
                position,
                color: block.color,
                notes: block.notes.trim().to_string(),
            });
        }
        transaction.commit().map_err(message)?;
        Ok(RoutineTemplate {
            id,
            name: input.name.trim().to_string(),
            weekdays: input.weekdays,
            anchor_mode: input.anchor_mode,
            fixed_start: input.fixed_start,
            end_date: input.end_date,
            enabled: input.enabled,
            blocks,
            created_at,
            updated_at: now,
        })
    }

    pub fn delete_template(&self, id: &str) -> AppResult<()> {
        self.lock()?
            .execute("DELETE FROM routine_templates WHERE id=?1", [id])
            .map_err(message)?;
        Ok(())
    }

    pub fn list_activities(&self, limit: i64) -> AppResult<Vec<ActivityRecord>> {
        let connection = self.lock()?;
        let mut statement = connection
            .prepare("SELECT id,item_id,kind,title,detail,occurred_at FROM activity_records ORDER BY occurred_at DESC LIMIT ?1")
            .map_err(message)?;
        let activities = statement
            .query_map([limit.clamp(1, 500)], |row| {
                Ok(ActivityRecord {
                    id: row.get(0)?,
                    item_id: row.get(1)?,
                    kind: row.get(2)?,
                    title: row.get(3)?,
                    detail: row.get(4)?,
                    occurred_at: row.get(5)?,
                })
            })
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(activities)
    }

    /// 按明确的记录 ID 清理通知记录，不触碰日程、提醒定义或 occurrence 历史。
    pub fn delete_activity_records(&self, ids: &[String]) -> AppResult<usize> {
        if ids.is_empty() {
            return Ok(0);
        }
        if ids.len() > 500 {
            return Err("一次最多清理 500 条通知记录".into());
        }
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let mut deleted = 0usize;
        for id in ids {
            deleted += transaction
                .execute("DELETE FROM activity_records WHERE id=?1", [id])
                .map_err(message)?;
        }
        transaction.commit().map_err(message)?;
        Ok(deleted)
    }

    /// 清空通知中心的展示记录；业务日程及两类提醒历史均继续保留。
    pub fn clear_activity_records(&self) -> AppResult<usize> {
        self.lock()?
            .execute("DELETE FROM activity_records", [])
            .map_err(message)
    }

    pub fn get_settings(&self) -> AppResult<AppSettings> {
        let connection = self.lock()?;
        let value: Option<String> = connection
            .query_row("SELECT value FROM settings WHERE key='app'", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(message)?;
        let mut settings: AppSettings = value
            .map(|json| serde_json::from_str(&json).map_err(message))
            .transpose()
            .map(|settings| settings.unwrap_or_default())?;
        if !matches!(settings.point_reminder_timeout_seconds, 30 | 60 | 120) {
            settings.point_reminder_timeout_seconds = 60;
        }
        Ok(settings)
    }

    pub fn save_settings(&self, settings: &AppSettings) -> AppResult<()> {
        let value = serde_json::to_string(settings).map_err(message)?;
        self.lock()?
            .execute(
                "INSERT INTO settings(key,value) VALUES('app',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                [value],
            )
            .map_err(message)?;
        Ok(())
    }

    /// 查询当前有效的时间点提醒定义。
    pub fn list_point_reminders(
        &self,
        include_archived: bool,
    ) -> AppResult<Vec<PointReminderDefinition>> {
        let connection = self.lock()?;
        let sql = if include_archived {
            "SELECT id,title,notes,color,enabled,sound_mode,schedule_json,next_due_at,created_at,updated_at,archived_at
             FROM point_reminders ORDER BY COALESCE(next_due_at,9223372036854775807),created_at"
        } else {
            "SELECT id,title,notes,color,enabled,sound_mode,schedule_json,next_due_at,created_at,updated_at,archived_at
             FROM point_reminders WHERE archived_at IS NULL ORDER BY COALESCE(next_due_at,9223372036854775807),created_at"
        };
        let mut statement = connection.prepare(sql).map_err(message)?;
        let reminders = statement
            .query_map([], row_to_point_reminder)
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(reminders)
    }

    /// 创建或更新时间点提醒，并重建尚未处理的触发记录。
    pub fn save_point_reminder(
        &self,
        input: SavePointReminderInput,
        now: i64,
    ) -> AppResult<PointReminderDefinition> {
        point_reminders::validate_input(&input)?;
        let id = input
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let schedule_json = serde_json::to_string(&input.schedule).map_err(message)?;
        let next_due_at = point_reminders::next_occurrence(&input.schedule, now - 1);
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let created_at: i64 = transaction
            .query_row(
                "SELECT created_at FROM point_reminders WHERE id=?1",
                [&id],
                |row| row.get(0),
            )
            .optional()
            .map_err(message)?
            .unwrap_or(now);
        transaction
            .execute(
                "INSERT INTO point_reminders(
                    id,title,notes,color,enabled,sound_mode,schedule_json,next_due_at,created_at,updated_at,archived_at
                 ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,NULL)
                 ON CONFLICT(id) DO UPDATE SET
                    title=excluded.title,notes=excluded.notes,color=excluded.color,
                    enabled=excluded.enabled,sound_mode=excluded.sound_mode,
                    schedule_json=excluded.schedule_json,next_due_at=excluded.next_due_at,
                    updated_at=excluded.updated_at,archived_at=NULL",
                params![
                    id,
                    input.title.trim(),
                    input.notes.trim(),
                    input.color,
                    input.enabled as i32,
                    input.sound_mode,
                    schedule_json,
                    next_due_at,
                    created_at,
                    now
                ],
            )
            .map_err(message)?;
        transaction
            .execute(
                "DELETE FROM point_reminder_occurrences
                 WHERE reminder_id=?1 AND status IN ('pending','queued','showing','snoozed')",
                [&id],
            )
            .map_err(message)?;
        transaction.commit().map_err(message)?;
        Ok(PointReminderDefinition {
            id,
            title: input.title.trim().to_string(),
            notes: input.notes.trim().to_string(),
            color: input.color,
            enabled: input.enabled,
            sound_mode: input.sound_mode,
            schedule: input.schedule,
            next_due_at,
            created_at,
            updated_at: now,
            archived_at: None,
        })
    }

    /// 归档时间点提醒定义，同时保留所有历史 occurrence。
    pub fn archive_point_reminder(&self, id: &str, now: i64) -> AppResult<()> {
        let connection = self.lock()?;
        let changed = connection
            .execute(
                "UPDATE point_reminders SET enabled=0,archived_at=?1,next_due_at=NULL,updated_at=?1 WHERE id=?2",
                params![now, id],
            )
            .map_err(message)?;
        if changed == 0 {
            return Err("时间点提醒不存在".into());
        }
        connection
            .execute(
                "UPDATE point_reminder_occurrences
                 SET status='missed',responded_at=COALESCE(responded_at,?1),response=COALESCE(response,'archived')
                 WHERE reminder_id=?2 AND status IN ('pending','queued','showing','snoozed')",
                params![now, id],
            )
            .map_err(message)?;
        Ok(())
    }

    /// 查询指定时间范围内的时间点提醒历史记录。
    pub fn list_point_occurrences(
        &self,
        range_start: i64,
        range_end: i64,
        reminder_id: Option<&str>,
    ) -> AppResult<Vec<PointReminderOccurrence>> {
        let connection = self.lock()?;
        let mut statement = connection
            .prepare(
                "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                 FROM point_reminder_occurrences
                 WHERE due_at>=?1 AND due_at<?2
                   AND (?3 IS NULL OR reminder_id=?3)
                 ORDER BY due_at DESC",
            )
            .map_err(message)?;
        let occurrences = statement
            .query_map(
                params![range_start, range_end, reminder_id],
                row_to_point_occurrence,
            )
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(occurrences)
    }

    /// 领取到期的时间点提醒，并把旧触发点合并为错过记录。
    pub fn take_due_point_reminders(
        &self,
        now: i64,
        timeout_seconds: i64,
        global_sound_enabled: bool,
    ) -> AppResult<Vec<DuePointReminder>> {
        let grace_ms = timeout_seconds.max(1) * 1_000;
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let definitions = {
            let mut statement = transaction
                .prepare(
                    "SELECT id,title,notes,color,enabled,sound_mode,schedule_json,next_due_at,created_at,updated_at,archived_at
                     FROM point_reminders
                     WHERE enabled=1 AND archived_at IS NULL",
                )
                .map_err(message)?;
            let definitions = statement
                .query_map([], row_to_point_reminder)
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            definitions
        };

        for definition in definitions {
            let mut cursor = definition
                .next_due_at
                .or_else(|| point_reminders::next_occurrence(&definition.schedule, now - 1));
            let mut due_times = Vec::new();
            for _ in 0..256 {
                let Some(due_at) = cursor else {
                    break;
                };
                if due_at > now {
                    break;
                }
                due_times.push(due_at);
                cursor = point_reminders::next_occurrence(&definition.schedule, due_at);
            }

            for (index, due_at) in due_times.iter().enumerate() {
                let status = if index + 1 == due_times.len() && now - *due_at <= grace_ms {
                    "pending"
                } else {
                    "missed"
                };
                let occurrence_id = Uuid::new_v4().to_string();
                let inserted = transaction
                    .execute(
                        "INSERT OR IGNORE INTO point_reminder_occurrences(
                            id,reminder_id,title,notes,color,due_at,deliver_at,status
                         ) VALUES(?1,?2,?3,?4,?5,?6,?6,?7)",
                        params![
                            occurrence_id,
                            definition.id,
                            definition.title,
                            definition.notes,
                            definition.color,
                            due_at,
                            status
                        ],
                    )
                    .map_err(message)?;
                if inserted > 0 && status == "missed" {
                    insert_activity(
                        &transaction,
                        None,
                        "missed",
                        &format!("已错过 · {}", definition.title),
                        "时间点提醒在宽限期内未处理",
                        now,
                    )?;
                }
            }

            transaction
                .execute(
                    "UPDATE point_reminders SET next_due_at=?1,enabled=CASE WHEN ?1 IS NULL THEN 0 ELSE enabled END,updated_at=?2 WHERE id=?3",
                    params![cursor, now, definition.id],
                )
                .map_err(message)?;
        }

        let expired = {
            let mut statement = transaction
                .prepare(
                    "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                     FROM point_reminder_occurrences
                     WHERE status IN ('pending','snoozed') AND deliver_at<?1",
                )
                .map_err(message)?;
            let occurrences = statement
                .query_map([now - grace_ms], row_to_point_occurrence)
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            occurrences
        };
        for occurrence in expired {
            transaction
                .execute(
                    "UPDATE point_reminder_occurrences
                     SET status='missed',responded_at=?1,response='timeout' WHERE id=?2",
                    params![now, occurrence.id],
                )
                .map_err(message)?;
            insert_activity(
                &transaction,
                None,
                "missed",
                &format!("已错过 · {}", occurrence.title),
                "时间点提醒在宽限期内未处理",
                now,
            )?;
        }

        let due = {
            let mut statement = transaction
                .prepare(
                    "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                     FROM point_reminder_occurrences
                     WHERE status IN ('pending','snoozed') AND deliver_at<=?1
                     ORDER BY deliver_at,due_at,id",
                )
                .map_err(message)?;
            let occurrences = statement
                .query_map([now], row_to_point_occurrence)
                .map_err(message)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(message)?;
            occurrences
        };
        for occurrence in &due {
            transaction
                .execute(
                    "UPDATE point_reminder_occurrences SET status='queued' WHERE id=?1",
                    [&occurrence.id],
                )
                .map_err(message)?;
        }
        transaction.commit().map_err(message)?;
        drop(connection);

        let definitions = self.list_point_reminders(false)?;
        Ok(due
            .into_iter()
            .map(|mut occurrence| {
                occurrence.status = "queued".into();
                let sound_enabled = definitions
                    .iter()
                    .find(|definition| definition.id == occurrence.reminder_id)
                    .map(|definition| match definition.sound_mode.as_str() {
                        "on" => true,
                        "off" => false,
                        _ => global_sound_enabled,
                    })
                    .unwrap_or(global_sound_enabled);
                DuePointReminder {
                    occurrence,
                    sound_enabled,
                }
            })
            .collect())
    }

    /// 查询时间点提醒定义和 occurrence 中最早的下一次截止时间。
    pub fn next_pending_point_due(&self) -> AppResult<Option<i64>> {
        let connection = self.lock()?;
        let definition_due: Option<i64> = connection
            .query_row(
                "SELECT MIN(next_due_at) FROM point_reminders WHERE enabled=1 AND archived_at IS NULL",
                [],
                |row| row.get(0),
            )
            .map_err(message)?;
        let occurrence_due: Option<i64> = connection
            .query_row(
                "SELECT MIN(deliver_at) FROM point_reminder_occurrences WHERE status IN ('pending','snoozed')",
                [],
                |row| row.get(0),
            )
            .map_err(message)?;
        Ok(match (definition_due, occurrence_due) {
            (Some(left), Some(right)) => Some(left.min(right)),
            (Some(value), None) | (None, Some(value)) => Some(value),
            (None, None) => None,
        })
    }

    /// 将时间点 occurrence 标记为正在展示。
    pub fn mark_point_showing(&self, occurrence_id: &str, now: i64) -> AppResult<()> {
        self.lock()?
            .execute(
                "UPDATE point_reminder_occurrences SET status='showing',delivered_at=?1 WHERE id=?2",
                params![now, occurrence_id],
            )
            .map_err(message)?;
        Ok(())
    }

    /// 跳过单次时间点提醒；尚未物化的 occurrence 会按定义快照直接写入历史。
    pub fn skip_point_occurrence(
        &self,
        occurrence_id: Option<&str>,
        reminder_id: Option<&str>,
        due_at: Option<i64>,
        now: i64,
    ) -> AppResult<PointReminderOccurrence> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let existing_by_id = if let Some(id) = occurrence_id {
            transaction
                .query_row(
                    "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                     FROM point_reminder_occurrences WHERE id=?1",
                    [id],
                    row_to_point_occurrence,
                )
                .optional()
                .map_err(message)?
        } else {
            None
        };
        let existing = if existing_by_id.is_some() {
            existing_by_id
        } else if let (Some(reminder_id), Some(due_at)) = (reminder_id, due_at) {
            transaction
                .query_row(
                    "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                     FROM point_reminder_occurrences WHERE reminder_id=?1 AND due_at=?2",
                    params![reminder_id, due_at],
                    row_to_point_occurrence,
                )
                .optional()
                .map_err(message)?
        } else {
            None
        };
        let occurrence = if let Some(existing) = existing {
            let changed = transaction
                .execute(
                    "UPDATE point_reminder_occurrences
                     SET status='skipped',responded_at=?1,response='skipped',snoozed_until=NULL
                     WHERE id=?2 AND status IN ('pending','queued','showing','snoozed')",
                    params![now, existing.id],
                )
                .map_err(message)?;
            if changed == 0 && existing.status != "skipped" {
                return Err("该时间点提醒已经处理".into());
            }
            PointReminderOccurrence {
                status: "skipped".into(),
                responded_at: Some(now),
                response: Some("skipped".into()),
                snoozed_until: None,
                ..existing
            }
        } else {
            let reminder_id = reminder_id.ok_or_else(|| "缺少提醒定义 ID".to_string())?;
            let due_at = due_at.ok_or_else(|| "缺少提醒 occurrence 时间".to_string())?;
            let (title, notes, color): (String, String, String) = transaction
                .query_row(
                    "SELECT title,notes,color FROM point_reminders
                     WHERE id=?1 AND archived_at IS NULL",
                    [reminder_id],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()
                .map_err(message)?
                .ok_or_else(|| "时间点提醒定义不存在".to_string())?;
            let occurrence = PointReminderOccurrence {
                id: Uuid::new_v4().to_string(),
                reminder_id: reminder_id.to_string(),
                title,
                notes,
                color,
                due_at,
                deliver_at: due_at,
                status: "skipped".into(),
                delivered_at: None,
                responded_at: Some(now),
                response: Some("skipped".into()),
                snoozed_until: None,
            };
            transaction
                .execute(
                    "INSERT INTO point_reminder_occurrences(
                        id,reminder_id,title,notes,color,due_at,deliver_at,status,
                        delivered_at,responded_at,response,snoozed_until
                     ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,NULL,?9,?10,NULL)",
                    params![
                        occurrence.id,
                        occurrence.reminder_id,
                        occurrence.title,
                        occurrence.notes,
                        occurrence.color,
                        occurrence.due_at,
                        occurrence.deliver_at,
                        occurrence.status,
                        occurrence.responded_at,
                        occurrence.response
                    ],
                )
                .map_err(message)?;
            occurrence
        };
        insert_activity(
            &transaction,
            None,
            "skipped",
            &format!("已跳过 · {}", occurrence.title),
            "仅跳过本次提醒",
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(occurrence)
    }

    /// 完成一次时间点提醒并写入活动记录。
    pub fn complete_point_occurrence(
        &self,
        occurrence_id: &str,
        now: i64,
    ) -> AppResult<PointReminderOccurrence> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let occurrence = transaction
            .query_row(
                "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                 FROM point_reminder_occurrences WHERE id=?1",
                [occurrence_id],
                row_to_point_occurrence,
            )
            .optional()
            .map_err(message)?
            .ok_or_else(|| "时间点提醒记录不存在".to_string())?;
        let changed = transaction
            .execute(
                "UPDATE point_reminder_occurrences
                 SET status='completed',responded_at=?1,response='completed'
                 WHERE id=?2 AND status IN ('queued','showing')",
                params![now, occurrence_id],
            )
            .map_err(message)?;
        if changed == 0 {
            return Err("该时间点提醒已经处理".into());
        }
        insert_activity(
            &transaction,
            None,
            "completed",
            &format!("已完成 · {}", occurrence.title),
            "通过时间点提醒滑块确认完成",
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(PointReminderOccurrence {
            status: "completed".into(),
            responded_at: Some(now),
            response: Some("completed".into()),
            ..occurrence
        })
    }

    /// 将未处理的时间点提醒标记为错过。
    pub fn miss_point_occurrence(
        &self,
        occurrence_id: &str,
        now: i64,
    ) -> AppResult<PointReminderOccurrence> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let occurrence = transaction
            .query_row(
                "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                 FROM point_reminder_occurrences WHERE id=?1",
                [occurrence_id],
                row_to_point_occurrence,
            )
            .optional()
            .map_err(message)?
            .ok_or_else(|| "时间点提醒记录不存在".to_string())?;
        let changed = transaction
            .execute(
                "UPDATE point_reminder_occurrences
                 SET status='missed',responded_at=?1,response='missed'
                 WHERE id=?2 AND status IN ('pending','queued','showing','snoozed')",
                params![now, occurrence_id],
            )
            .map_err(message)?;
        if changed == 0 {
            return Err("该时间点提醒已经处理".into());
        }
        insert_activity(
            &transaction,
            None,
            "missed",
            &format!("已错过 · {}", occurrence.title),
            "时间点提醒超时未处理",
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(PointReminderOccurrence {
            status: "missed".into(),
            responded_at: Some(now),
            response: Some("missed".into()),
            ..occurrence
        })
    }

    /// 将一次时间点提醒顺延，并保持后续重复计划不变。
    pub fn snooze_point_occurrence(
        &self,
        occurrence_id: &str,
        minutes: i64,
        now: i64,
    ) -> AppResult<PointReminderOccurrence> {
        if ![5, 10, 30].contains(&minutes) {
            return Err("稍后提醒只支持 5、10 或 30 分钟".into());
        }
        let until = now + minutes * 60_000;
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let occurrence = transaction
            .query_row(
                "SELECT id,reminder_id,title,notes,color,due_at,deliver_at,status,delivered_at,responded_at,response,snoozed_until
                 FROM point_reminder_occurrences WHERE id=?1",
                [occurrence_id],
                row_to_point_occurrence,
            )
            .optional()
            .map_err(message)?
            .ok_or_else(|| "时间点提醒记录不存在".to_string())?;
        let changed = transaction
            .execute(
                "UPDATE point_reminder_occurrences
                 SET status='snoozed',deliver_at=?1,snoozed_until=?1,response='snoozed'
                 WHERE id=?2 AND status IN ('queued','showing')",
                params![until, occurrence_id],
            )
            .map_err(message)?;
        if changed == 0 {
            return Err("该时间点提醒已经处理".into());
        }
        insert_activity(
            &transaction,
            None,
            "snoozed",
            &format!("稍后提醒 · {}", occurrence.title),
            &format!("将在 {minutes} 分钟后再次提醒"),
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(PointReminderOccurrence {
            status: "snoozed".into(),
            deliver_at: until,
            snoozed_until: Some(until),
            response: Some("snoozed".into()),
            ..occurrence
        })
    }

    pub fn reset_inflight_reminders(&self) -> AppResult<()> {
        self.lock()?
            .execute_batch(
                "UPDATE reminder_events
                    SET status='pending',delivered_at=NULL
                    WHERE status IN ('queued','showing') AND responded_at IS NULL;
                 UPDATE point_reminder_occurrences
                    SET status='pending',delivered_at=NULL
                    WHERE status IN ('queued','showing') AND responded_at IS NULL;",
            )
            .map_err(message)?;
        Ok(())
    }

    pub fn take_due_reminders(&self, now: i64) -> AppResult<Vec<DueReminder>> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let mut statement = transaction
            .prepare(
                "SELECT r.id,r.phase,r.due_at,
                 i.id,i.title,i.start_at,i.end_at,i.notes,i.color,i.status,i.source,i.cycle_id,i.block_id,i.series_id,i.original_start_at,i.created_at,i.updated_at
                 FROM reminder_events r JOIN scheduled_items i ON i.id=r.item_id
                 WHERE r.status='pending' AND r.due_at<=?1 AND i.status NOT IN ('completed','overdue','skipped')
                 ORDER BY CASE r.phase WHEN 'final' THEN 0 ELSE 1 END,r.due_at ASC",
            )
            .map_err(message)?;
        let due = statement
            .query_map([now], |row| {
                Ok(DueReminder {
                    event_id: row.get(0)?,
                    phase: row.get(1)?,
                    due_at: row.get(2)?,
                    item: ScheduledItem {
                        id: row.get(3)?,
                        title: row.get(4)?,
                        start_at: row.get(5)?,
                        end_at: row.get(6)?,
                        notes: row.get(7)?,
                        color: row.get(8)?,
                        status: row.get(9)?,
                        source: row.get(10)?,
                        cycle_id: row.get(11)?,
                        block_id: row.get(12)?,
                        series_id: row.get(13)?,
                        original_start_at: row.get(14)?,
                        created_at: row.get(15)?,
                        updated_at: row.get(16)?,
                    },
                })
            })
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        drop(statement);

        let mut selected: HashMap<String, DueReminder> = HashMap::new();
        for reminder in due {
            let replace = selected
                .get(&reminder.item.id)
                .map(|current| current.phase != "final" && reminder.phase == "final")
                .unwrap_or(true);
            if replace {
                selected.insert(reminder.item.id.clone(), reminder);
            }
        }
        let mut reminders: Vec<_> = selected.into_values().collect();
        reminders.sort_by(|a, b| {
            let a_priority = if a.phase == "final" { 0 } else { 1 };
            let b_priority = if b.phase == "final" { 0 } else { 1 };
            a_priority.cmp(&b_priority).then(a.due_at.cmp(&b.due_at))
        });
        for reminder in &reminders {
            if reminder.phase == "final" {
                transaction
                    .execute(
                        "UPDATE reminder_events SET status='skipped',responded_at=?1,response='superseded' WHERE item_id=?2 AND phase='acknowledge' AND status='pending'",
                        params![now,reminder.item.id],
                    )
                    .map_err(message)?;
            }
            transaction
                .execute(
                    "UPDATE reminder_events SET status='queued' WHERE id=?1",
                    [&reminder.event_id],
                )
                .map_err(message)?;
        }
        transaction.commit().map_err(message)?;
        Ok(reminders)
    }

    pub fn next_pending_due(&self) -> AppResult<Option<i64>> {
        self.lock()?
            .query_row(
                "SELECT MIN(due_at) FROM reminder_events WHERE status='pending'",
                [],
                |row| row.get(0),
            )
            .map_err(message)
    }

    pub fn mark_showing(&self, event_id: &str, now: i64) -> AppResult<()> {
        self.lock()?
            .execute(
                "UPDATE reminder_events SET status='showing',delivered_at=?1 WHERE id=?2",
                params![now, event_id],
            )
            .map_err(message)?;
        Ok(())
    }

    pub fn supersede_reminder(&self, event_id: &str) -> AppResult<()> {
        self.lock()?
            .execute(
                "UPDATE reminder_events SET status='skipped',responded_at=?1,response='superseded' WHERE id=?2 AND status IN ('pending','queued','showing')",
                params![chrono::Utc::now().timestamp_millis(), event_id],
            )
            .map_err(message)?;
        Ok(())
    }

    pub fn acknowledge_reminder(&self, event_id: &str) -> AppResult<ScheduledItem> {
        let now = chrono::Utc::now().timestamp_millis();
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let item =
            item_for_event(&transaction, event_id)?.ok_or_else(|| "提醒不存在".to_string())?;
        transaction
            .execute(
                "UPDATE reminder_events SET status='handled',responded_at=?1,response='understood' WHERE id=?2",
                params![now,event_id],
            )
            .map_err(message)?;
        transaction
            .execute(
                "UPDATE scheduled_items SET status=CASE WHEN status='scheduled' THEN 'in_progress' ELSE status END,updated_at=?1 WHERE id=?2",
                params![now,item.id],
            )
            .map_err(message)?;
        insert_activity(
            &transaction,
            Some(&item.id),
            "understood",
            &format!("已了解 · {}", item.title),
            "开始提醒已收进通知中心",
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(item)
    }

    pub fn finish_reminder(&self, event_id: &str, status: &str) -> AppResult<ScheduledItem> {
        let now = chrono::Utc::now().timestamp_millis();
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let item =
            item_for_event(&transaction, event_id)?.ok_or_else(|| "提醒不存在".to_string())?;
        transaction
            .execute("UPDATE reminder_events SET status='handled',responded_at=?1,response=?2 WHERE id=?3", params![now,status,event_id])
            .map_err(message)?;
        transaction
            .execute("UPDATE reminder_events SET status='skipped',responded_at=?1,response=?2 WHERE item_id=?3 AND status IN ('pending','queued','showing') AND id<>?4", params![now,status,item.id,event_id])
            .map_err(message)?;
        transaction
            .execute(
                "UPDATE scheduled_items SET status=?1,updated_at=?2 WHERE id=?3",
                params![status, now, item.id],
            )
            .map_err(message)?;
        let (kind, title, detail) = if status == "completed" {
            (
                "completed",
                format!("已完成 · {}", item.title),
                "通过提醒窗口标记完成",
            )
        } else {
            (
                "overdue",
                format!("已逾期 · {}", item.title),
                "未在时间段内完成",
            )
        };
        insert_activity(&transaction, Some(&item.id), kind, &title, detail, now)?;
        transaction.commit().map_err(message)?;
        Ok(item)
    }

    pub fn defer_reminder(&self, event_id: &str, minutes: i64) -> AppResult<ScheduledItem> {
        if !(5..=720).contains(&minutes) {
            return Err("顺延时间需要在 5 到 720 分钟之间".into());
        }
        let now = chrono::Utc::now().timestamp_millis();
        let delta = minutes * 60_000;
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let mut item =
            item_for_event(&transaction, event_id)?.ok_or_else(|| "提醒不存在".to_string())?;
        transaction
            .execute("UPDATE reminder_events SET status='handled',responded_at=?1,response='deferred' WHERE id=?2", params![now,event_id])
            .map_err(message)?;
        let mut affected_ids = vec![item.id.clone()];
        if item.source == "routine" {
            if let Some(cycle_id) = item.cycle_id.as_deref() {
                let mut statement = transaction
                    .prepare("SELECT id FROM scheduled_items WHERE cycle_id=?1 AND start_at>=?2 AND id<>?3 ORDER BY start_at")
                    .map_err(message)?;
                affected_ids.extend(
                    statement
                        .query_map(params![cycle_id, item.end_at, item.id], |row| {
                            row.get::<_, String>(0)
                        })
                        .map_err(message)?
                        .collect::<Result<Vec<_>, _>>()
                        .map_err(message)?,
                );
                drop(statement);
                transaction
                    .execute("UPDATE scheduled_items SET start_at=start_at+?1,end_at=end_at+?1,updated_at=?2 WHERE cycle_id=?3 AND start_at>=?4 AND id<>?5", params![delta,now,cycle_id,item.end_at,item.id])
                    .map_err(message)?;
                transaction
                    .execute(
                        "UPDATE routine_cycles SET end_at=end_at+?1 WHERE id=?2",
                        params![delta, cycle_id],
                    )
                    .map_err(message)?;
            }
        }
        transaction
            .execute("UPDATE scheduled_items SET end_at=end_at+?1,status='deferred',updated_at=?2 WHERE id=?3", params![delta,now,item.id])
            .map_err(message)?;
        item.end_at += delta;
        item.status = "deferred".into();
        item.updated_at = now;
        for affected_id in &affected_ids {
            if let Some(affected) = get_item(&transaction, affected_id)? {
                rebuild_reminders(
                    &transaction,
                    &affected,
                    affected.id != item.id && affected.start_at > now,
                )?;
            }
        }
        insert_activity(
            &transaction,
            Some(&item.id),
            "deferred",
            &format!("已顺延 · {}", item.title),
            &format!("当前事项和后续时间块整体后移 {minutes} 分钟"),
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(item)
    }

    pub fn list_routine_cycles(
        &self,
        range_start: i64,
        range_end: i64,
        now: i64,
    ) -> AppResult<Vec<RoutineCycleSummary>> {
        let connection = self.lock()?;
        connection
            .execute(
                "UPDATE routine_cycles SET status='finished' WHERE status='active' AND end_at<=?1",
                [now],
            )
            .map_err(message)?;
        let mut statement = connection
            .prepare(
                "SELECT c.id,c.template_id,c.service_date,c.anchor_at,c.end_at,c.status,c.start_reason,
                        COUNT(i.id)
                 FROM routine_cycles c
                 LEFT JOIN scheduled_items i ON i.cycle_id=c.id
                 WHERE c.end_at>?1 AND c.anchor_at<?2
                 GROUP BY c.id
                 ORDER BY c.anchor_at DESC",
            )
            .map_err(message)?;
        let cycles = statement
            .query_map(params![range_start, range_end], |row| {
                row_to_cycle_summary(row, now)
            })
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(cycles)
    }

    pub fn ensure_routine_cycle(&self, now: i64) -> AppResult<Option<RoutineCycleSummary>> {
        let local_now = Local
            .timestamp_millis_opt(now)
            .single()
            .ok_or_else(|| "无法解析本地时间".to_string())?;
        let service_date = local_now.date_naive().format("%Y-%m-%d").to_string();
        let weekday = local_now.weekday().num_days_from_sunday();
        let template = self
            .list_templates()?
            .into_iter()
            .find(|template| template.enabled && template.weekdays.contains(&weekday));
        let Some(template) = template else {
            return Ok(None);
        };
        if parse_routine_end_date(template.end_date.as_deref())?
            .is_some_and(|end| local_now.date_naive() > end)
        {
            return Ok(None);
        }
        if template.anchor_mode == "manual" {
            return Ok(None);
        }
        if template.anchor_mode != "fixed"
            && self.routine_occurrence_is_skipped(&template.id, &service_date, "__template__")?
        {
            return Ok(None);
        }
        if template.anchor_mode == "fixed" {
            let time = template
                .fixed_start
                .as_deref()
                .and_then(|value| NaiveTime::parse_from_str(value, "%H:%M").ok())
                .ok_or_else(|| "固定时间格式无效".to_string())?;
            let scheduled = Local
                .from_local_datetime(&local_now.date_naive().and_time(time))
                .earliest()
                .ok_or_else(|| "固定时间在当前时区无效".to_string())?
                .timestamp_millis();
            if now < scheduled {
                return Ok(None);
            }
        }
        let result = self.create_cycle(&template, &service_date, now, "automatic")?;
        Ok((result.outcome != "alreadyRunning").then_some(result.cycle))
    }

    pub fn start_routine(&self, template_id: &str, now: i64) -> AppResult<RoutineStartResult> {
        let template = self
            .list_templates()?
            .into_iter()
            .find(|template| template.id == template_id)
            .ok_or_else(|| "日常模板不存在".to_string())?;
        let local_date = Local
            .timestamp_millis_opt(now)
            .single()
            .ok_or_else(|| "无法解析本地时间".to_string())?
            .date_naive();
        if parse_routine_end_date(template.end_date.as_deref())?.is_some_and(|end| local_date > end)
        {
            return Err("计划已结束，请先修改结束日期".into());
        }
        let date = local_date.format("%Y-%m-%d").to_string();
        if template.anchor_mode != "fixed"
            && self.routine_occurrence_is_skipped(&template.id, &date, "__template__")?
        {
            return Err("今天的计划已经跳过".into());
        }
        self.create_cycle(&template, &date, now, "manual")
    }

    fn routine_occurrence_is_skipped(
        &self,
        template_id: &str,
        service_date: &str,
        occurrence_key: &str,
    ) -> AppResult<bool> {
        self.lock()?
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM routine_occurrence_states
                    WHERE template_id=?1 AND service_date=?2 AND occurrence_key=?3
                      AND status='skipped'
                 )",
                params![template_id, service_date, occurrence_key],
                |row| row.get(0),
            )
            .map_err(message)
    }

    fn create_cycle(
        &self,
        template: &RoutineTemplate,
        service_date: &str,
        requested_anchor: i64,
        start_reason: &str,
    ) -> AppResult<RoutineStartResult> {
        if template.blocks.is_empty() {
            return Err("日常模板没有时间块".into());
        }
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        transaction
            .execute(
                "UPDATE routine_cycles SET status='finished' WHERE status='active' AND end_at<=?1",
                [requested_anchor],
            )
            .map_err(message)?;
        let existing_id: Option<String> = if start_reason == "automatic" {
            transaction
                .query_row(
                    "SELECT id FROM routine_cycles
                     WHERE template_id=?1 AND service_date=?2 AND start_reason='automatic'
                     ORDER BY anchor_at DESC LIMIT 1",
                    params![template.id, service_date],
                    |row| row.get(0),
                )
                .optional()
                .map_err(message)?
        } else {
            transaction
                .query_row(
                    "SELECT id FROM routine_cycles
                     WHERE template_id=?1 AND status='active' AND end_at>?2
                     ORDER BY anchor_at DESC LIMIT 1",
                    params![template.id, requested_anchor],
                    |row| row.get(0),
                )
                .optional()
                .map_err(message)?
        };
        if let Some(existing_id) = existing_id {
            let cycle = get_cycle_summary(&transaction, &existing_id, requested_anchor)?
                .ok_or_else(|| "日常周期不存在".to_string())?;
            transaction.commit().map_err(message)?;
            return Ok(RoutineStartResult {
                outcome: "alreadyRunning".into(),
                cycle,
            });
        }
        let previous_end: Option<i64> = transaction
            .query_row(
                "SELECT MAX(end_at) FROM routine_cycles WHERE status='active' AND end_at>?1",
                [requested_anchor],
                |row| row.get(0),
            )
            .map_err(message)?;
        let anchor_at = previous_end
            .map(|end| end.max(requested_anchor))
            .unwrap_or(requested_anchor);
        let cycle_id = Uuid::new_v4().to_string();
        let total_duration: i64 = template
            .blocks
            .iter()
            .map(|block| block.duration_minutes * 60_000)
            .sum();
        let end_at = anchor_at + total_duration;
        transaction.execute("INSERT INTO routine_cycles(id,template_id,service_date,anchor_at,end_at,status,start_reason) VALUES(?1,?2,?3,?4,?5,'active',?6)", params![cycle_id,template.id,service_date,anchor_at,end_at,start_reason]).map_err(message)?;
        let now = chrono::Utc::now().timestamp_millis();
        let mut cursor = anchor_at;
        for block in &template.blocks {
            let skipped: bool = transaction
                .query_row(
                    "SELECT EXISTS(
                        SELECT 1 FROM routine_occurrence_states
                        WHERE template_id=?1 AND service_date=?2 AND occurrence_key=?3
                          AND status='skipped'
                     )",
                    params![template.id, service_date, block.id],
                    |row| row.get(0),
                )
                .map_err(message)?;
            let item = ScheduledItem {
                id: Uuid::new_v4().to_string(),
                title: block.title.clone(),
                start_at: cursor,
                end_at: cursor + block.duration_minutes * 60_000,
                notes: block.notes.clone(),
                color: block.color.clone(),
                status: if skipped {
                    "skipped".into()
                } else {
                    "scheduled".into()
                },
                source: "routine".into(),
                cycle_id: Some(cycle_id.clone()),
                block_id: Some(block.id.clone()),
                series_id: None,
                original_start_at: None,
                created_at: now,
                updated_at: now,
            };
            transaction.execute("INSERT INTO scheduled_items(id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)", params![item.id,item.title,item.start_at,item.end_at,item.notes,item.color,item.status,item.source,item.cycle_id,item.block_id,item.created_at,item.updated_at]).map_err(message)?;
            if !skipped {
                rebuild_reminders(&transaction, &item, true)?;
            }
            cursor = item.end_at;
        }
        refresh_cycle_bounds(&transaction, &cycle_id, now)?;
        insert_activity(
            &transaction,
            None,
            "system",
            &format!("已启动 · {}", template.name),
            "日常时间轴已经开始",
            now,
        )?;
        let cycle = get_cycle_summary(&transaction, &cycle_id, requested_anchor)?
            .ok_or_else(|| "创建日常周期失败".to_string())?;
        transaction.commit().map_err(message)?;
        Ok(RoutineStartResult {
            outcome: if anchor_at > requested_anchor {
                "queued".into()
            } else {
                "started".into()
            },
            cycle,
        })
    }
}

fn row_to_cycle_summary(row: &Row<'_>, now: i64) -> rusqlite::Result<RoutineCycleSummary> {
    let stored_status: String = row.get(5)?;
    let anchor_at: i64 = row.get(3)?;
    Ok(RoutineCycleSummary {
        id: row.get(0)?,
        template_id: row.get(1)?,
        service_date: row.get(2)?,
        anchor_at,
        end_at: row.get(4)?,
        status: if stored_status == "active" && anchor_at > now {
            "queued".into()
        } else {
            stored_status
        },
        start_reason: row.get(6)?,
        item_count: row.get(7)?,
    })
}

fn get_cycle_summary(
    connection: &Connection,
    cycle_id: &str,
    now: i64,
) -> AppResult<Option<RoutineCycleSummary>> {
    connection
        .query_row(
            "SELECT c.id,c.template_id,c.service_date,c.anchor_at,c.end_at,c.status,c.start_reason,
                    COUNT(i.id)
             FROM routine_cycles c
             LEFT JOIN scheduled_items i ON i.cycle_id=c.id
             WHERE c.id=?1
             GROUP BY c.id",
            [cycle_id],
            |row| row_to_cycle_summary(row, now),
        )
        .optional()
        .map_err(message)
}

fn refresh_cycle_bounds(transaction: &Transaction<'_>, cycle_id: &str, now: i64) -> AppResult<()> {
    let (first_start, last_end, count, open_count): (Option<i64>, Option<i64>, i64, i64) = transaction
        .query_row(
            "SELECT MIN(start_at),MAX(end_at),COUNT(*),
                    COALESCE(SUM(CASE WHEN status NOT IN ('completed','overdue','skipped') THEN 1 ELSE 0 END),0)
             FROM scheduled_items WHERE cycle_id=?1",
            [cycle_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(message)?;
    if count == 0 {
        transaction
            .execute(
                "UPDATE routine_cycles SET status='cancelled',end_at=MAX(end_at,?1) WHERE id=?2",
                params![now, cycle_id],
            )
            .map_err(message)?;
        return Ok(());
    }
    let anchor_at = first_start.ok_or_else(|| "无法计算周期开始时间".to_string())?;
    let end_at = last_end.ok_or_else(|| "无法计算周期结束时间".to_string())?;
    transaction
        .execute(
            "UPDATE routine_cycles SET anchor_at=?1,end_at=?2,status=?3 WHERE id=?4",
            params![
                anchor_at,
                end_at,
                if open_count == 0 || end_at <= now {
                    "finished"
                } else {
                    "active"
                },
                cycle_id
            ],
        )
        .map_err(message)?;
    Ok(())
}

fn update_template_block_from_item(
    transaction: &Transaction<'_>,
    previous: &ScheduledItem,
    updated: &ScheduledItem,
) -> AppResult<()> {
    let block_id = previous
        .block_id
        .as_deref()
        .ok_or_else(|| "日常事项缺少模板块信息".to_string())?;
    let cycle_id = previous
        .cycle_id
        .as_deref()
        .ok_or_else(|| "日常事项缺少周期信息".to_string())?;
    let template_id: String = transaction
        .query_row(
            "SELECT template_id FROM routine_cycles WHERE id=?1",
            [cycle_id],
            |row| row.get(0),
        )
        .map_err(message)?;
    let duration_minutes = (updated.end_at - updated.start_at) / 60_000;
    if !(10..=720).contains(&duration_minutes) {
        return Err("同步到模板的时间块时长需要在 10 到 720 分钟之间".into());
    }
    let existing_duration: i64 = transaction
        .query_row(
            "SELECT duration_minutes FROM routine_blocks WHERE id=?1 AND template_id=?2",
            params![block_id, template_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(message)?
        .ok_or_else(|| "对应的模板时间块已不存在，只能修改本次周期".to_string())?;
    let total_duration: i64 = transaction
        .query_row(
            "SELECT COALESCE(SUM(duration_minutes),0) FROM routine_blocks WHERE template_id=?1",
            [&template_id],
            |row| row.get(0),
        )
        .map_err(message)?;
    if total_duration - existing_duration + duration_minutes > 24 * 60 {
        return Err("同步后模板总时长不能超过 24 小时".into());
    }
    transaction
        .execute(
            "UPDATE routine_blocks
             SET title=?1,duration_minutes=?2,color=?3,notes=?4
             WHERE id=?5 AND template_id=?6",
            params![
                updated.title,
                duration_minutes,
                updated.color,
                updated.notes,
                block_id,
                template_id
            ],
        )
        .map_err(message)?;
    let is_first: bool = transaction
        .query_row(
            "SELECT position=(SELECT MIN(position) FROM routine_blocks WHERE template_id=?1)
             FROM routine_blocks WHERE id=?2",
            params![template_id, block_id],
            |row| row.get(0),
        )
        .map_err(message)?;
    if is_first {
        let anchor_mode: String = transaction
            .query_row(
                "SELECT anchor_mode FROM routine_templates WHERE id=?1",
                [&template_id],
                |row| row.get(0),
            )
            .map_err(message)?;
        if anchor_mode == "fixed" {
            let fixed_start = Local
                .timestamp_millis_opt(updated.start_at)
                .single()
                .ok_or_else(|| "无法解析固定开始时间".to_string())?
                .format("%H:%M")
                .to_string();
            transaction
                .execute(
                    "UPDATE routine_templates SET fixed_start=?1,updated_at=?2 WHERE id=?3",
                    params![
                        fixed_start,
                        chrono::Utc::now().timestamp_millis(),
                        template_id
                    ],
                )
                .map_err(message)?;
        }
    }
    Ok(())
}

fn delete_template_block_for_item(
    transaction: &Transaction<'_>,
    item: &ScheduledItem,
) -> AppResult<()> {
    let block_id = item
        .block_id
        .as_deref()
        .ok_or_else(|| "日常事项缺少模板块信息".to_string())?;
    let cycle_id = item
        .cycle_id
        .as_deref()
        .ok_or_else(|| "日常事项缺少周期信息".to_string())?;
    let template_id: String = transaction
        .query_row(
            "SELECT template_id FROM routine_cycles WHERE id=?1",
            [cycle_id],
            |row| row.get(0),
        )
        .map_err(message)?;
    let block_count: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM routine_blocks WHERE template_id=?1",
            [&template_id],
            |row| row.get(0),
        )
        .map_err(message)?;
    if block_count <= 1 {
        return Err("模板至少需要一个时间块；如不再使用，请删除整个模板".into());
    }
    let removed = transaction
        .execute(
            "DELETE FROM routine_blocks WHERE id=?1 AND template_id=?2",
            params![block_id, template_id],
        )
        .map_err(message)?;
    if removed == 0 {
        return Err("对应的模板时间块已不存在，只能删除本次事项".into());
    }
    let mut statement = transaction
        .prepare("SELECT id FROM routine_blocks WHERE template_id=?1 ORDER BY position,id")
        .map_err(message)?;
    let block_ids = statement
        .query_map([&template_id], |row| row.get::<_, String>(0))
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    drop(statement);
    for (position, id) in block_ids.iter().enumerate() {
        transaction
            .execute(
                "UPDATE routine_blocks SET position=?1 WHERE id=?2",
                params![position as i64, id],
            )
            .map_err(message)?;
    }
    transaction
        .execute(
            "UPDATE routine_templates SET updated_at=?1 WHERE id=?2",
            params![chrono::Utc::now().timestamp_millis(), template_id],
        )
        .map_err(message)?;
    Ok(())
}

fn row_to_item(row: &Row<'_>) -> rusqlite::Result<ScheduledItem> {
    Ok(ScheduledItem {
        id: row.get(0)?,
        title: row.get(1)?,
        start_at: row.get(2)?,
        end_at: row.get(3)?,
        notes: row.get(4)?,
        color: row.get(5)?,
        status: row.get(6)?,
        source: row.get(7)?,
        cycle_id: row.get(8)?,
        block_id: row.get(9)?,
        series_id: row.get(10)?,
        original_start_at: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

/// 将 SQLite 行转换为时间点提醒定义。
fn row_to_point_reminder(row: &Row<'_>) -> rusqlite::Result<PointReminderDefinition> {
    let schedule_json: String = row.get(6)?;
    let schedule = serde_json::from_str(&schedule_json).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(6, rusqlite::types::Type::Text, Box::new(error))
    })?;
    Ok(PointReminderDefinition {
        id: row.get(0)?,
        title: row.get(1)?,
        notes: row.get(2)?,
        color: row.get(3)?,
        enabled: row.get(4)?,
        sound_mode: row.get(5)?,
        schedule,
        next_due_at: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        archived_at: row.get(10)?,
    })
}

/// 将 SQLite 行转换为时间点提醒 occurrence。
fn row_to_point_occurrence(row: &Row<'_>) -> rusqlite::Result<PointReminderOccurrence> {
    Ok(PointReminderOccurrence {
        id: row.get(0)?,
        reminder_id: row.get(1)?,
        title: row.get(2)?,
        notes: row.get(3)?,
        color: row.get(4)?,
        due_at: row.get(5)?,
        deliver_at: row.get(6)?,
        status: row.get(7)?,
        delivered_at: row.get(8)?,
        responded_at: row.get(9)?,
        response: row.get(10)?,
        snoozed_until: row.get(11)?,
    })
}

fn get_item(transaction: &Transaction<'_>, id: &str) -> AppResult<Option<ScheduledItem>> {
    transaction.query_row("SELECT id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at FROM scheduled_items WHERE id=?1", [id], row_to_item).optional().map_err(message)
}

fn item_for_event(
    transaction: &Transaction<'_>,
    event_id: &str,
) -> AppResult<Option<ScheduledItem>> {
    transaction.query_row("SELECT i.id,i.title,i.start_at,i.end_at,i.notes,i.color,i.status,i.source,i.cycle_id,i.block_id,i.series_id,i.original_start_at,i.created_at,i.updated_at FROM scheduled_items i JOIN reminder_events r ON r.item_id=i.id WHERE r.id=?1", [event_id], row_to_item).optional().map_err(message)
}

pub(crate) fn rebuild_reminders(
    transaction: &Transaction<'_>,
    item: &ScheduledItem,
    include_ack: bool,
) -> AppResult<()> {
    transaction.execute("DELETE FROM reminder_events WHERE item_id=?1 AND status IN ('pending','queued','showing')", [&item.id]).map_err(message)?;
    if matches!(item.status.as_str(), "completed" | "overdue") {
        return Ok(());
    }
    if include_ack {
        transaction.execute("INSERT INTO reminder_events(id,item_id,phase,due_at,status) VALUES(?1,?2,'acknowledge',?3,'pending')", params![Uuid::new_v4().to_string(),item.id,item.start_at]).map_err(message)?;
    }
    let final_due = if item.end_at - item.start_at > 10 * 60_000 {
        item.end_at - 10 * 60_000
    } else {
        item.end_at
    };
    transaction.execute("INSERT INTO reminder_events(id,item_id,phase,due_at,status) VALUES(?1,?2,'final',?3,'pending')", params![Uuid::new_v4().to_string(),item.id,final_due]).map_err(message)?;
    Ok(())
}

pub(crate) fn insert_activity(
    transaction: &Transaction<'_>,
    item_id: Option<&str>,
    kind: &str,
    title: &str,
    detail: &str,
    occurred_at: i64,
) -> AppResult<()> {
    transaction.execute("INSERT INTO activity_records(id,item_id,kind,title,detail,occurred_at) VALUES(?1,?2,?3,?4,?5,?6)", params![Uuid::new_v4().to_string(),item_id,kind,title,detail,occurred_at]).map_err(message)?;
    Ok(())
}

fn load_templates(connection: &Connection) -> AppResult<Vec<RoutineTemplate>> {
    let mut statement = connection.prepare("SELECT id,name,weekdays,anchor_mode,fixed_start,end_date,enabled,created_at,updated_at FROM routine_templates ORDER BY created_at ASC").map_err(message)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, bool>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, i64>(8)?,
            ))
        })
        .map_err(message)?;
    let mut templates = Vec::new();
    for row in rows {
        let (
            id,
            name,
            weekdays_json,
            anchor_mode,
            fixed_start,
            end_date,
            enabled,
            created_at,
            updated_at,
        ) = row.map_err(message)?;
        let mut block_statement = connection.prepare("SELECT id,title,duration_minutes,position,color,notes FROM routine_blocks WHERE template_id=?1 ORDER BY position ASC").map_err(message)?;
        let blocks = block_statement
            .query_map([&id], |row| {
                Ok(RoutineBlock {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    duration_minutes: row.get(2)?,
                    position: row.get(3)?,
                    color: row.get(4)?,
                    notes: row.get(5)?,
                })
            })
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        templates.push(RoutineTemplate {
            id,
            name,
            weekdays: serde_json::from_str(&weekdays_json).map_err(message)?,
            anchor_mode,
            fixed_start,
            end_date,
            enabled,
            blocks,
            created_at,
            updated_at,
        });
    }
    Ok(templates)
}

fn validate_item(input: &SaveItemInput) -> AppResult<()> {
    if input.title.trim().is_empty() {
        return Err("待办标题不能为空".into());
    }
    if input.title.chars().count() > 80 {
        return Err("待办标题不能超过 80 个字符".into());
    }
    if input.end_at <= input.start_at {
        return Err("结束时间需要晚于开始时间".into());
    }
    if input.end_at - input.start_at > 7 * 24 * 60 * 60 * 1000 {
        return Err("单个待办不能超过 7 天".into());
    }
    if !input.color.starts_with('#') || input.color.len() != 7 {
        return Err("颜色格式无效".into());
    }
    Ok(())
}

fn parse_routine_end_date(value: Option<&str>) -> AppResult<Option<NaiveDate>> {
    value
        .map(|date| {
            NaiveDate::parse_from_str(date, "%Y-%m-%d")
                .map_err(|_| "计划结束日期格式无效".to_string())
        })
        .transpose()
}

fn validate_template(input: &SaveRoutineTemplateInput) -> AppResult<()> {
    if input.name.trim().is_empty() {
        return Err("模板名称不能为空".into());
    }
    if input.weekdays.is_empty() || input.weekdays.iter().any(|day| *day > 6) {
        return Err("请选择有效的适用星期".into());
    }
    if !["first_available", "fixed", "manual"].contains(&input.anchor_mode.as_str()) {
        return Err("无效的开始方式".into());
    }
    parse_routine_end_date(input.end_date.as_deref())?;
    if input.anchor_mode == "fixed"
        && input
            .fixed_start
            .as_deref()
            .and_then(|value| NaiveTime::parse_from_str(value, "%H:%M").ok())
            .is_none()
    {
        return Err("请设置有效的固定开始时间".into());
    }
    if input.blocks.is_empty() {
        return Err("至少添加一个时间块".into());
    }
    let total: i64 = input
        .blocks
        .iter()
        .map(|block| block.duration_minutes)
        .sum();
    if total > 24 * 60 {
        return Err("一套日常计划总时长不能超过 24 小时".into());
    }
    if input
        .blocks
        .iter()
        .any(|block| block.title.trim().is_empty() || !(10..=720).contains(&block.duration_minutes))
    {
        return Err("时间块名称不能为空，时长需要在 10 到 720 分钟之间".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir_in;

    fn database() -> Database {
        let directory = tempdir_in("target").expect("temp directory");
        let path = directory.keep().join("test.db");
        Database::open(&path).expect("database")
    }

    fn template(db: &Database, name: &str, durations: &[i64], enabled: bool) -> RoutineTemplate {
        db.save_template(SaveRoutineTemplateInput {
            id: None,
            name: name.into(),
            weekdays: vec![0, 1, 2, 3, 4, 5, 6],
            anchor_mode: "manual".into(),
            fixed_start: None,
            end_date: None,
            enabled,
            blocks: durations
                .iter()
                .enumerate()
                .map(|(index, duration)| crate::models::SaveRoutineBlockInput {
                    id: None,
                    title: format!("block {}", index + 1),
                    duration_minutes: *duration,
                    color: "#208bee".into(),
                    notes: String::new(),
                })
                .collect(),
        })
        .expect("save template")
    }

    #[test]
    fn short_item_final_reminder_is_at_end() {
        let db = database();
        let start = chrono::Utc::now().timestamp_millis() + 60_000;
        let item = db
            .save_item(SaveItemInput {
                id: None,
                title: "短任务".into(),
                start_at: start,
                end_at: start + 8 * 60_000,
                notes: "".into(),
                color: "#208bee".into(),
                routine_update_scope: None,
            })
            .expect("save item");
        let connection = db.lock().expect("lock");
        let due: i64 = connection
            .query_row(
                "SELECT due_at FROM reminder_events WHERE item_id=?1 AND phase='final'",
                [&item.id],
                |row| row.get(0),
            )
            .expect("final due");
        assert_eq!(due, item.end_at);
    }

    #[test]
    fn skipped_item_is_retained_and_pending_reminders_are_stopped() {
        let db = database();
        let start = chrono::Utc::now().timestamp_millis() + 60_000;
        let item = db
            .save_item(SaveItemInput {
                id: None,
                title: "可跳过任务".into(),
                start_at: start,
                end_at: start + 30 * 60_000,
                notes: String::new(),
                color: "#208bee".into(),
                routine_update_scope: None,
            })
            .expect("save item");

        db.set_item_status(&item.id, "skipped").expect("skip item");

        let items = db
            .list_items(start - 1, item.end_at + 1)
            .expect("list retained item");
        assert_eq!(items[0].status, "skipped");
        let connection = db.lock().expect("lock database");
        let pending: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM reminder_events
                 WHERE item_id=?1 AND status IN ('pending','queued','showing')",
                [&item.id],
                |row| row.get(0),
            )
            .expect("count pending reminders");
        assert_eq!(pending, 0);
    }

    #[test]
    fn projected_point_occurrence_can_be_skipped_without_archiving_definition() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let due_at = now + 60_000;
        let reminder = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "喝水".into(),
                    notes: String::new(),
                    color: "#208bee".into(),
                    enabled: true,
                    sound_mode: "inherit".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Once { at: due_at },
                },
                now,
            )
            .expect("save reminder");

        let occurrence = db
            .skip_point_occurrence(None, Some(&reminder.id), Some(due_at), now)
            .expect("skip projected occurrence");

        assert_eq!(occurrence.status, "skipped");
        assert!(db
            .list_point_reminders(false)
            .expect("list definitions")
            .iter()
            .any(|entry| entry.id == reminder.id && entry.enabled));
        assert_eq!(
            db.list_point_occurrences(due_at, due_at + 1, Some(&reminder.id))
                .expect("list skipped occurrence")[0]
                .status,
            "skipped"
        );
    }

    #[test]
    fn long_item_final_reminder_is_ten_minutes_early() {
        let db = database();
        let start = chrono::Utc::now().timestamp_millis() + 60_000;
        let item = db
            .save_item(SaveItemInput {
                id: None,
                title: "长任务".into(),
                start_at: start,
                end_at: start + 60 * 60_000,
                notes: "".into(),
                color: "#208bee".into(),
                routine_update_scope: None,
            })
            .expect("save item");
        let connection = db.lock().expect("lock");
        let due: i64 = connection
            .query_row(
                "SELECT due_at FROM reminder_events WHERE item_id=?1 AND phase='final'",
                [&item.id],
                |row| row.get(0),
            )
            .expect("final due");
        assert_eq!(due, item.end_at - 10 * 60_000);
    }

    #[test]
    fn missed_start_and_end_only_queue_the_final_reminder() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let item = db
            .save_item(SaveItemInput {
                id: None,
                title: "missed item".into(),
                start_at: now - 60 * 60_000,
                end_at: now - 5 * 60_000,
                notes: "".into(),
                color: "#208bee".into(),
                routine_update_scope: None,
            })
            .expect("save missed item");
        let due = db.take_due_reminders(now).expect("take reminders");
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].item.id, item.id);
        assert_eq!(due[0].phase, "final");
    }

    #[test]
    fn deferring_rebuilds_the_final_reminder() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let item = db
            .save_item(SaveItemInput {
                id: None,
                title: "defer item".into(),
                start_at: now - 50 * 60_000,
                end_at: now + 10 * 60_000,
                notes: "".into(),
                color: "#7c6cf2".into(),
                routine_update_scope: None,
            })
            .expect("save defer item");
        let due = db.take_due_reminders(now).expect("take reminders");
        let final_event = due
            .iter()
            .find(|reminder| reminder.phase == "final")
            .expect("final reminder");
        let deferred = db
            .defer_reminder(&final_event.event_id, 30)
            .expect("defer reminder");
        assert_eq!(deferred.end_at, item.end_at + 30 * 60_000);
        let connection = db.lock().expect("lock");
        let new_due: i64 = connection
            .query_row(
                "SELECT due_at FROM reminder_events WHERE item_id=?1 AND phase='final' AND status='pending' ORDER BY due_at DESC LIMIT 1",
                [&item.id],
                |row| row.get(0),
            )
            .expect("new final due");
        assert_eq!(new_due, deferred.end_at - 10 * 60_000);
    }

    #[test]
    fn manual_start_is_idempotent_and_can_restart_after_finish() {
        let db = database();
        let template = template(&db, "manual lifecycle", &[30], false);
        let now = chrono::Utc::now().timestamp_millis() + 60_000;
        let first = db
            .start_routine(&template.id, now)
            .expect("first manual start");
        assert_eq!(first.outcome, "started");
        let duplicate = db
            .start_routine(&template.id, now + 1)
            .expect("duplicate manual start");
        assert_eq!(duplicate.outcome, "alreadyRunning");
        assert_eq!(duplicate.cycle.id, first.cycle.id);

        let restarted = db
            .start_routine(&template.id, first.cycle.end_at + 1)
            .expect("restart after finish");
        assert_eq!(restarted.outcome, "started");
        assert_ne!(restarted.cycle.id, first.cycle.id);
    }

    #[test]
    fn another_active_cycle_queues_a_new_template() {
        let db = database();
        let first_template = template(&db, "first queue", &[60], false);
        let second_template = template(&db, "second queue", &[45], false);
        let now = chrono::Utc::now().timestamp_millis() + 60_000;
        let first = db
            .start_routine(&first_template.id, now)
            .expect("start first");
        let second = db
            .start_routine(&second_template.id, now + 1)
            .expect("queue second");
        assert_eq!(second.outcome, "queued");
        assert_eq!(second.cycle.anchor_at, first.cycle.end_at);
        assert_eq!(second.cycle.status, "queued");
    }

    #[test]
    fn automatic_cycle_is_created_only_once_per_service_day() {
        let db = database();
        let input = SaveRoutineTemplateInput {
            id: None,
            name: "automatic once".into(),
            weekdays: vec![0, 1, 2, 3, 4, 5, 6],
            anchor_mode: "first_available".into(),
            fixed_start: None,
            end_date: None,
            enabled: true,
            blocks: vec![crate::models::SaveRoutineBlockInput {
                id: None,
                title: "automatic block".into(),
                duration_minutes: 10,
                color: "#34b27b".into(),
                notes: String::new(),
            }],
        };
        db.save_template(input).expect("save automatic template");
        let now = chrono::Utc::now().timestamp_millis();
        assert!(db
            .ensure_routine_cycle(now)
            .expect("first ensure")
            .is_some());
        assert!(db
            .ensure_routine_cycle(now + 1)
            .expect("second ensure")
            .is_none());
    }

    #[test]
    fn routine_end_date_round_trips_and_stops_after_the_inclusive_day() {
        let db = database();
        let end_date = "2099-01-15";
        let saved = db
            .save_template(SaveRoutineTemplateInput {
                id: None,
                name: "limited automatic routine".into(),
                weekdays: vec![0, 1, 2, 3, 4, 5, 6],
                anchor_mode: "first_available".into(),
                fixed_start: None,
                end_date: Some(end_date.into()),
                enabled: true,
                blocks: vec![crate::models::SaveRoutineBlockInput {
                    id: None,
                    title: "limited block".into(),
                    duration_minutes: 10,
                    color: "#34b27b".into(),
                    notes: String::new(),
                }],
            })
            .expect("save limited routine");
        assert_eq!(saved.end_date.as_deref(), Some(end_date));
        assert_eq!(
            db.list_templates().expect("list templates")[0]
                .end_date
                .as_deref(),
            Some(end_date)
        );

        let inclusive_day = Local
            .with_ymd_and_hms(2099, 1, 15, 12, 0, 0)
            .single()
            .expect("inclusive local day")
            .timestamp_millis();
        let next_day = Local
            .with_ymd_and_hms(2099, 1, 16, 12, 0, 0)
            .single()
            .expect("next local day")
            .timestamp_millis();
        assert!(db
            .ensure_routine_cycle(inclusive_day)
            .expect("run on inclusive day")
            .is_some());
        assert!(db
            .ensure_routine_cycle(next_day)
            .expect("skip after end date")
            .is_none());
        assert_eq!(
            db.start_routine(&saved.id, next_day).unwrap_err(),
            "计划已结束，请先修改结束日期"
        );
    }

    #[test]
    fn expired_routine_does_not_reserve_its_weekdays() {
        let db = database();
        let old = db
            .save_template(SaveRoutineTemplateInput {
                id: None,
                name: "expired routine".into(),
                weekdays: vec![1, 2, 3, 4, 5],
                anchor_mode: "manual".into(),
                fixed_start: None,
                end_date: Some("1900-01-01".into()),
                enabled: true,
                blocks: vec![crate::models::SaveRoutineBlockInput {
                    id: None,
                    title: "old block".into(),
                    duration_minutes: 10,
                    color: "#208bee".into(),
                    notes: String::new(),
                }],
            })
            .expect("save expired routine");
        let current = db
            .save_template(SaveRoutineTemplateInput {
                id: None,
                name: "current routine".into(),
                weekdays: old.weekdays.clone(),
                anchor_mode: "manual".into(),
                fixed_start: None,
                end_date: None,
                enabled: true,
                blocks: vec![crate::models::SaveRoutineBlockInput {
                    id: None,
                    title: "current block".into(),
                    duration_minutes: 10,
                    color: "#34b27b".into(),
                    notes: String::new(),
                }],
            })
            .expect("expired routine should not conflict");

        assert!(old.enabled);
        assert!(current.enabled);
    }

    #[test]
    fn routine_edit_shifts_tail_and_updates_template() {
        let db = database();
        let template = template(&db, "editable", &[60, 60], false);
        let now = chrono::Utc::now().timestamp_millis() + 60_000;
        let cycle = db
            .start_routine(&template.id, now)
            .expect("start routine")
            .cycle;
        let mut items = db
            .list_items(cycle.anchor_at, cycle.end_at + 1)
            .expect("list cycle items");
        items.sort_by_key(|item| item.start_at);
        let first = items[0].clone();
        let second = items[1].clone();
        let mutation = db
            .save_item_mutation(SaveItemInput {
                id: Some(first.id.clone()),
                title: "updated block".into(),
                start_at: first.start_at,
                end_at: first.end_at + 30 * 60_000,
                notes: "updated notes".into(),
                color: "#ff5b57".into(),
                routine_update_scope: Some("cycleAndTemplate".into()),
            })
            .expect("edit routine item");
        assert!(mutation.affected_item_ids.contains(&second.id));
        let shifted = db
            .list_items(second.start_at, cycle.end_at + 31 * 60_000)
            .expect("list shifted items")
            .into_iter()
            .find(|item| item.id == second.id)
            .expect("shifted second item");
        assert_eq!(shifted.start_at, second.start_at + 30 * 60_000);
        let updated_template = db
            .list_templates()
            .expect("list templates")
            .into_iter()
            .find(|entry| entry.id == template.id)
            .expect("updated template");
        assert_eq!(updated_template.blocks[0].title, "updated block");
        assert_eq!(updated_template.blocks[0].duration_minutes, 90);
    }

    #[test]
    fn deleting_only_cycle_item_cancels_cycle_but_preserves_template() {
        let db = database();
        let template = template(&db, "single block", &[30], false);
        let now = chrono::Utc::now().timestamp_millis() + 60_000;
        let cycle = db
            .start_routine(&template.id, now)
            .expect("start routine")
            .cycle;
        let item = db
            .list_items(cycle.anchor_at, cycle.end_at + 1)
            .expect("list item")
            .remove(0);
        db.delete_item(&item.id, Some("cycleOnly"))
            .expect("delete current cycle item");
        let summary = db
            .list_routine_cycles(cycle.anchor_at - 1, cycle.end_at + 1, now)
            .expect("list cycle")
            .into_iter()
            .find(|entry| entry.id == cycle.id)
            .expect("cancelled cycle");
        assert_eq!(summary.status, "cancelled");
        assert_eq!(summary.item_count, 0);
        assert_eq!(db.list_templates().expect("templates")[0].blocks.len(), 1);
    }

    #[test]
    fn point_reminder_occurrence_can_be_completed_and_is_audited() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let reminder = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "喝水".into(),
                    notes: "喝一杯水".into(),
                    color: "#208bee".into(),
                    enabled: true,
                    sound_mode: "inherit".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Once {
                        at: now + 1_000,
                    },
                },
                now,
            )
            .expect("save point reminder");
        let due = db
            .take_due_point_reminders(now + 2_000, 60, true)
            .expect("take point reminder");
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].occurrence.status, "queued");
        db.mark_point_showing(&due[0].occurrence.id, now + 2_000)
            .expect("mark showing");
        let completed = db
            .complete_point_occurrence(&due[0].occurrence.id, now + 3_000)
            .expect("complete occurrence");
        assert_eq!(completed.status, "completed");
        let history = db
            .list_point_occurrences(now, now + 10_000, Some(&reminder.id))
            .expect("list occurrence history");
        assert_eq!(history[0].status, "completed");
        assert!(db
            .list_activities(20)
            .expect("list activities")
            .iter()
            .any(|activity| activity.kind == "completed" && activity.title.contains("喝水")));
    }

    #[test]
    fn interval_point_reminder_round_trips_with_camel_case_storage() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let saved = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "定时喝水".into(),
                    notes: String::new(),
                    color: "#208bee".into(),
                    enabled: true,
                    sound_mode: "inherit".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Interval {
                        start_date: "2099-01-05".into(),
                        window_start: "09:00".into(),
                        window_end: "18:00".into(),
                        interval_minutes: 60,
                        weekdays: vec![1, 2, 3, 4, 5],
                        repeat_kind: Some(crate::point_reminders::IntervalRepeatKind::Weekdays),
                        end_date: None,
                    },
                },
                now,
            )
            .expect("save interval reminder");

        let loaded = db
            .list_point_reminders(false)
            .expect("list interval reminder")
            .into_iter()
            .find(|entry| entry.id == saved.id)
            .expect("saved interval reminder");
        assert_eq!(loaded.schedule, saved.schedule);

        let connection = db.lock().expect("database lock");
        let schedule_json: String = connection
            .query_row(
                "SELECT schedule_json FROM point_reminders WHERE id=?1",
                [&saved.id],
                |row| row.get(0),
            )
            .expect("stored schedule json");
        assert!(schedule_json.contains("\"startDate\""));
        assert!(schedule_json.contains("\"intervalMinutes\""));
        assert!(!schedule_json.contains("start_date"));
    }

    #[test]
    fn point_reminder_snooze_preserves_definition_and_moves_only_current_occurrence() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let reminder = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "休息".into(),
                    notes: String::new(),
                    color: "#34b27b".into(),
                    enabled: true,
                    sound_mode: "off".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Once {
                        at: now + 1_000,
                    },
                },
                now,
            )
            .expect("save point reminder");
        let due = db
            .take_due_point_reminders(now + 2_000, 60, true)
            .expect("take point reminder");
        db.mark_point_showing(&due[0].occurrence.id, now + 2_000)
            .expect("mark showing");
        let snoozed = db
            .snooze_point_occurrence(&due[0].occurrence.id, 5, now + 3_000)
            .expect("snooze occurrence");
        assert_eq!(snoozed.status, "snoozed");
        assert_eq!(snoozed.deliver_at, now + 303_000);
        assert!(db
            .list_point_reminders(false)
            .expect("list definitions")
            .iter()
            .any(|entry| entry.id == reminder.id));
        assert!(db
            .list_activities(20)
            .expect("list activities")
            .iter()
            .any(|activity| activity.kind == "snoozed"));
    }

    /// 超过宽限期的 occurrence 应记录为错过，且不能再次进入弹窗队列。
    #[test]
    fn expired_point_occurrence_is_missed_and_audited() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let reminder = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "服药".into(),
                    notes: String::new(),
                    color: "#ff5b57".into(),
                    enabled: true,
                    sound_mode: "inherit".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Once {
                        at: now - 120_000,
                    },
                },
                now - 180_000,
            )
            .expect("save expired reminder");
        let due = db
            .take_due_point_reminders(now, 60, true)
            .expect("process expired reminder");
        assert!(due.is_empty());
        let history = db
            .list_point_occurrences(now - 180_000, now + 1, Some(&reminder.id))
            .expect("list missed history");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, "missed");
        assert!(db
            .list_activities(20)
            .expect("list activities")
            .iter()
            .any(|activity| activity.kind == "missed" && activity.title.contains("服药")));
    }

    /// 归档提醒定义只能终止未来触发，已经完成的历史 occurrence 必须保留。
    #[test]
    fn archiving_point_reminder_preserves_completed_history() {
        let db = database();
        let now = chrono::Utc::now().timestamp_millis();
        let reminder = db
            .save_point_reminder(
                crate::point_reminders::SavePointReminderInput {
                    id: None,
                    title: "站立休息".into(),
                    notes: String::new(),
                    color: "#34b27b".into(),
                    enabled: true,
                    sound_mode: "off".into(),
                    schedule: crate::point_reminders::PointReminderSchedule::Once {
                        at: now + 1_000,
                    },
                },
                now,
            )
            .expect("save point reminder");
        let due = db
            .take_due_point_reminders(now + 2_000, 60, true)
            .expect("take point reminder");
        db.complete_point_occurrence(&due[0].occurrence.id, now + 3_000)
            .expect("complete occurrence");
        db.archive_point_reminder(&reminder.id, now + 4_000)
            .expect("archive reminder");

        assert!(db
            .list_point_reminders(false)
            .expect("list active reminders")
            .is_empty());
        let history = db
            .list_point_occurrences(now, now + 10_000, Some(&reminder.id))
            .expect("list archived history");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, "completed");
    }

    #[test]
    fn v1_empty_cycle_is_cancelled_and_unique_constraint_is_removed() {
        let directory = tempdir_in("target").expect("temp directory");
        let path = directory.keep().join("migration-v1.db");
        let connection = Connection::open(&path).expect("open v1 database");
        connection
            .execute_batch(
                "CREATE TABLE routine_templates (
                    id TEXT PRIMARY KEY,name TEXT NOT NULL,weekdays TEXT NOT NULL,
                    anchor_mode TEXT NOT NULL,fixed_start TEXT,enabled INTEGER NOT NULL,
                    created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
                 );
                 CREATE TABLE routine_blocks (
                    id TEXT PRIMARY KEY,template_id TEXT NOT NULL,title TEXT NOT NULL,
                    duration_minutes INTEGER NOT NULL,position INTEGER NOT NULL,color TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT ''
                 );
                 CREATE TABLE routine_cycles (
                    id TEXT PRIMARY KEY,template_id TEXT NOT NULL,service_date TEXT NOT NULL,
                    anchor_at INTEGER NOT NULL,end_at INTEGER NOT NULL,status TEXT NOT NULL,
                    UNIQUE(template_id,service_date)
                 );
                 INSERT INTO routine_templates VALUES(
                    'template-v1','legacy','[0,1,2,3,4,5,6]','manual',NULL,0,1,1
                 );
                 INSERT INTO routine_blocks VALUES(
                    'block-v1','template-v1','legacy block',30,0,'#208bee',''
                 );
                 INSERT INTO routine_cycles VALUES(
                    'empty-v1','template-v1','2026-07-23',1,2,'finished'
                 );",
            )
            .expect("create v1 schema");
        drop(connection);

        let db = Database::open(&path).expect("migrate v1 database");
        assert_eq!(
            db.list_templates().expect("migrated templates")[0].end_date,
            None
        );
        let status: String = db
            .lock()
            .expect("lock migrated database")
            .query_row(
                "SELECT status FROM routine_cycles WHERE id='empty-v1'",
                [],
                |row| row.get(0),
            )
            .expect("legacy cycle status");
        assert_eq!(status, "cancelled");
        let start = db
            .start_routine("template-v1", chrono::Utc::now().timestamp_millis())
            .expect("start migrated template");
        assert_eq!(start.outcome, "started");
        assert_eq!(start.cycle.item_count, 1);
    }
}
