use std::collections::HashSet;

use chrono::{Datelike, Duration, Local, NaiveDate, NaiveTime, TimeZone};
use rusqlite::{params, OptionalExtension, Row, Transaction};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    db::{insert_activity, rebuild_reminders, Database},
    error::{message, AppResult},
    models::ScheduledItem,
    schedule_series::{
        self, SaveScheduleSeriesInput, ScheduleProjection, ScheduleRepeatRule, ScheduleSeries,
    },
};

const ITEM_COLUMNS: &str =
    "id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,series_id,original_start_at,created_at,updated_at";

/// 月历统一读取的扁平条目，既能表达真实日程，也能表达只读的未来投影。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEntry {
    pub id: String,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
    pub status: String,
    pub source: String,
    pub is_preview: bool,
    pub preview_kind: Option<String>,
    pub item_id: Option<String>,
    pub series_id: Option<String>,
    pub original_start_at: Option<i64>,
    pub template_id: Option<String>,
    pub service_date: Option<String>,
    pub routine_occurrence_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipCalendarEntryInput {
    pub item_id: Option<String>,
    pub series_id: Option<String>,
    pub original_start_at: Option<i64>,
    pub template_id: Option<String>,
    pub service_date: Option<String>,
    pub routine_occurrence_key: Option<String>,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
}

/// 编辑系列 occurrence 时同时携带作用范围与可选的新重复规则。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveScheduleOccurrenceInput {
    pub item_id: Option<String>,
    pub series_id: String,
    pub original_start_at: i64,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
    pub scope: String,
    pub repeat: Option<ScheduleRepeatRule>,
    pub end_date: Option<String>,
}

/// 系列 occurrence 修改的返回值；仅本次返回 item，其余范围返回生效后的系列。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleMutationResult {
    pub item: Option<ScheduledItem>,
    pub series: Option<ScheduleSeries>,
    pub affected_item_ids: Vec<String>,
}

impl Database {
    /// 查询重复日程系列，默认隐藏已经归档的系列。
    pub fn list_schedule_series(&self, include_archived: bool) -> AppResult<Vec<ScheduleSeries>> {
        let connection = self.lock()?;
        let sql = if include_archived {
            "SELECT id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,enabled,next_start_at,created_at,updated_at,archived_at
             FROM schedule_series ORDER BY created_at"
        } else {
            "SELECT id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,enabled,next_start_at,created_at,updated_at,archived_at
             FROM schedule_series WHERE archived_at IS NULL ORDER BY created_at"
        };
        let mut statement = connection.prepare(sql).map_err(message)?;
        let series = statement
            .query_map([], row_to_series)
            .map_err(message)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(message)?;
        Ok(series)
    }

    /// 原子创建或更新系列；可在同一事务内把现有一次性日程转换为系列。
    pub fn save_schedule_series(
        &self,
        input: SaveScheduleSeriesInput,
        now: i64,
    ) -> AppResult<ScheduleSeries> {
        schedule_series::validate_input(&input)?;
        let duration_minutes = schedule_series::duration_minutes(input.start_at, input.end_at)?;
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let existing = input
            .id
            .as_deref()
            .map(|id| get_series(&transaction, id))
            .transpose()?
            .flatten();
        let id = existing
            .as_ref()
            .map(|series| series.id.clone())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let created_at = existing
            .as_ref()
            .map(|series| series.created_at)
            .unwrap_or(now);
        let mut series = ScheduleSeries {
            id: id.clone(),
            title: input.title.trim().to_string(),
            notes: input.notes.trim().to_string(),
            color: input.color,
            enabled: input.enabled,
            first_start_at: input.start_at,
            duration_minutes,
            repeat: input.repeat,
            end_date: input.end_date,
            next_start_at: None,
            created_at,
            updated_at: now,
            archived_at: None,
        };
        series.next_start_at = schedule_series::next_occurrence(&series, now.saturating_sub(1))?
            .map(|projection| projection.start_at);
        let repeat_json = serde_json::to_string(&series.repeat).map_err(message)?;
        transaction
            .execute(
                "INSERT INTO schedule_series(
                    id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,
                    enabled,next_start_at,created_at,updated_at,archived_at
                 ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,NULL)
                 ON CONFLICT(id) DO UPDATE SET
                    title=excluded.title,notes=excluded.notes,color=excluded.color,
                    first_start_at=excluded.first_start_at,duration_ms=excluded.duration_ms,
                    repeat_json=excluded.repeat_json,end_date=excluded.end_date,
                    enabled=excluded.enabled,next_start_at=excluded.next_start_at,
                    updated_at=excluded.updated_at,archived_at=NULL",
                params![
                    series.id,
                    series.title,
                    series.notes,
                    series.color,
                    series.first_start_at,
                    series.duration_minutes * 60_000,
                    repeat_json,
                    series.end_date,
                    series.enabled,
                    series.next_start_at,
                    series.created_at,
                    series.updated_at
                ],
            )
            .map_err(message)?;

