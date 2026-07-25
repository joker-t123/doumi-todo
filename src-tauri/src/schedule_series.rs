//! 重复日程系列的纯数据模型与本地日历投影。
//!
//! 该模块不访问数据库、窗口或调度器。重复规则始终按运行电脑当前的
//! 本地墙上时间解释，不保存固定 UTC 偏移，因而系统时区变化后仍会在
//! 相同的本地日期与时刻发生。

use chrono::{Datelike, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Weekday};
use serde::{Deserialize, Serialize};

const MILLIS_PER_MINUTE: i64 = 60_000;
const MAX_DURATION_MINUTES: i64 = 24 * 60;

/// 重复日程支持的星期规则，星期编号采用 0=周日、6=周六。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ScheduleRepeatRule {
    /// 每个本地自然日发生一次。
    Daily,
    /// 在用户定义的工作日发生；旧数据缺省时按周一至周五处理。
    Weekdays {
        #[serde(default = "default_work_weekdays")]
        weekdays: Vec<u32>,
    },
    /// 每周六和周日发生。
    Weekends,
    /// 只在用户选择的星期发生。
    Custom { weekdays: Vec<u32> },
}

fn default_work_weekdays() -> Vec<u32> {
    vec![1, 2, 3, 4, 5]
}

/// 新建或更新一个重复日程系列时接收的 JSON 数据。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveScheduleSeriesInput {
    pub id: Option<String>,
    /// 把现有单次日程原子转换为系列时携带的来源日程 ID。
    #[serde(default)]
    pub source_item_id: Option<String>,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub notes: String,
    pub color: String,
    pub repeat: ScheduleRepeatRule,
    pub end_date: Option<String>,
    pub enabled: bool,
}

/// 数据库中保存的重复日程系列。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleSeries {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub color: String,
    pub enabled: bool,
    /// 首次发生的 Unix 毫秒时间戳；其本地日期和时刻是后续投影的锚点。
    pub first_start_at: i64,
    /// 单次日程的实际持续分钟数，范围为 1 到 1440。
    pub duration_minutes: i64,
    pub repeat: ScheduleRepeatRule,
    /// 最后一个允许发生的本地日期（含当天），为空表示永不结束。
    pub end_date: Option<String>,
    pub next_start_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub archived_at: Option<i64>,
}

/// 月历、今日总览和调度器共用的一次只读系列投影。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleProjection {
    /// 稳定标识，格式固定为 `seriesId:originalStartAt`。
    pub id: String,
    pub series_id: String,
    /// 规则原本计算出的开始时间，用于去重和单次覆盖。
    pub original_start_at: i64,
    pub start_at: i64,
    pub end_at: i64,
    pub title: String,
    pub notes: String,
    pub color: String,
}

/// 校验新建或更新输入，并确保单次日程持续时间不超过 24 小时。
pub fn validate_input(input: &SaveScheduleSeriesInput) -> Result<(), String> {
    validate_common(
        &input.title,
        &input.notes,
        &input.color,
        input.start_at,
        duration_minutes(input.start_at, input.end_at)?,
        &input.repeat,
        input.end_date.as_deref(),
    )
}

/// 校验从数据库读取的系列，避免损坏数据进入投影和调度流程。
pub fn validate_series(series: &ScheduleSeries) -> Result<(), String> {
    if series.id.trim().is_empty() {
        return Err("重复日程系列 ID 不能为空".into());
    }
    validate_common(
        &series.title,
        &series.notes,
        &series.color,
        series.first_start_at,
        series.duration_minutes,
        &series.repeat,
        series.end_date.as_deref(),
    )
}

