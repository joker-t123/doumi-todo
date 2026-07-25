//! 时间点提醒的规则模型与本地时间计算。
//!
//! 该模块只负责纯数据和时间计算，不接触窗口、数据库或页面渲染。

use chrono::{Datelike, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Weekday};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum IntervalRepeatKind {
    Daily,
    Weekdays,
    Weekly,
}

/// 时间点提醒的重复规则。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PointReminderSchedule {
    /// 只在指定时间触发一次。
    Once { at: i64 },
    /// 从指定日期开始，每天在固定时间触发。
    Daily {
        #[serde(rename = "startDate", alias = "start_date")]
        start_date: String,
        time: String,
        #[serde(rename = "endDate", alias = "end_date")]
        end_date: Option<String>,
    },
    /// 从指定日期开始，在选中的工作日触发。
    Weekdays {
        #[serde(rename = "startDate", alias = "start_date")]
        start_date: String,
        time: String,
        weekdays: Vec<u32>,
        #[serde(rename = "endDate", alias = "end_date")]
        end_date: Option<String>,
    },
    /// 从指定日期开始，在选中的星期触发。
    Weekly {
        #[serde(rename = "startDate", alias = "start_date")]
        start_date: String,
        time: String,
        weekdays: Vec<u32>,
        #[serde(rename = "endDate", alias = "end_date")]
        end_date: Option<String>,
    },
    /// 在每日时间窗口内按固定分钟间隔触发。
    Interval {
        #[serde(rename = "startDate", alias = "start_date")]
        start_date: String,
        #[serde(rename = "windowStart", alias = "window_start")]
        window_start: String,
        #[serde(rename = "windowEnd", alias = "window_end")]
        window_end: String,
        #[serde(rename = "intervalMinutes", alias = "interval_minutes")]
        interval_minutes: i64,
        weekdays: Vec<u32>,
        #[serde(
            default,
            rename = "repeatKind",
            alias = "repeat_kind",
            skip_serializing_if = "Option::is_none"
        )]
        repeat_kind: Option<IntervalRepeatKind>,
        #[serde(rename = "endDate", alias = "end_date")]
        end_date: Option<String>,
    },
}

/// 数据库中保存的一条时间点提醒定义。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointReminderDefinition {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub color: String,
    pub enabled: bool,
    pub sound_mode: String,
    pub schedule: PointReminderSchedule,
    pub next_due_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub archived_at: Option<i64>,
}

/// 一次实际触发的时间点提醒记录。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointReminderOccurrence {
    pub id: String,
    pub reminder_id: String,
    pub title: String,
    pub notes: String,
    pub color: String,
    pub due_at: i64,
    pub deliver_at: i64,
    pub status: String,
    pub delivered_at: Option<i64>,
    pub responded_at: Option<i64>,
    pub response: Option<String>,
    pub snoozed_until: Option<i64>,
}

/// 新建或更新时间点提醒的输入。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePointReminderInput {
    pub id: Option<String>,
    pub title: String,
    pub notes: String,
    pub color: String,
    pub enabled: bool,
    pub sound_mode: String,
    pub schedule: PointReminderSchedule,
}

/// 时间点提醒弹窗的处理输入。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointReminderResponseInput {
    pub occurrence_id: Option<String>,
    pub reminder_id: Option<String>,
    pub due_at: Option<i64>,
    pub action: String,
    pub snooze_minutes: Option<i64>,
}

/// 调度器从数据库取出的待投递时间点提醒。
#[derive(Debug, Clone)]
pub struct DuePointReminder {
    pub occurrence: PointReminderOccurrence,
    pub sound_enabled: bool,
}

/// 时间点提醒弹窗所需的 JSON 数据。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointReminderPayload {
    pub occurrence: PointReminderOccurrence,
    pub queue_remaining: usize,
    pub timeout_seconds: u64,
    pub sound_enabled: bool,
}

/// 检查并规范化时间点提醒输入。
pub fn validate_input(input: &SavePointReminderInput) -> Result<(), String> {
    if input.title.trim().is_empty() {
        return Err("提醒标题不能为空".into());
    }
    if input.title.chars().count() > 80 {
        return Err("提醒标题不能超过 80 个字符".into());
    }
    if !input.color.starts_with('#') || input.color.len() != 7 {
        return Err("颜色格式无效".into());
    }
    if !["inherit", "on", "off"].contains(&input.sound_mode.as_str()) {
        return Err("声音模式无效".into());
    }
    validate_schedule(&input.schedule)
}