        // 更新规则时只重算未来未处理实例；历史完成与逾期记录保持不变。
        if existing.is_some() {
            transaction
                .execute(
                    "DELETE FROM scheduled_items
                     WHERE series_id=?1 AND start_at>=?2
                       AND status NOT IN ('completed','overdue','skipped')",
                    params![id, now],
                )
                .map_err(message)?;
            transaction
                .execute(
                    "DELETE FROM schedule_series_exceptions
                     WHERE series_id=?1 AND original_start_at>=?2",
                    params![id, now],
                )
                .map_err(message)?;
        }
        if let Some(source_item_id) = input.source_item_id.as_deref() {
            transaction
                .execute(
                    "DELETE FROM scheduled_items
                     WHERE id=?1 AND series_id IS NULL AND source='one_off'",
                    [source_item_id],
                )
                .map_err(message)?;
        }
        transaction.commit().map_err(message)?;
        Ok(series)
    }

    /// 修改某一次、从某次开始或整个重复日程系列。
    pub fn save_schedule_occurrence(
        &self,
        input: SaveScheduleOccurrenceInput,
        now: i64,
    ) -> AppResult<ScheduleMutationResult> {
        validate_occurrence_input(&input)?;
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let original = get_series(&transaction, &input.series_id)?
            .ok_or_else(|| "重复日程系列不存在".to_string())?;
        match input.scope.as_str() {
            "onlyThis" => {
                let result = save_only_this_occurrence(&transaction, &input, now)?;
                transaction.commit().map_err(message)?;
                Ok(result)
            }
            "thisAndFuture" => {
                let affected = delete_future_series_items(
                    &transaction,
                    &input.series_id,
                    input.original_start_at,
                )?;
                truncate_series_before(&transaction, &original, input.original_start_at, now)?;
                let series = insert_split_series(&transaction, &original, &input, now)?;
                transaction.commit().map_err(message)?;
                Ok(ScheduleMutationResult {
                    item: None,
                    series: Some(series),
                    affected_item_ids: affected,
                })
            }
            "entireSeries" => {
                let affected = delete_future_series_items(&transaction, &input.series_id, now)?;
                let series = update_entire_series(&transaction, &original, &input, now)?;
                transaction.commit().map_err(message)?;
                Ok(ScheduleMutationResult {
                    item: None,
                    series: Some(series),
                    affected_item_ids: affected,
                })
            }
            _ => Err("无效的重复日程修改范围".into()),
        }
    }

    /// 删除普通日程或按范围排除、截断、归档重复日程。
    pub fn delete_schedule_item(
        &self,
        item_id: Option<&str>,
        series_id: Option<&str>,
        original_start_at: Option<i64>,
        scope: &str,
        now: i64,
    ) -> AppResult<Vec<String>> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        if series_id.is_none() {
            let id = item_id.ok_or_else(|| "缺少待删除日程 ID".to_string())?;
            transaction
                .execute("DELETE FROM scheduled_items WHERE id=?1", [id])
                .map_err(message)?;
            transaction.commit().map_err(message)?;
            return Ok(vec![id.to_string()]);
        }
        let series_id = series_id.unwrap_or_default();
        let original_start_at =
            original_start_at.ok_or_else(|| "缺少系列 occurrence 原始时间".to_string())?;
        let affected = match scope {
            "onlyThis" => {
                transaction
                    .execute(
                        "INSERT INTO schedule_series_exceptions(
                            series_id,original_start_at,kind,replacement_item_id,created_at
                         ) VALUES(?1,?2,'excluded',NULL,?3)
                         ON CONFLICT(series_id,original_start_at) DO UPDATE SET
                            kind='excluded',replacement_item_id=NULL,created_at=excluded.created_at",
                        params![series_id, original_start_at, now],
                    )
                    .map_err(message)?;
                let ids = item_ids_for_series_range(
                    &transaction,
                    series_id,
                    original_start_at,
                    original_start_at,
                )?;
                transaction
                    .execute(
                        "DELETE FROM scheduled_items
                         WHERE series_id=?1 AND original_start_at=?2",
                        params![series_id, original_start_at],
                    )
                    .map_err(message)?;
                ids
            }
            "thisAndFuture" => {
                let series = get_series(&transaction, series_id)?
                    .ok_or_else(|| "重复日程系列不存在".to_string())?;
                let ids = delete_future_series_items(&transaction, series_id, original_start_at)?;
                truncate_series_before(&transaction, &series, original_start_at, now)?;
                ids
            }
            "entireSeries" => {
                transaction
                    .execute(
                        "UPDATE schedule_series
                         SET enabled=0,next_start_at=NULL,archived_at=?1,updated_at=?1
                         WHERE id=?2",
                        params![now, series_id],
                    )
                    .map_err(message)?;
                delete_future_series_items(&transaction, series_id, now)?
            }
            _ => return Err("无效的重复日程删除范围".into()),
        };
        transaction.commit().map_err(message)?;
        Ok(affected)
    }

    /// 仅跳过统一日程中的当前 occurrence，并保留一条可查询的历史记录。
    pub fn skip_calendar_entry(
        &self,
        input: SkipCalendarEntryInput,
        now: i64,
    ) -> AppResult<Vec<String>> {
        if let Some(item_id) = input.item_id.as_deref() {
            self.set_item_status(item_id, "skipped")?;
            return Ok(vec![item_id.to_string()]);
        }
        if input.title.trim().is_empty() || input.end_at <= input.start_at {
            return Err("待跳过日程数据无效".into());
        }
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        if let (Some(series_id), Some(original_start_at)) =
            (input.series_id.as_deref(), input.original_start_at)
        {
            let series = get_series(&transaction, series_id)?
                .ok_or_else(|| "重复日程系列不存在".to_string())?;
            let projection = schedule_series::project_range(
                &series,
                original_start_at,
                original_start_at.saturating_add(1),
                1,
            )?
            .into_iter()
            .next()
            .ok_or_else(|| "无法生成重复日程 occurrence".to_string())?;
            let item_id = Uuid::new_v4().to_string();
            transaction
                .execute(
                    "INSERT OR IGNORE INTO scheduled_items(
                        id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,
                        series_id,original_start_at,created_at,updated_at
                     ) VALUES(?1,?2,?3,?4,?5,?6,'skipped','schedule_series',NULL,NULL,?7,?8,?9,?9)",
                    params![
                        item_id,
                        projection.title,
                        projection.start_at,
                        projection.end_at,
                        projection.notes,
                        projection.color,
                        series_id,
                        original_start_at,
                        now
                    ],
                )
                .map_err(message)?;
            let persisted_id: String = transaction
                .query_row(
                    "SELECT id FROM scheduled_items
                     WHERE series_id=?1 AND original_start_at=?2",
                    params![series_id, original_start_at],
                    |row| row.get(0),
                )
                .map_err(message)?;
            transaction
                .execute(
                    "UPDATE scheduled_items SET status='skipped',updated_at=?1 WHERE id=?2",
                    params![now, persisted_id],
                )
                .map_err(message)?;
            transaction
                .execute(
                    "UPDATE reminder_events SET status='skipped',responded_at=?1,response='skipped'
                     WHERE item_id=?2 AND status IN ('pending','queued','showing')",
                    params![now, persisted_id],
                )
                .map_err(message)?;
            transaction
                .execute(
                    "INSERT INTO schedule_series_exceptions(
                        series_id,original_start_at,kind,replacement_item_id,created_at
                     ) VALUES(?1,?2,'skipped',?3,?4)
                     ON CONFLICT(series_id,original_start_at) DO UPDATE SET
                        kind='skipped',replacement_item_id=excluded.replacement_item_id,
                        created_at=excluded.created_at",
                    params![series_id, original_start_at, persisted_id, now],
                )
                .map_err(message)?;
            insert_activity(
                &transaction,
                Some(&persisted_id),
                "skipped",
                &format!("已跳过 · {}", input.title),
                "仅跳过本次重复日程",
                now,
            )?;
            transaction.commit().map_err(message)?;
            return Ok(vec![persisted_id]);
        }
        let template_id = input
            .template_id
            .as_deref()
            .ok_or_else(|| "缺少日常计划模板 ID".to_string())?;
        let service_date = input
            .service_date
            .as_deref()
            .ok_or_else(|| "缺少日常计划日期".to_string())?;
        let occurrence_key = input
            .routine_occurrence_key
            .as_deref()
            .ok_or_else(|| "缺少日常计划 occurrence 标识".to_string())?;
        transaction
            .execute(
                "INSERT INTO routine_occurrence_states(
                    template_id,service_date,occurrence_key,status,title,start_at,end_at,
                    notes,color,created_at,updated_at
                 ) VALUES(?1,?2,?3,'skipped',?4,?5,?6,?7,?8,?9,?9)
                 ON CONFLICT(template_id,service_date,occurrence_key) DO UPDATE SET
                    status='skipped',title=excluded.title,start_at=excluded.start_at,
                    end_at=excluded.end_at,notes=excluded.notes,color=excluded.color,
                    updated_at=excluded.updated_at",
                params![
                    template_id,
                    service_date,
                    occurrence_key,
                    input.title,
                    input.start_at,
                    input.end_at,
                    input.notes,
                    input.color,
                    now
                ],
            )
            .map_err(message)?;
        insert_activity(
            &transaction,
            None,
            "skipped",
            &format!("已跳过 · {}", input.title),
            "仅跳过本次日常计划",
            now,
        )?;
        transaction.commit().map_err(message)?;
        Ok(Vec::new())
    }

    /// 返回月历统一条目：真实日程优先，系列和日常计划只投影尚未物化的未来日期。
    pub fn list_calendar_entries(
        &self,
        range_start: i64,
        range_end: i64,
    ) -> AppResult<Vec<CalendarEntry>> {
        if range_end <= range_start || range_end - range_start > 400 * 24 * 60 * 60 * 1000 {
            return Err("月历查询范围无效或超过 400 天".into());
        }
        let connection = self.lock()?;
        let mut entries = load_actual_calendar_entries(&connection, range_start, range_end)?;
        let occupied_series: HashSet<(String, i64)> = entries
            .iter()
            .filter_map(|entry| Some((entry.series_id.clone()?, entry.original_start_at?)))
            .collect();
        let exceptions = load_series_exceptions(&connection, range_start, range_end)?;
        for series in load_active_series(&connection)? {
            for projection in schedule_series::project_range(&series, range_start, range_end, 500)?
            {
                let key = (projection.series_id.clone(), projection.original_start_at);
                if !occupied_series.contains(&key) && !exceptions.contains(&key) {
                    entries.push(calendar_entry_from_projection(projection));
                }
            }
        }
        entries.extend(project_routines(&connection, range_start, range_end)?);
        entries.sort_by_key(|entry| (entry.start_at, entry.id.clone()));
        Ok(entries)
    }

    /// 调度器即时物化到期系列；恢复运行时跳过宽限期之外的旧 occurrence。
    pub fn materialize_due_schedule_series(&self, now: i64) -> AppResult<usize> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(message)?;
        let series_list = load_due_series(&transaction, now + 60_000)?;
        let mut created = 0usize;
        for mut series in series_list {
            let mut cursor = series.next_start_at;
            while let Some(due_at) = cursor {
                if due_at > now + 60_000 {
                    break;
                }
                if due_at >= now - 5 * 60_000
                    && !has_series_exception(&transaction, &series.id, due_at)?
                {
                    created += materialize_projection(&transaction, &series, due_at, now)?;
                }
                cursor = schedule_series::next_occurrence(&series, due_at)?
                    .map(|projection| projection.start_at);
            }
            series.next_start_at = cursor;
            transaction
                .execute(
                    "UPDATE schedule_series SET next_start_at=?1 WHERE id=?2",
                    params![series.next_start_at, series.id],
                )
                .map_err(message)?;
        }
        transaction.commit().map_err(message)?;
        Ok(created)
    }

    /// 返回调度器下一次需要为重复日程唤醒的时间。
    pub fn next_schedule_series_due(&self) -> AppResult<Option<i64>> {
        self.lock()?
            .query_row(
                "SELECT MIN(next_start_at) FROM schedule_series
                 WHERE enabled=1 AND archived_at IS NULL AND next_start_at IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .map_err(message)
    }
}

