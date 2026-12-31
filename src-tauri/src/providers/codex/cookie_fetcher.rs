use chrono::{DateTime, Utc};
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct CodexCookieWindow {
    pub session_used: u64,
    pub session_limit: u64,
    pub weekly_used: u64,
    pub weekly_limit: u64,
    pub resets_at: Option<DateTime<Utc>>,
    pub weekly_resets_at: Option<DateTime<Utc>>,
}

pub async fn fetch_usage(cookie: &str) -> Result<CodexCookieWindow, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(7))
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .get("https://chatgpt.com/backend-api/codex/usage")
        .header("cookie", cookie)
        .header("user-agent", "OpenTokenMonitor/2.0")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !res.status().is_success() {
        return Err(format!("Cookie usage endpoint returned {}", res.status()));
    }

    let payload = res.json::<Value>().await.map_err(|e| e.to_string())?;
    let window = |key: &str, nested: &str| -> Result<(u64, u64), String> {
        if let Some(used) = payload["rate_limit"][nested]["used_percent"]
            .as_u64()
            .filter(|v| *v <= 100)
        {
            return Ok((used, 100));
        }
        let used = payload[key]["used"].as_u64().ok_or("Missing Codex usage")?;
        let limit = payload[key]["limit"]
            .as_u64()
            .filter(|v| *v > 0)
            .ok_or("Missing Codex limit")?;
        Ok((used, limit))
    };
    let (session_used, session_limit) = window("session", "primary_window")?;
    let (weekly_used, weekly_limit) = window("weekly", "secondary_window")?;
    let reset = |key: &str, nested: &str| {
        let w = &payload["rate_limit"][nested];
        w["reset_at"]
            .as_i64()
            .and_then(|ts| DateTime::from_timestamp(ts, 0))
            .or_else(|| {
                payload[key]["resets_at"]
                    .as_str()
                    .and_then(|v| DateTime::parse_from_rfc3339(v).ok())
                    .map(|d| d.with_timezone(&Utc))
            })
    };
    let resets_at = reset("session", "primary_window");
    let weekly_resets_at = reset("weekly", "secondary_window");

    Ok(CodexCookieWindow {
        session_used,
        session_limit,
        weekly_used,
        weekly_limit,
        resets_at,
        weekly_resets_at,
    })
}