/// 校验重复规则中的日期、时间、星期和间隔范围。
pub fn validate_schedule(schedule: &PointReminderSchedule) -> Result<(), String> {
    match schedule {
        PointReminderSchedule::Once { .. } => Ok(()),
        PointReminderSchedule::Daily {
            start_date,
            time,
            end_date,
        } => {
            parse_date(start_date)?;
            parse_time(time)?;
            validate_end_date(start_date, end_date.as_deref())
        }
        PointReminderSchedule::Weekdays {
            start_date,
            time,
            weekdays,
            end_date,
        }
        | PointReminderSchedule::Weekly {
            start_date,
            time,
            weekdays,
            end_date,
        } => {
            parse_date(start_date)?;
            parse_time(time)?;
            validate_weekdays(weekdays)?;
            validate_end_date(start_date, end_date.as_deref())
        }
        PointReminderSchedule::Interval {
            start_date,
            window_start,
            window_end,
            interval_minutes,
            weekdays,
            repeat_kind: _,
            end_date,
        } => {
            parse_date(start_date)?;
            let start = parse_time(window_start)?;
            let end = parse_time(window_end)?;
            if end <= start {
                return Err("间隔提醒的结束时间需要晚于开始时间".into());
            }
            if !(5..=720).contains(interval_minutes) {
                return Err("提醒间隔需要在 5 到 720 分钟之间".into());
            }
            validate_weekdays(weekdays)?;
            validate_end_date(start_date, end_date.as_deref())
        }
    }
}

/// 计算规则在指定时间之后的下一次触发时间。
pub fn next_occurrence(schedule: &PointReminderSchedule, after: i64) -> Option<i64> {
    match schedule {
        PointReminderSchedule::Once { at } => (*at > after).then_some(*at),
        PointReminderSchedule::Daily {
            start_date,
            time,
            end_date,
        } => next_fixed_time(start_date, time, end_date.as_deref(), after, |_| true),
        PointReminderSchedule::Weekdays {
            start_date,
            time,
            weekdays,
            end_date,
        }
        | PointReminderSchedule::Weekly {
            start_date,
            time,
            weekdays,
            end_date,
        } => next_fixed_time(start_date, time, end_date.as_deref(), after, |date| {
            weekdays.contains(&weekday_index(date))
        }),
        PointReminderSchedule::Interval {
            start_date,
            window_start,
            window_end,
            interval_minutes,
            weekdays,
            repeat_kind: _,
            end_date,
        } => next_interval_time(
            start_date,
            window_start,
            window_end,
            *interval_minutes,
            weekdays,
            end_date.as_deref(),
            after,
        ),
    }
}

/// 计算两个时间戳之间的触发点，供调度器补报和生成历史记录。
#[cfg(test)]
pub fn occurrences_between(
    schedule: &PointReminderSchedule,
    from_exclusive: i64,
    to_inclusive: i64,
    limit: usize,
) -> Vec<i64> {
    if limit == 0 || to_inclusive <= from_exclusive {
        return Vec::new();
    }
    let mut cursor = from_exclusive;
    let mut result = Vec::new();
    while result.len() < limit {
        let Some(next) = next_occurrence(schedule, cursor) else {
            break;
        };
        if next > to_inclusive {
            break;
        }
        result.push(next);
        cursor = next;
    }
    result
}

/// 将本地墙上时间安全地转换成 Unix 毫秒时间戳。
fn local_timestamp(date: NaiveDate, time: NaiveTime) -> Option<i64> {
    let local = Local.from_local_datetime(&NaiveDateTime::new(date, time));
    local
        .single()
        .or_else(|| local.earliest())
        .or_else(|| local.latest())
        .map(|value| value.timestamp_millis())
}

/// 计算固定时刻类型规则的下一次触发时间。
fn next_fixed_time<F: Fn(NaiveDate) -> bool>(
    start_date: &str,
    time: &str,
    end_date: Option<&str>,
    after: i64,
    matches: F,
) -> Option<i64> {
    let start = parse_date(start_date).ok()?;
    let end = end_date.and_then(|value| parse_date(value).ok());
    let time = parse_time(time).ok()?;
    let local_after = Local.timestamp_millis_opt(after).single()?.date_naive();
    let mut date = start.max(local_after);
    for _ in 0..=370 {
        if end.is_some_and(|last| date > last) {
            return None;
        }
        if matches(date) {
            if let Some(timestamp) = local_timestamp(date, time) {
                if timestamp > after {
                    return Some(timestamp);
                }
            }
        }
        date = date.succ_opt()?;
    }
    None
}

/// 计算每日窗口内按间隔触发的下一次时间。
fn next_interval_time(
    start_date: &str,
    window_start: &str,
    window_end: &str,
    interval_minutes: i64,
    weekdays: &[u32],
    end_date: Option<&str>,
    after: i64,
) -> Option<i64> {
    let start = parse_date(start_date).ok()?;
    let window_start = parse_time(window_start).ok()?;
    let window_end = parse_time(window_end).ok()?;
    let end = end_date.and_then(|value| parse_date(value).ok());
    let local_after = Local.timestamp_millis_opt(after).single()?.date_naive();
    let mut date = start.max(local_after);
    for _ in 0..=370 {
        if end.is_some_and(|last| date > last) {
            return None;
        }
        if weekdays.contains(&weekday_index(date)) {
            let mut time = window_start;
            while time <= window_end {
                if let Some(timestamp) = local_timestamp(date, time) {
                    if timestamp > after {
                        return Some(timestamp);
                    }
                }
                time = time
                    .overflowing_add_signed(chrono::Duration::minutes(interval_minutes))
                    .0;
                if time < window_start {
                    break;
                }
            }
        }
        date = date.succ_opt()?;
    }
    None
}