/// 校验 occurrence 编辑数据及作用范围。
fn validate_occurrence_input(input: &SaveScheduleOccurrenceInput) -> AppResult<()> {
    if input.series_id.trim().is_empty() || input.title.trim().is_empty() {
        return Err("重复日程系列与标题不能为空".into());
    }
    schedule_series::duration_minutes(input.start_at, input.end_at)?;
    if !input.color.starts_with('#') || input.color.len() != 7 {
        return Err("颜色格式应为 #RRGGBB".into());
    }
    if !matches!(
        input.scope.as_str(),
        "onlyThis" | "thisAndFuture" | "entireSeries"
    ) {
        return Err("无效的重复日程修改范围".into());
    }
    Ok(())
}

/// 仅覆盖一次 occurrence，同时保留稳定的系列原始时间用于去重。
fn save_only_this_occurrence(
    transaction: &Transaction<'_>,
    input: &SaveScheduleOccurrenceInput,
    now: i64,
) -> AppResult<ScheduleMutationResult> {
    let existing_id = transaction
        .query_row(
            "SELECT id FROM scheduled_items
             WHERE series_id=?1 AND original_start_at=?2",
            params![input.series_id, input.original_start_at],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(message)?;
    let id = input
        .item_id
        .clone()
        .or(existing_id)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    transaction
        .execute(
            "INSERT INTO scheduled_items(
                id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,
                series_id,original_start_at,created_at,updated_at
             ) VALUES(?1,?2,?3,?4,?5,?6,'scheduled','schedule_series',NULL,NULL,?7,?8,?9,?9)
             ON CONFLICT(id) DO UPDATE SET
                title=excluded.title,start_at=excluded.start_at,end_at=excluded.end_at,
                notes=excluded.notes,color=excluded.color,updated_at=excluded.updated_at",
            params![
                id,
                input.title.trim(),
                input.start_at,
                input.end_at,
                input.notes.trim(),
                input.color,
                input.series_id,
                input.original_start_at,
                now
            ],
        )
        .map_err(message)?;
    transaction
        .execute(
            "INSERT INTO schedule_series_exceptions(
                series_id,original_start_at,kind,replacement_item_id,created_at
             ) VALUES(?1,?2,'overridden',?3,?4)
             ON CONFLICT(series_id,original_start_at) DO UPDATE SET
                kind='overridden',replacement_item_id=excluded.replacement_item_id,
                created_at=excluded.created_at",
            params![input.series_id, input.original_start_at, id, now],
        )
        .map_err(message)?;
    let item =
        get_item_by_id(transaction, &id)?.ok_or_else(|| "保存单次日程覆盖失败".to_string())?;
    rebuild_reminders(transaction, &item, item.start_at > now)?;
    Ok(ScheduleMutationResult {
        item: Some(item),
        series: None,
        affected_item_ids: vec![id],
    })
}

