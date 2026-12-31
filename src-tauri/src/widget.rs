//! Only reduced, local quota counters cross the WidgetKit boundary.
use crate::usage::models::{DataSource, ProviderId, UsageSnapshot, WindowType};
use serde::Serialize;
#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt;
use std::{fs, io::Write, path::Path, sync::Mutex};

#[derive(Serialize, Default)]
struct Row {
    key: &'static str,
    short: Option<u8>,
    week: Option<u8>,
    fetched: i64,
    stale: bool,
}
fn rows(snapshots: &[UsageSnapshot]) -> Vec<Row> {
    let mut out: Vec<Row> = ["claude", "codex", "gemini", "shared", "grok"]
        .into_iter()
        .map(|key| Row {
            key,
            ..Default::default()
        })
        .collect();
    for s in snapshots {
        if matches!(s.source, DataSource::LocalLog) {
            continue;
        }
        for w in s
            .windows
            .iter()
            .filter(|w| !w.disabled && w.utilization.is_finite())
        {
            let index = match s.provider {
                ProviderId::Claude => 0,
                ProviderId::Codex => 1,
                ProviderId::Grok => 4,
                ProviderId::Antigravity => {
                    let g = w.group.as_deref().unwrap_or("").to_ascii_lowercase();
                    if g.contains("gemini") {
                        2
                    } else if g.contains("claude") && g.contains("gpt") {
                        3
                    } else {
                        continue;
                    }
                }
            };
            let row = &mut out[index];
            let slot = match w.window_type {
                WindowType::FiveHour | WindowType::Session => &mut row.short,
                WindowType::SevenDay | WindowType::Weekly => &mut row.week,
                _ => continue,
            };
            let remaining = (100. - w.utilization).clamp(0., 100.).round() as u8;
            *slot = Some(slot.unwrap_or(100).min(remaining));
            row.fetched = s.fetched_at.timestamp();
            row.stale = s.stale;
        }
    }
    out.retain(|r| r.short.is_some() || r.week.is_some());
    out
}
pub fn publish(base: &Path, snapshots: &[UsageSnapshot]) -> std::io::Result<()> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let dir = base.join("Widget");
    fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!(
        ".quota-{}-{}.tmp",
        std::process::id(),
        chrono::Utc::now().timestamp_micros()
    ));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&tmp)?;
    file.write_all(&serde_json::to_vec(&rows(snapshots))?)?;
    drop(file);
    fs::rename(tmp, dir.join("quota.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::usage::models::{DataProvenance, UsageWindow};
    #[test]
    fn quota_only_and_real_zero() {
        let mut w = UsageWindow::percent(WindowType::Weekly, 100., None, "private note");
        w.account_id = Some("private account".into());
        w.group = Some("Gemini Models".into());
        let mut s = UsageSnapshot {
            provider: ProviderId::Antigravity,
            windows: vec![w],
            source: DataSource::Cli,
            provenance: DataProvenance::Official,
            stale: false,
            credits: None,
            plan: None,
            fetched_at: chrono::Utc::now(),
        };
        let data = rows(&[s.clone()]);
        assert_eq!(data.len(), 1);
        assert_eq!(data[0].key, "gemini");
        assert_eq!(data[0].week, Some(0));
        assert_eq!(data[0].short, None);
        assert!(!serde_json::to_string(&data).unwrap().contains("private"));
        s.provider = ProviderId::Grok;
        s.source = DataSource::Cookie;
        s.windows[0].window_type = WindowType::Session;
        let grok = rows(std::slice::from_ref(&s));
        assert_eq!(grok.len(), 1);
        assert_eq!(grok[0].key, "grok");
        assert_eq!(grok[0].short, Some(0));
        s.source = DataSource::LocalLog;
        assert!(rows(&[s]).is_empty());
    }
}
