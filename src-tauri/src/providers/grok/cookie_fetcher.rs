use crate::usage::models::*;
use chrono::{Duration, Utc};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    remaining_queries: u64,
    total_queries: Option<u64>,
    max_queries: Option<u64>,
    window_size_seconds: u64,
    wait_time_seconds: Option<u64>,
}
pub(super) async fn fetch(cookie: &str) -> Result<UsageWindow, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .post("https://grok.com/rest/rate-limits")
        .header("Cookie", cookie.trim())
        .header("Origin", "https://grok.com")
        .header("Referer", "https://grok.com/")
        .json(&serde_json::json!({"requestKind":"DEFAULT","modelName":"grok-3"}))
        .send()
        .await
        .map_err(|_| "Grok request failed")?;
    if !response.status().is_success() {
        return Err(format!("Grok HTTP {}", response.status()));
    }
    parse(
        &response
            .bytes()
            .await
            .map_err(|_| "Grok response unavailable")?,
    )
}
fn parse(bytes: &[u8]) -> Result<UsageWindow, String> {
    let data: Limits = serde_json::from_slice(bytes).map_err(|_| "Invalid Grok quota")?;
    let total = data
        .total_queries
        .or(data.max_queries)
        .filter(|n| *n > 0)
        .ok_or("Missing Grok total")?;
    let used = total.saturating_sub(data.remaining_queries);
    let wait = data
        .wait_time_seconds
        .and_then(|s| i64::try_from(s).ok())
        .filter(|s| *s > 0);
    Ok(UsageWindow {
        quota_id: None,
        group: None,
        account_id: None,
        disabled: false,
        window_type: if data.window_size_seconds <= 21600 {
            WindowType::FiveHour
        } else {
            WindowType::Weekly
        },
        utilization: used as f64 * 100. / total as f64,
        used: Some(used),
        limit: Some(total),
        remaining: Some(data.remaining_queries),
        resets_at: wait
            .and_then(Duration::try_seconds)
            .and_then(|d| Utc::now().checked_add_signed(d)),
        reset_countdown_secs: wait,
        unit: UsageUnit::Requests,
        accuracy: WindowAccuracy::Exact,
        note: None,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normal() {
        let w = parse(br#"{"remainingQueries":3,"totalQueries":10,"windowSizeSeconds":21600}"#)
            .unwrap();
        assert_eq!(w.used, Some(7));
        assert_eq!(w.window_type, WindowType::FiveHour);
    }
    #[test]
    fn exhausted() {
        let w=parse(br#"{"remainingQueries":0,"maxQueries":10,"windowSizeSeconds":604800,"waitTimeSeconds":60}"#).unwrap();
        assert_eq!(w.utilization, 100.);
        assert_eq!(w.window_type, WindowType::Weekly);
        assert_eq!(w.reset_countdown_secs, Some(60));
    }
    #[test]
    fn errors() {
        assert!(parse(br#"{"error":"unauthorized"}"#).is_err());
        assert!(
            parse(br#"{"remainingQueries":0,"totalQueries":0,"windowSizeSeconds":60}"#).is_err()
        );
    }
}