/// 从指定 occurrence 前一天截断旧系列。
fn truncate_series_before(
    transaction: &Transaction<'_>,
    series: &ScheduleSeries,
    original_start_at: i64,
    now: i64,
) -> AppResult<()> {
    let local = Local
        .timestamp_millis_opt(original_start_at)
        .single()
        .ok_or_else(|| "无法解释系列 occurrence 的本地时间".to_string())?;
    let previous = local.date_naive() - Duration::days(1);
    transaction
        .execute(
            "UPDATE schedule_series
             SET end_date=?1,next_start_at=NULL,updated_at=?2
             WHERE id=?3",
            params![previous.format("%Y-%m-%d").to_string(), now, series.id],
        )
        .map_err(message)?;
    Ok(())
}

/// 将“本次及以后”的编辑保存为新系列，避免改写过去的系列事实。
fn insert_split_series(
    transaction: &Transaction<'_>,
    original: &ScheduleSeries,
    input: &SaveScheduleOccurrenceInput,
    now: i64,
) -> AppResult<ScheduleSeries> {
    let duration = schedule_series::duration_minutes(input.start_at, input.end_at)?;
    let mut series = ScheduleSeries {
        id: Uuid::new_v4().to_string(),
        title: input.title.trim().to_string(),
        notes: input.notes.trim().to_string(),
        color: input.color.clone(),
        enabled: true,
        first_start_at: input.start_at,
        duration_minutes: duration,
        repeat: input
            .repeat
            .clone()
            .unwrap_or_else(|| original.repeat.clone()),
        end_date: input.end_date.clone().or_else(|| original.end_date.clone()),
        next_start_at: None,
        created_at: now,
        updated_at: now,
        archived_at: None,
    };
    schedule_series::validate_series(&series)?;
    series.next_start_at = schedule_series::next_occurrence(&series, now.saturating_sub(1))?
        .map(|projection| projection.start_at);
    insert_series_row(transaction, &series)?;
    Ok(series)
}

/// 更新整个系列的未来规则，既有历史实例不被改写。
fn update_entire_series(
    transaction: &Transaction<'_>,
    original: &ScheduleSeries,
    input: &SaveScheduleOccurrenceInput,
    now: i64,
) -> AppResult<ScheduleSeries> {
    let mut series = original.clone();
    series.title = input.title.trim().to_string();
    series.notes = input.notes.trim().to_string();
    series.color = input.color.clone();
    series.first_start_at = input.start_at;
    series.duration_minutes = schedule_series::duration_minutes(input.start_at, input.end_at)?;
    if let Some(repeat) = input.repeat.clone() {
        series.repeat = repeat;
    }
    series.end_date = input.end_date.clone();
    series.updated_at = now;
    series.next_start_at = schedule_series::next_occurrence(&series, now.saturating_sub(1))?
        .map(|projection| projection.start_at);
    insert_series_row(transaction, &series)?;
    Ok(series)
}

/// 以 UPSERT 写入完整系列行。
fn insert_series_row(transaction: &Transaction<'_>, series: &ScheduleSeries) -> AppResult<()> {
    let repeat_json = serde_json::to_string(&series.repeat).map_err(message)?;
    transaction
        .execute(
            "INSERT INTO schedule_series(
                id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,
                enabled,next_start_at,created_at,updated_at,archived_at
             ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
             ON CONFLICT(id) DO UPDATE SET
                title=excluded.title,notes=excluded.notes,color=excluded.color,
                first_start_at=excluded.first_start_at,duration_ms=excluded.duration_ms,
                repeat_json=excluded.repeat_json,end_date=excluded.end_date,
                enabled=excluded.enabled,next_start_at=excluded.next_start_at,
                updated_at=excluded.updated_at,archived_at=excluded.archived_at",
            params![
                series.id,
                series.title,
                series.notes,
                series.color,
                series.first_start_at,
                series.duration_minutes * 60_000,
                repeat_json,
                series.end_date,
                series.enabled,
                series.next_start_at,
                series.created_at,
                series.updated_at,
                series.archived_at
            ],
        )
        .map_err(message)?;
    Ok(())
}