/// 根据首次开始和结束时间计算整分钟持续时长。
pub fn duration_minutes(start_at: i64, end_at: i64) -> Result<i64, String> {
    let duration_millis = end_at
        .checked_sub(start_at)
        .ok_or_else(|| "日程时间范围超出支持范围".to_string())?;
    if duration_millis <= 0 {
        return Err("日程结束时间需要晚于开始时间".into());
    }
    if duration_millis > MAX_DURATION_MINUTES * MILLIS_PER_MINUTE {
        return Err("重复日程最长不能超过 24 小时".into());
    }
    if duration_millis % MILLIS_PER_MINUTE != 0 {
        return Err("重复日程的开始和结束时间需要精确到分钟".into());
    }
    Ok(duration_millis / MILLIS_PER_MINUTE)
}

/// 计算指定时间之后的下一次系列投影，`after_exclusive` 不包含自身。
pub fn next_occurrence(
    series: &ScheduleSeries,
    after_exclusive: i64,
) -> Result<Option<ScheduleProjection>, String> {
    validate_series(series)?;
    if !series.enabled || series.archived_at.is_some() {
        return Ok(None);
    }

    let anchor = local_datetime(series.first_start_at)?;
    let after_date = local_datetime(after_exclusive)?.date_naive();
    let mut date = anchor.date_naive().max(after_date);
    let last_date = parse_optional_end_date(series.end_date.as_deref())?;

    // 任意有效星期集合最多在七天内命中；多迭代一天用于处理恰好等于 after 的情况。
    for _ in 0..=8 {
        if last_date.is_some_and(|last| date > last) {
            return Ok(None);
        }
        if matches_date(&series.repeat, date) {
            if let Some(start_at) = local_timestamp(date, anchor.time()) {
                if start_at >= series.first_start_at && start_at > after_exclusive {
                    return projection(series, start_at).map(Some);
                }
            }
        }
        date = date
            .succ_opt()
            .ok_or_else(|| "无法继续计算重复日程日期".to_string())?;
    }
    Ok(None)
}

/// 投影 Unix 时间范围内开始的系列 occurrence，范围为左闭右开。
pub fn project_range(
    series: &ScheduleSeries,
    range_start_inclusive: i64,
    range_end_exclusive: i64,
    limit: usize,
) -> Result<Vec<ScheduleProjection>, String> {
    validate_series(series)?;
    if !series.enabled
        || series.archived_at.is_some()
        || limit == 0
        || range_end_exclusive <= range_start_inclusive
    {
        return Ok(Vec::new());
    }

    let anchor = local_datetime(series.first_start_at)?;
    let range_start_date = local_datetime(range_start_inclusive)?.date_naive();
    // 结束值不包含自身，减一毫秒后得到最后需要检查的本地日期。
    let range_last_millis = range_end_exclusive
        .checked_sub(1)
        .ok_or_else(|| "投影范围超出支持范围".to_string())?;
    let range_last_date = local_datetime(range_last_millis)?.date_naive();
    let configured_last_date = parse_optional_end_date(series.end_date.as_deref())?;
    let last_date = configured_last_date
        .map(|date| date.min(range_last_date))
        .unwrap_or(range_last_date);
    let mut date = anchor.date_naive().max(range_start_date);
    let mut result = Vec::new();

    while date <= last_date && result.len() < limit {
        if matches_date(&series.repeat, date) {
            if let Some(start_at) = local_timestamp(date, anchor.time()) {
                if start_at >= series.first_start_at
                    && start_at >= range_start_inclusive
                    && start_at < range_end_exclusive
                {
                    result.push(projection(series, start_at)?);
                }
            }
        }
        date = date
            .succ_opt()
            .ok_or_else(|| "无法继续计算重复日程日期".to_string())?;
    }

    Ok(result)
}