/// 解析 ISO 日期。
fn parse_date(value: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| "日期格式应为 YYYY-MM-DD".into())
}

/// 解析 24 小时制时间。
fn parse_time(value: &str) -> Result<NaiveTime, String> {
    NaiveTime::parse_from_str(value, "%H:%M").map_err(|_| "时间格式应为 HH:MM".into())
}

/// 校验星期数组没有重复和越界值。
fn validate_weekdays(weekdays: &[u32]) -> Result<(), String> {
    if weekdays.is_empty() || weekdays.iter().any(|day| *day > 6) {
        return Err("请至少选择一个有效星期".into());
    }
    let mut sorted = weekdays.to_vec();
    sorted.sort_unstable();
    sorted.dedup();
    if sorted.len() != weekdays.len() {
        return Err("星期不能重复选择".into());
    }
    Ok(())
}

/// 校验结束日期不早于开始日期。
fn validate_end_date(start_date: &str, end_date: Option<&str>) -> Result<(), String> {
    let start = parse_date(start_date)?;
    if let Some(end) = end_date {
        if parse_date(end)? < start {
            return Err("结束日期不能早于开始日期".into());
        }
    }
    Ok(())
}

/// 将星期转换为前端使用的 0=周日 到 6=周六。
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
    use super::{next_occurrence, occurrences_between, PointReminderSchedule};
    use chrono::Datelike;
    use chrono::{Local, TimeZone};
    use serde_json::json;

    #[test]
    fn interval_schedule_uses_camel_case_json_fields() {
        let schedule: PointReminderSchedule = serde_json::from_value(json!({
            "kind": "interval",
            "startDate": "2026-07-24",
            "windowStart": "09:00",
            "windowEnd": "18:00",
            "intervalMinutes": 60,
            "weekdays": [1, 2, 3, 4, 5],
            "repeatKind": "weekdays",
            "endDate": null
        }))
        .expect("deserialize camelCase schedule");

        let value = serde_json::to_value(schedule).expect("serialize schedule");
        assert_eq!(value["startDate"], "2026-07-24");
        assert_eq!(value["windowStart"], "09:00");
        assert_eq!(value["windowEnd"], "18:00");
        assert_eq!(value["intervalMinutes"], 60);
        assert_eq!(value["repeatKind"], "weekdays");
        assert!(value.get("start_date").is_none());
        assert!(value.get("window_start").is_none());
    }

    #[test]
    fn interval_schedule_accepts_legacy_snake_case_json_fields() {
        let schedule: PointReminderSchedule = serde_json::from_value(json!({
            "kind": "interval",
            "start_date": "2026-07-24",
            "window_start": "09:00",
            "window_end": "18:00",
            "interval_minutes": 120,
            "weekdays": [0, 1, 2, 3, 4, 5, 6],
            "end_date": null
        }))
        .expect("deserialize legacy snake_case schedule");

        assert!(matches!(
            schedule,
            PointReminderSchedule::Interval {
                interval_minutes: 120,
                ..
            }
        ));
    }

    #[test]
    fn interval_rule_generates_every_two_hours_until_window_end() {
        let schedule = PointReminderSchedule::Interval {
            start_date: "2026-07-23".into(),
            window_start: "09:00".into(),
            window_end: "21:00".into(),
            interval_minutes: 120,
            weekdays: vec![0, 1, 2, 3, 4, 5, 6],
            repeat_kind: None,
            end_date: None,
        };
        let start = Local
            .with_ymd_and_hms(2026, 7, 23, 8, 59, 0)
            .single()
            .unwrap()
            .timestamp_millis();
        let values = occurrences_between(&schedule, start, start + 24 * 60 * 60_000, 16);
        assert_eq!(values.len(), 7);
    }

    #[test]
    fn weekly_rule_honours_selected_weekdays() {
        let schedule = PointReminderSchedule::Weekly {
            start_date: "2026-07-23".into(),
            time: "10:00".into(),
            weekdays: vec![1],
            end_date: None,
        };
        let after = Local
            .with_ymd_and_hms(2026, 7, 23, 10, 1, 0)
            .single()
            .unwrap()
            .timestamp_millis();
        let next = next_occurrence(&schedule, after).unwrap();
        assert_eq!(
            Local
                .timestamp_millis_opt(next)
                .single()
                .unwrap()
                .weekday()
                .num_days_from_sunday(),
            1
        );
    }
}