/// 删除指定时间起尚未完成的系列实例并返回受影响 ID。
fn delete_future_series_items(
    transaction: &Transaction<'_>,
    series_id: &str,
    from_original_start_at: i64,
) -> AppResult<Vec<String>> {
    let mut statement = transaction
        .prepare(
            "SELECT id FROM scheduled_items
             WHERE series_id=?1 AND original_start_at>=?2
               AND status NOT IN ('completed','overdue','skipped')",
        )
        .map_err(message)?;
    let ids = statement
        .query_map(params![series_id, from_original_start_at], |row| row.get(0))
        .map_err(message)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(message)?;
    drop(statement);
    transaction
        .execute(
            "DELETE FROM scheduled_items
             WHERE series_id=?1 AND original_start_at>=?2
               AND status NOT IN ('completed','overdue','skipped')",
            params![series_id, from_original_start_at],
        )
        .map_err(message)?;
    Ok(ids)
}

/// 查询一个精确系列时间点对应的真实实例 ID。
fn item_ids_for_series_range(
    transaction: &Transaction<'_>,
    series_id: &str,
    start: i64,
    end: i64,
) -> AppResult<Vec<String>> {
    let mut statement = transaction
        .prepare(
            "SELECT id FROM scheduled_items
             WHERE series_id=?1 AND original_start_at>=?2 AND original_start_at<=?3",
        )
        .map_err(message)?;
    let ids = statement
        .query_map(params![series_id, start, end], |row| row.get(0))
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    Ok(ids)
}

/// 读取真实日程并转换为统一月历条目。
fn load_actual_calendar_entries(
    connection: &rusqlite::Connection,
    range_start: i64,
    range_end: i64,
) -> AppResult<Vec<CalendarEntry>> {
    let sql = format!(
        "SELECT {ITEM_COLUMNS} FROM scheduled_items
         WHERE end_at>?1 AND start_at<?2 ORDER BY start_at"
    );
    let mut statement = connection.prepare(&sql).map_err(message)?;
    let entries = statement
        .query_map(params![range_start, range_end], |row| {
            let item = row_to_item(row)?;
            Ok(CalendarEntry {
                id: item.id.clone(),
                title: item.title,
                start_at: item.start_at,
                end_at: item.end_at,
                notes: item.notes,
                color: item.color,
                status: item.status,
                source: item.source,
                is_preview: false,
                preview_kind: None,
                item_id: Some(item.id),
                series_id: item.series_id,
                original_start_at: item.original_start_at,
                template_id: None,
                service_date: None,
                routine_occurrence_key: None,
            })
        })
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    Ok(entries)
}

/// 读取范围内已经排除或覆盖的 occurrence 键。
fn load_series_exceptions(
    connection: &rusqlite::Connection,
    range_start: i64,
    range_end: i64,
) -> AppResult<HashSet<(String, i64)>> {
    let mut statement = connection
        .prepare(
            "SELECT series_id,original_start_at FROM schedule_series_exceptions
             WHERE original_start_at>=?1 AND original_start_at<?2",
        )
        .map_err(message)?;
    let exceptions = statement
        .query_map(params![range_start, range_end], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .map_err(message)?
        .collect::<Result<HashSet<_>, _>>()
        .map_err(message)?;
    Ok(exceptions)
}

/// 读取所有当前启用的重复日程系列。
fn load_active_series(connection: &rusqlite::Connection) -> AppResult<Vec<ScheduleSeries>> {
    let mut statement = connection
        .prepare(
            "SELECT id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,enabled,
                    next_start_at,created_at,updated_at,archived_at
             FROM schedule_series WHERE enabled=1 AND archived_at IS NULL",
        )
        .map_err(message)?;
    let series = statement
        .query_map([], row_to_series)
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    Ok(series)
}

/// 将重复日程投影转换为月历条目。
fn calendar_entry_from_projection(projection: ScheduleProjection) -> CalendarEntry {
    CalendarEntry {
        id: projection.id,
        title: projection.title,
        start_at: projection.start_at,
        end_at: projection.end_at,
        notes: projection.notes,
        color: projection.color,
        status: "scheduled".into(),
        source: "schedule_series".into(),
        is_preview: true,
        preview_kind: Some("scheduleSeries".into()),
        item_id: None,
        series_id: Some(projection.series_id),
        original_start_at: Some(projection.original_start_at),
        template_id: None,
        service_date: None,
        routine_occurrence_key: None,
    }
}

/// 投影日常计划：固定计划展示具体事项时间，灵活计划只展示“待当天安排”。
fn project_routines(
    connection: &rusqlite::Connection,
    range_start: i64,
    range_end: i64,
) -> AppResult<Vec<CalendarEntry>> {
    let first_date = local_date(range_start)?;
    let last_date = local_date(range_end.saturating_sub(1))?;
    let mut template_statement = connection
        .prepare(
            "SELECT id,name,weekdays,anchor_mode,fixed_start,end_date
             FROM routine_templates WHERE enabled=1 ORDER BY created_at",
        )
        .map_err(message)?;
    let templates = template_statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
            ))
        })
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    drop(template_statement);
    let mut result = Vec::new();
    for (template_id, name, weekdays_json, anchor_mode, fixed_start, end_date) in templates {
        let weekdays: Vec<u32> = serde_json::from_str(&weekdays_json).map_err(message)?;
        let template_end = end_date
            .map(|value| NaiveDate::parse_from_str(&value, "%Y-%m-%d").map_err(message))
            .transpose()?;
        let blocks = load_routine_blocks(connection, &template_id)?;
        let mut date = first_date;
        while date <= last_date {
            if template_end.is_some_and(|end| date > end) {
                break;
            }
            let service_date = date.format("%Y-%m-%d").to_string();
            let weekday = date.weekday().num_days_from_sunday();
            if weekdays.contains(&weekday)
                && !routine_cycle_exists(connection, &template_id, &service_date)?
            {
                if anchor_mode == "fixed" {
                    if let Some(time) = fixed_start
                        .as_deref()
                        .and_then(|value| NaiveTime::parse_from_str(value, "%H:%M").ok())
                    {
                        if let Some(mut cursor) = local_timestamp(date, time) {
                            for (block_id, title, duration, color, notes) in &blocks {
                                let end_at = cursor + duration * 60_000;
                                let status = routine_occurrence_status(
                                    connection,
                                    &template_id,
                                    &service_date,
                                    block_id,
                                )?
                                .unwrap_or_else(|| "scheduled".into());
                                result.push(CalendarEntry {
                                    id: format!("routine:{template_id}:{service_date}:{block_id}"),
                                    title: title.clone(),
                                    start_at: cursor,
                                    end_at,
                                    notes: notes.clone(),
                                    color: color.clone(),
                                    status,
                                    source: "routine".into(),
                                    is_preview: true,
                                    preview_kind: Some("routineFixed".into()),
                                    item_id: None,
                                    series_id: None,
                                    original_start_at: None,
                                    template_id: Some(template_id.clone()),
                                    service_date: Some(service_date.clone()),
                                    routine_occurrence_key: Some(block_id.clone()),
                                });
                                cursor = end_at;
                            }
                        }
                    }
                } else if let Some(start_at) = local_timestamp(date, NaiveTime::MIN) {
                    let occurrence_key = "__template__";
                    let status = routine_occurrence_status(
                        connection,
                        &template_id,
                        &service_date,
                        occurrence_key,
                    )?
                    .unwrap_or_else(|| "scheduled".into());
                    result.push(CalendarEntry {
                        id: format!("routine:{template_id}:{service_date}"),
                        title: name.clone(),
                        start_at,
                        end_at: start_at + 60_000,
                        notes: format!("{} 项 · 待当天安排", blocks.len()),
                        color: blocks
                            .first()
                            .map(|block| block.3.clone())
                            .unwrap_or_else(|| "#208BEE".into()),
                        status,
                        source: "routine".into(),
                        is_preview: true,
                        preview_kind: Some("routineFloating".into()),
                        item_id: None,
                        series_id: None,
                        original_start_at: None,
                        template_id: Some(template_id.clone()),
                        service_date: Some(service_date.clone()),
                        routine_occurrence_key: Some(occurrence_key.into()),
                    });
                }
            }
            date = date
                .succ_opt()
                .ok_or_else(|| "无法继续计算日常计划预览日期".to_string())?;
        }
    }
    Ok(result)
}