/// 校验系列共用字段以及本地日期边界。
fn validate_common(
    title: &str,
    notes: &str,
    color: &str,
    first_start_at: i64,
    duration_minutes: i64,
    repeat: &ScheduleRepeatRule,
    end_date: Option<&str>,
) -> Result<(), String> {
    if title.trim().is_empty() {
        return Err("日程标题不能为空".into());
    }
    if title.chars().count() > 80 {
        return Err("日程标题不能超过 80 个字符".into());
    }
    if notes.chars().count() > 2_000 {
        return Err("日程备注不能超过 2000 个字符".into());
    }
    if !is_hex_color(color) {
        return Err("颜色格式应为 #RRGGBB".into());
    }
    if !(1..=MAX_DURATION_MINUTES).contains(&duration_minutes) {
        return Err("重复日程时长需要在 1 分钟到 24 小时之间".into());
    }
    validate_repeat(repeat)?;

    let first_date = local_datetime(first_start_at)?.date_naive();
    if let Some(end) = parse_optional_end_date(end_date)? {
        if end < first_date {
            return Err("重复结束日期不能早于首次发生日期".into());
        }
    }
    Ok(())
}

/// 校验自定义星期不为空、无重复且都位于 0 到 6。
fn validate_repeat(repeat: &ScheduleRepeatRule) -> Result<(), String> {
    let weekdays = match repeat {
        ScheduleRepeatRule::Weekdays { weekdays } | ScheduleRepeatRule::Custom { weekdays } => {
            weekdays
        }
        _ => return Ok(()),
    };
    if weekdays.is_empty() || weekdays.iter().any(|day| *day > 6) {
        return Err("自定义重复请至少选择一个有效星期".into());
    }
    let mut unique = weekdays.clone();
    unique.sort_unstable();
    unique.dedup();
    if unique.len() != weekdays.len() {
        return Err("自定义重复的星期不能重复".into());
    }
    Ok(())
}

/// 判断指定本地日期是否符合系列的星期规则。
fn matches_date(repeat: &ScheduleRepeatRule, date: NaiveDate) -> bool {
    let weekday = weekday_index(date);
    match repeat {
        ScheduleRepeatRule::Daily => true,
        ScheduleRepeatRule::Weekdays { weekdays } => weekdays.contains(&weekday),
        ScheduleRepeatRule::Weekends => weekday == 0 || weekday == 6,
        ScheduleRepeatRule::Custom { weekdays } => weekdays.contains(&weekday),
    }
}

/// 用系列元数据构造稳定的 occurrence 投影。
fn projection(series: &ScheduleSeries, start_at: i64) -> Result<ScheduleProjection, String> {
    let duration_millis = series
        .duration_minutes
        .checked_mul(MILLIS_PER_MINUTE)
        .ok_or_else(|| "重复日程时长超出支持范围".to_string())?;
    let end_at = start_at
        .checked_add(duration_millis)
        .ok_or_else(|| "重复日程结束时间超出支持范围".to_string())?;
    Ok(ScheduleProjection {
        id: format!("{}:{start_at}", series.id),
        series_id: series.id.clone(),
        original_start_at: start_at,
        start_at,
        end_at,
        title: series.title.clone(),
        notes: series.notes.clone(),
        color: series.color.clone(),
    })
}

/// 把 Unix 毫秒时间戳转换为当前系统时区的日期时间。
fn local_datetime(timestamp: i64) -> Result<chrono::DateTime<Local>, String> {
    Local
        .timestamp_millis_opt(timestamp)
        .single()
        .ok_or_else(|| "时间戳超出本地时区支持范围".into())
}

/// 将本地墙上时间转换为 Unix 毫秒；夏令时重复时刻采用较早实例。
fn local_timestamp(date: NaiveDate, time: NaiveTime) -> Option<i64> {
    let value = Local.from_local_datetime(&NaiveDateTime::new(date, time));
    value
        .single()
        .or_else(|| value.earliest())
        .or_else(|| value.latest())
        .map(|date_time| date_time.timestamp_millis())
}

/// 解析可选的 ISO 本地日期。
fn parse_optional_end_date(value: Option<&str>) -> Result<Option<NaiveDate>, String> {
    value
        .map(|date| {
            NaiveDate::parse_from_str(date, "%Y-%m-%d")
                .map_err(|_| "重复结束日期格式应为 YYYY-MM-DD".to_string())
        })
        .transpose()
}