fn routine_occurrence_status(
    connection: &rusqlite::Connection,
    template_id: &str,
    service_date: &str,
    occurrence_key: &str,
) -> AppResult<Option<String>> {
    connection
        .query_row(
            "SELECT status FROM routine_occurrence_states
             WHERE template_id=?1 AND service_date=?2 AND occurrence_key=?3",
            params![template_id, service_date, occurrence_key],
            |row| row.get(0),
        )
        .optional()
        .map_err(message)
}

type RoutineBlockRow = (String, String, i64, String, String);

/// 读取一个日常计划模板的有序事项。
fn load_routine_blocks(
    connection: &rusqlite::Connection,
    template_id: &str,
) -> AppResult<Vec<RoutineBlockRow>> {
    let mut statement = connection
        .prepare(
            "SELECT id,title,duration_minutes,color,notes
             FROM routine_blocks WHERE template_id=?1 ORDER BY position",
        )
        .map_err(message)?;
    let blocks = statement
        .query_map([template_id], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    Ok(blocks)
}

/// 判断某模板某天是否已有实际周期，避免预览和真实日程重复。
fn routine_cycle_exists(
    connection: &rusqlite::Connection,
    template_id: &str,
    service_date: &str,
) -> AppResult<bool> {
    connection
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM routine_cycles WHERE template_id=?1 AND service_date=?2
             )",
            params![template_id, service_date],
            |row| row.get(0),
        )
        .map_err(message)
}

/// 查询已经到达预物化窗口的系列。
fn load_due_series(
    transaction: &Transaction<'_>,
    due_before: i64,
) -> AppResult<Vec<ScheduleSeries>> {
    let mut statement = transaction
        .prepare(
            "SELECT id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,enabled,
                    next_start_at,created_at,updated_at,archived_at
             FROM schedule_series
             WHERE enabled=1 AND archived_at IS NULL
               AND next_start_at IS NOT NULL AND next_start_at<=?1",
        )
        .map_err(message)?;
    let series = statement
        .query_map([due_before], row_to_series)
        .map_err(message)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(message)?;
    Ok(series)
}

/// 检查某系列 occurrence 是否被排除或覆盖。
fn has_series_exception(
    transaction: &Transaction<'_>,
    series_id: &str,
    original_start_at: i64,
) -> AppResult<bool> {
    transaction
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM schedule_series_exceptions
                WHERE series_id=?1 AND original_start_at=?2
             )",
            params![series_id, original_start_at],
            |row| row.get(0),
        )
        .map_err(message)
}