/// 判断颜色是否为六位十六进制 RGB。
fn is_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..]
            .chars()
            .all(|character| character.is_ascii_hexdigit())
}

/// 将 chrono 星期转换为前端统一使用的编号。
fn weekday_index(date: NaiveDate) -> u32 {
    match date.weekday() {
        Weekday::Sun => 0,
        Weekday::Mon => 1,
        Weekday::Tue => 2,
        Weekday::Wed => 3,
        Weekday::Thu => 4,
        Weekday::Fri => 5,
        Weekday::Sat => 6,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        duration_minutes, next_occurrence, project_range, validate_input, SaveScheduleSeriesInput,
        ScheduleRepeatRule, ScheduleSeries,
    };
    use chrono::{Datelike, Local, TimeZone};

    /// 用本地墙上时间构造测试时间戳，使测试与生产时区语义一致。
    fn local_at(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> i64 {
        Local
            .with_ymd_and_hms(year, month, day, hour, minute, 0)
            .single()
            .unwrap()
            .timestamp_millis()
    }

    /// 构造一个可投影的测试系列。
    fn series(repeat: ScheduleRepeatRule) -> ScheduleSeries {
        ScheduleSeries {
            id: "series-water".into(),
            title: "喝水".into(),
            notes: "补充水分".into(),
            color: "#2299EE".into(),
            enabled: true,
            first_start_at: local_at(2026, 7, 23, 9, 0),
            duration_minutes: 30,
            repeat,
            end_date: None,
            next_start_at: None,
            created_at: 1,
            updated_at: 1,
            archived_at: None,
        }
    }

    #[test]
    fn repeat_rule_uses_camel_case_tagged_json() {
        let json = serde_json::to_value(ScheduleRepeatRule::Custom {
            weekdays: vec![1, 3, 5],
        })
        .unwrap();
        assert_eq!(json["kind"], "custom");
        assert_eq!(json["weekdays"], serde_json::json!([1, 3, 5]));

        let weekdays = serde_json::to_value(ScheduleRepeatRule::Weekdays {
            weekdays: vec![1, 2, 3, 4, 5],
        })
        .unwrap();
        assert_eq!(weekdays["kind"], "weekdays");
        assert_eq!(weekdays["weekdays"], serde_json::json!([1, 2, 3, 4, 5]));

        let legacy: ScheduleRepeatRule =
            serde_json::from_value(serde_json::json!({ "kind": "weekdays" })).unwrap();
        assert_eq!(
            legacy,
            ScheduleRepeatRule::Weekdays {
                weekdays: vec![1, 2, 3, 4, 5]
            }
        );
    }

    #[test]
    fn duration_must_be_positive_whole_minutes_and_at_most_one_day() {
        let start = local_at(2026, 7, 23, 9, 0);
        assert_eq!(duration_minutes(start, start + 24 * 60 * 60_000), Ok(1440));
        assert!(duration_minutes(start, start).is_err());
        assert!(duration_minutes(start, start + 24 * 60 * 60_000 + 1).is_err());
        assert!(duration_minutes(start, start + 60_001).is_err());
    }

    #[test]
    fn input_rejects_duplicate_custom_weekdays_and_early_end_date() {
        let start = local_at(2026, 7, 23, 9, 0);
        let mut input = SaveScheduleSeriesInput {
            id: None,
            source_item_id: None,
            title: "喝水".into(),
            start_at: start,
            end_at: start + 30 * 60_000,
            notes: String::new(),
            color: "#2299EE".into(),
            repeat: ScheduleRepeatRule::Custom {
                weekdays: vec![1, 1],
            },
            end_date: None,
            enabled: true,
        };
        assert!(validate_input(&input).is_err());

        input.repeat = ScheduleRepeatRule::Daily;
        input.end_date = Some("2026-07-22".into());
        assert!(validate_input(&input).is_err());
    }

    #[test]
    fn next_weekday_skips_the_weekend_in_local_time() {
        let item = series(ScheduleRepeatRule::Weekdays {
            weekdays: vec![1, 2, 3, 4, 5],
        });
        // 2026-07-24 是周五，下一次应为周一。
        let after = local_at(2026, 7, 24, 9, 0);
        let next = next_occurrence(&item, after).unwrap().unwrap();
        let local = Local.timestamp_millis_opt(next.start_at).single().unwrap();
        assert_eq!(local.weekday().num_days_from_sunday(), 1);
        assert_eq!(local.date_naive().to_string(), "2026-07-27");
    }

    #[test]
    fn custom_workdays_only_project_selected_local_dates() {
        let item = series(ScheduleRepeatRule::Weekdays {
            weekdays: vec![2, 4, 6],
        });
        let occurrences = project_range(
            &item,
            local_at(2026, 7, 20, 0, 0),
            local_at(2026, 8, 3, 0, 0),
            20,
        )
        .unwrap();
        let weekdays = occurrences
            .iter()
            .map(|occurrence| {
                Local
                    .timestamp_millis_opt(occurrence.start_at)
                    .single()
                    .unwrap()
                    .weekday()
                    .num_days_from_sunday()
            })
            .collect::<Vec<_>>();
        assert_eq!(weekdays, vec![4, 6, 2, 4, 6]);
    }

    #[test]
    fn weekend_and_custom_rules_only_project_selected_local_dates() {
        let range_start = local_at(2026, 7, 20, 0, 0);
        let range_end = local_at(2026, 8, 3, 0, 0);
        let mut item = series(ScheduleRepeatRule::Weekends);
        let weekends = project_range(&item, range_start, range_end, 20).unwrap();
        assert_eq!(weekends.len(), 4);
        assert!(weekends.iter().all(|occurrence| {
            matches!(
                Local
                    .timestamp_millis_opt(occurrence.start_at)
                    .single()
                    .unwrap()
                    .weekday(),
                chrono::Weekday::Sat | chrono::Weekday::Sun
            )
        }));

        item.repeat = ScheduleRepeatRule::Custom {
            weekdays: vec![2, 4],
        };
        let custom = project_range(&item, range_start, range_end, 20).unwrap();
        assert_eq!(custom.len(), 3);
        assert!(custom.iter().all(|occurrence| {
            [2, 4].contains(
                &Local
                    .timestamp_millis_opt(occurrence.start_at)
                    .single()
                    .unwrap()
                    .weekday()
                    .num_days_from_sunday(),
            )
        }));
    }

    #[test]
    fn range_projection_is_stable_bounded_and_end_date_inclusive() {
        let mut item = series(ScheduleRepeatRule::Daily);
        item.end_date = Some("2026-07-25".into());
        let occurrences = project_range(
            &item,
            local_at(2026, 7, 23, 0, 0),
            local_at(2026, 7, 30, 0, 0),
            20,
        )
        .unwrap();
        assert_eq!(occurrences.len(), 3);
        assert_eq!(
            occurrences[0].id,
            format!("series-water:{}", occurrences[0].original_start_at)
        );
        assert_eq!(occurrences[0].end_at - occurrences[0].start_at, 30 * 60_000);

        let limited = project_range(
            &series(ScheduleRepeatRule::Daily),
            local_at(2026, 7, 23, 0, 0),
            local_at(2026, 8, 3, 0, 0),
            2,
        )
        .unwrap();
        assert_eq!(limited.len(), 2);
    }

    #[test]
    fn disabled_or_archived_series_produces_no_occurrences() {
        let mut item = series(ScheduleRepeatRule::Daily);
        item.enabled = false;
        assert!(next_occurrence(&item, local_at(2026, 7, 23, 8, 0))
            .unwrap()
            .is_none());
        assert!(project_range(
            &item,
            local_at(2026, 7, 23, 0, 0),
            local_at(2026, 7, 30, 0, 0),
            20,
        )
        .unwrap()
        .is_empty());
    }
}