/// 将一条规则投影物化为真实日程并建立原有两阶段提醒。
fn materialize_projection(
    transaction: &Transaction<'_>,
    series: &ScheduleSeries,
    original_start_at: i64,
    now: i64,
) -> AppResult<usize> {
    let projection = schedule_series::project_range(
        series,
        original_start_at,
        original_start_at.saturating_add(1),
        1,
    )?
    .into_iter()
    .next()
    .ok_or_else(|| "无法生成重复日程 occurrence".to_string())?;
    let id = Uuid::new_v4().to_string();
    let inserted = transaction
        .execute(
            "INSERT OR IGNORE INTO scheduled_items(
                id,title,start_at,end_at,notes,color,status,source,cycle_id,block_id,
                series_id,original_start_at,created_at,updated_at
             ) VALUES(?1,?2,?3,?4,?5,?6,'scheduled','schedule_series',NULL,NULL,?7,?8,?9,?9)",
            params![
                id,
                projection.title,
                projection.start_at,
                projection.end_at,
                projection.notes,
                projection.color,
                series.id,
                original_start_at,
                now
            ],
        )
        .map_err(message)?;
    if inserted > 0 {
        let item = get_item_by_id(transaction, &id)?
            .ok_or_else(|| "读取刚物化的重复日程失败".to_string())?;
        rebuild_reminders(transaction, &item, true)?;
    }
    Ok(inserted)
}

/// 按 ID 读取一个真实日程。
fn get_item_by_id(transaction: &Transaction<'_>, id: &str) -> AppResult<Option<ScheduledItem>> {
    let sql = format!("SELECT {ITEM_COLUMNS} FROM scheduled_items WHERE id=?1");
    transaction
        .query_row(&sql, [id], row_to_item)
        .optional()
        .map_err(message)
}

/// 读取一个系列。
fn get_series(transaction: &Transaction<'_>, id: &str) -> AppResult<Option<ScheduleSeries>> {
    transaction
        .query_row(
            "SELECT id,title,notes,color,first_start_at,duration_ms,repeat_json,end_date,enabled,
                    next_start_at,created_at,updated_at,archived_at
             FROM schedule_series WHERE id=?1",
            [id],
            row_to_series,
        )
        .optional()
        .map_err(message)
}

/// 将数据库行解码为系列，duration 在数据库中以毫秒保存。
fn row_to_series(row: &Row<'_>) -> rusqlite::Result<ScheduleSeries> {
    let repeat_json: String = row.get(6)?;
    let repeat = serde_json::from_str(&repeat_json).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(6, rusqlite::types::Type::Text, Box::new(error))
    })?;
    let duration_ms: i64 = row.get(5)?;
    Ok(ScheduleSeries {
        id: row.get(0)?,
        title: row.get(1)?,
        notes: row.get(2)?,
        color: row.get(3)?,
        first_start_at: row.get(4)?,
        duration_minutes: duration_ms / 60_000,
        repeat,
        end_date: row.get(7)?,
        enabled: row.get(8)?,
        next_start_at: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        archived_at: row.get(12)?,
    })
}

/// 将数据库行解码为真实日程。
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

/// 把 Unix 毫秒时间转换为本地日期。
fn local_date(timestamp: i64) -> AppResult<NaiveDate> {
    Local
        .timestamp_millis_opt(timestamp)
        .single()
        .map(|value| value.date_naive())
        .ok_or_else(|| "无法解释月历查询的本地时间".into())
}

/// 将本地日期与时刻转换为 Unix 毫秒；DST 缺口会跳过，重叠时取较早值。
fn local_timestamp(date: NaiveDate, time: NaiveTime) -> Option<i64> {
    let naive = date.and_time(time);
    Local
        .from_local_datetime(&naive)
        .earliest()
        .map(|value| value.timestamp_millis())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir_in;

    fn database() -> Database {
        let directory = tempdir_in("target").expect("temp directory");
        Database::open(&directory.keep().join("series-v5.db")).expect("database")
    }

    fn daily_input(start_at: i64) -> SaveScheduleSeriesInput {
        SaveScheduleSeriesInput {
            id: None,
            source_item_id: None,
            title: "喝水".into(),
            start_at,
            end_at: start_at + 30 * 60_000,
            notes: String::new(),
            color: "#208BEE".into(),
            repeat: ScheduleRepeatRule::Daily,
            end_date: None,
            enabled: true,
        }
    }

    #[test]
    fn migration_is_v5_and_preserves_activity_isolation() {
        let db = database();
        let version: i64 = db
            .lock()
            .expect("lock")
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("version");
        assert_eq!(version, 5);
        assert_eq!(db.clear_activity_records().expect("clear"), 0);
    }

    #[test]
    fn existing_v3_items_upgrade_without_data_loss() {
        let directory = tempdir_in("target").expect("temp directory");
        let path = directory.keep().join("existing-v3.db");
        {
            let connection = rusqlite::Connection::open(&path).expect("open v3");
            connection
                .execute_batch(
                    "CREATE TABLE scheduled_items (
                        id TEXT PRIMARY KEY,title TEXT NOT NULL,start_at INTEGER NOT NULL,
                        end_at INTEGER NOT NULL,notes TEXT NOT NULL DEFAULT '',color TEXT NOT NULL,
                        status TEXT NOT NULL,source TEXT NOT NULL,cycle_id TEXT,block_id TEXT,
                        created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
                     );
                     INSERT INTO scheduled_items VALUES(
                        'legacy-item','旧日程',1000,2000,'保留','#208BEE','scheduled',
                        'one_off',NULL,NULL,500,500
                     );
                     PRAGMA user_version=3;",
                )
                .expect("seed v3");
        }
        let db = Database::open(&path).expect("upgrade v3");
        let items = db.list_items(0, 3000).expect("list migrated items");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "旧日程");
        assert_eq!(items[0].series_id, None);
        assert_eq!(items[0].original_start_at, None);
        let version: i64 = db
            .lock()
            .expect("lock")
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("version");
        assert_eq!(version, 5);
    }

    #[test]
    fn series_projection_deduplicates_materialized_item() {
        let db = database();
        let now = Local::now()
            .date_naive()
            .and_hms_opt(9, 0, 0)
            .and_then(|value| Local.from_local_datetime(&value).earliest())
            .expect("local time")
            .timestamp_millis();
        let series = db
            .save_schedule_series(daily_input(now), now - 1)
            .expect("save series");
        assert_eq!(
            db.materialize_due_schedule_series(now)
                .expect("materialize"),
            1
        );
        let entries = db
            .list_calendar_entries(now, now + 2 * 24 * 60 * 60_000)
            .expect("entries");
        let first_count = entries
            .iter()
            .filter(|entry| {
                entry.series_id.as_deref() == Some(series.id.as_str())
                    && entry.original_start_at == Some(now)
            })
            .count();
        assert_eq!(first_count, 1);
        assert!(entries.iter().any(|entry| entry.is_preview));
    }

    #[test]
    fn only_this_exclusion_keeps_following_day() {
        let db = database();
        let start = Local::now()
            .date_naive()
            .and_hms_opt(9, 0, 0)
            .and_then(|value| Local.from_local_datetime(&value).earliest())
            .expect("local time")
            .timestamp_millis();
        let series = db
            .save_schedule_series(daily_input(start), start - 1)
            .expect("save series");
        db.delete_schedule_item(None, Some(&series.id), Some(start), "onlyThis", start)
            .expect("exclude");
        let entries = db
            .list_calendar_entries(start, start + 3 * 24 * 60 * 60_000)
            .expect("entries");
        assert!(!entries
            .iter()
            .any(|entry| entry.original_start_at == Some(start)));
        assert!(entries.iter().any(|entry| {
            entry.series_id.as_deref() == Some(series.id.as_str())
                && entry.original_start_at.is_some_and(|value| value > start)
        }));
    }

    #[test]
    fn skipped_series_occurrence_is_retained_without_affecting_next_day() {
        let db = database();
        let start = Local::now()
            .date_naive()
            .and_hms_opt(9, 0, 0)
            .and_then(|value| Local.from_local_datetime(&value).earliest())
            .expect("local time")
            .timestamp_millis();
        let series = db
            .save_schedule_series(daily_input(start), start - 1)
            .expect("save series");

        db.skip_calendar_entry(
            SkipCalendarEntryInput {
                item_id: None,
                series_id: Some(series.id.clone()),
                original_start_at: Some(start),
                template_id: None,
                service_date: None,
                routine_occurrence_key: None,
                title: series.title.clone(),
                start_at: start,
                end_at: start + 30 * 60_000,
                notes: String::new(),
                color: "#208BEE".into(),
            },
            start - 1,
        )
        .expect("skip occurrence");

        let entries = db
            .list_calendar_entries(start, start + 3 * 24 * 60 * 60_000)
            .expect("list entries");
        assert!(entries
            .iter()
            .any(|entry| { entry.original_start_at == Some(start) && entry.status == "skipped" }));
        assert!(entries.iter().any(|entry| {
            entry.series_id.as_deref() == Some(series.id.as_str())
                && entry.original_start_at.is_some_and(|value| value > start)
                && entry.status == "scheduled"
        }));
    }

    #[test]
    fn activity_batch_delete_does_not_touch_point_history() {
        let db = database();
        {
            let connection = db.lock().expect("lock");
            connection
                .execute(
                    "INSERT INTO activity_records(id,item_id,kind,title,detail,occurred_at)
                     VALUES('activity-1',NULL,'system','test','test',1)",
                    [],
                )
                .expect("insert activity");
        }
        assert_eq!(
            db.delete_activity_records(&["activity-1".into()])
                .expect("delete"),
            1
        );
        assert!(db.list_activities(10).expect("activities").is_empty());
    }

    #[test]
    fn this_and_future_splits_series_without_rewriting_the_past() {
        let db = database();
        let start = Local::now()
            .date_naive()
            .and_hms_opt(9, 0, 0)
            .and_then(|value| Local.from_local_datetime(&value).earliest())
            .expect("local time")
            .timestamp_millis();
        let original = db
            .save_schedule_series(daily_input(start), start - 1)
            .expect("save series");
        let second = start + 24 * 60 * 60_000;
        let result = db
            .save_schedule_occurrence(
                SaveScheduleOccurrenceInput {
                    item_id: None,
                    series_id: original.id.clone(),
                    original_start_at: second,
                    title: "下午喝水".into(),
                    start_at: second + 6 * 60 * 60_000,
                    end_at: second + 6 * 60 * 60_000 + 30 * 60_000,
                    notes: String::new(),
                    color: "#20AA88".into(),
                    scope: "thisAndFuture".into(),
                    repeat: Some(ScheduleRepeatRule::Daily),
                    end_date: None,
                },
                start,
            )
            .expect("split series");
        let split = result.series.expect("new series");
        assert_ne!(split.id, original.id);
        assert_eq!(split.title, "下午喝水");
        let all = db.list_schedule_series(true).expect("series");
        let old = all
            .iter()
            .find(|series| series.id == original.id)
            .expect("old series");
        assert!(old.end_date.is_some());
        assert_eq!(split.first_start_at, second + 6 * 60 * 60_000);
    }

    #[test]
    fn entire_series_delete_preserves_completed_occurrence() {
        let db = database();
        let start = Local::now()
            .date_naive()
            .and_hms_opt(9, 0, 0)
            .and_then(|value| Local.from_local_datetime(&value).earliest())
            .expect("local time")
            .timestamp_millis();
        let series = db
            .save_schedule_series(daily_input(start), start - 1)
            .expect("save series");
        db.materialize_due_schedule_series(start)
            .expect("materialize");
        let item = db
            .list_items(start, start + 60 * 60_000)
            .expect("items")
            .into_iter()
            .next()
            .expect("item");
        db.set_item_status(&item.id, "completed")
            .expect("complete occurrence");
        db.delete_schedule_item(
            Some(&item.id),
            Some(&series.id),
            Some(start),
            "entireSeries",
            start,
        )
        .expect("archive series");
        assert!(db
            .list_items(start, start + 60 * 60_000)
            .expect("history")
            .iter()
            .any(|candidate| candidate.id == item.id && candidate.status == "completed"));
        assert!(db
            .list_schedule_series(true)
            .expect("series")
            .iter()
            .find(|candidate| candidate.id == series.id)
            .is_some_and(|candidate| candidate.archived_at.is_some()));
    }
}
