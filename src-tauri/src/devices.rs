//! Each Mac owns a single summary in iCloud Drive. Never serialize AppState,
//! provider snapshots, settings, or local paths into a shared file.
use crate::usage::{
    models::{DataSource, ProviderId, UsageSnapshot, WindowType},
    store::UsageStore,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

#[derive(Serialize, Deserialize, Clone)]
struct Config {
    id: Uuid,
    name: String,
    enabled: bool,
}
#[derive(Serialize, Deserialize)]
struct Quota {
    period: WindowType,
    group: Option<String>,
    used: f64,
    reset: Option<i64>,
}
#[derive(Serialize, Deserialize)]
struct Service {
    provider: ProviderId,
    fetched: Option<i64>,
    stale: bool,
    quotas: Vec<Quota>,
    costs: Vec<(String, f64)>,
}
#[derive(Serialize, Deserialize)]
struct Report {
    id: Uuid,
    name: String,
    updated: i64,
    services: Vec<Service>,
    ack: Option<i64>,
}
#[derive(Serialize)]
pub struct View {
    local: Config,
    available: bool,
    devices: Vec<Report>,
}

pub struct Sync {
    config: Config,
    file: PathBuf,
    root: PathBuf,
    store: UsageStore,
    last_write: i64,
    last_request: i64,
    ack: Option<i64>,
}
fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    let m = fs::symlink_metadata(path).ok()?;
    if !m.is_file() || m.len() > 128 * 1024 {
        return None;
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}
fn write(path: &Path, data: &impl Serialize) -> Result<(), String> {
    let bytes = serde_json::to_vec(data).map_err(|e| e.to_string())?;
    let tmp = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
    fs::write(&tmp, bytes)
        .and_then(|_| fs::rename(&tmp, path))
        .map_err(|e| format!("无法写入同步文件：{e}"))
}
fn summary(s: &UsageSnapshot) -> Vec<Quota> {
    if matches!(s.source, DataSource::LocalLog) {
        return vec![];
    }
    s.windows
        .iter()
        .filter(|w| !w.disabled)
        .take(16)
        .map(|w| {
            let group = w.group.as_ref().map(|g| {
                {
                    let n = g.to_ascii_lowercase();
                    if n.contains("claude") && n.contains("gpt") {
                        "CLAUDE/GPT"
                    } else if n.contains("gemini") {
                        "GEMINI"
                    } else if n.contains("claude") {
                        "CLAUDE"
                    } else if n.contains("gpt") {
                        "GPT"
                    } else {
                        "Other"
                    }
                }
                .to_string()
            });
            Quota {
                period: w.window_type,
                group,
                used: w.utilization,
                reset: w.resets_at.map(|t| t.timestamp()),
            }
        })
        .collect()
}
impl Sync {
    fn folder(&self) -> Result<PathBuf, String> {
        if !self.root.is_dir() {
            return Err("请先开启 iCloud 云盘".into());
        }
        let dir = self.root.join("OpenTokenMonitor");
        if !dir.exists() {
            fs::create_dir(&dir).map_err(|e| e.to_string())?
        }
        if !fs::symlink_metadata(&dir).is_ok_and(|m| m.is_dir()) {
            return Err("同步目录不可用".into());
        }
        Ok(dir)
    }
    fn path(&self, id: Uuid) -> Result<PathBuf, String> {
        Ok(self.folder()?.join(format!("mac-{id}.json")))
    }
    fn request_path(&self, id: Uuid) -> Result<PathBuf, String> {
        Ok(self.folder()?.join(format!("refresh-{id}.json")))
    }
    fn publish(&mut self, now: i64) -> Result<(), String> {
        if !self.config.enabled {
            return Ok(());
        }
        let mut services = vec![];
        for provider in ProviderId::all() {
            let s = self.store.get_snapshot(provider)?;
            let trend = self.store.get_usage_trends(provider, 30)?;
            let costs = trend
                .points
                .into_iter()
                .map(|p| (p.date, p.cost_usd))
                .collect();
            services.push(Service {
                provider,
                costs,
                fetched: s.as_ref().map(|s| s.fetched_at.timestamp()),
                stale: s.as_ref().is_some_and(|s| s.stale),
                quotas: s.as_ref().map(summary).unwrap_or_default(),
            });
        }
        let report = Report {
            id: self.config.id,
            name: self.config.name.clone(),
            updated: now,
            services,
            ack: self.ack,
        };
        write(&self.path(report.id)?, &report)?;
        self.last_write = now;
        Ok(())
    }
    fn configure(&mut self, enabled: bool, name: String) -> Result<(), String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 28 || name.chars().any(char::is_control) {
            return Err("设备名称需为 1–28 个字符".into());
        }
        if enabled {
            self.folder()?;
        }
        let config = Config {
            id: self.config.id,
            name: name.into(),
            enabled,
        };
        write(&self.file, &config)?;
        self.config = config;
        if enabled {
            self.publish(Utc::now().timestamp())?;
        } else {
            self.ack = None;
            let path = self
                .path(self.config.id)
                .map_err(|_| "已停止同步，云盘不可用，旧记录仍保留")?;
            for p in [path, self.request_path(self.config.id)?] {
                if let Err(e) = fs::remove_file(p) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        return Err("已停止同步，请手动移除云盘中的旧记录".into());
                    }
                }
            }
        }
        Ok(())
    }
    fn view(&self) -> Result<View, String> {
        let mut devices = vec![];
        if self.config.enabled && self.root.is_dir() {
            for item in fs::read_dir(self.folder()?)
                .map_err(|e| e.to_string())?
                .flatten()
            {
                let path = item.path();
                let Some(id) = path
                    .file_stem()
                    .and_then(|n| n.to_str())
                    .and_then(|s| s.strip_prefix("mac-"))
                    .and_then(|v| Uuid::parse_str(v).ok())
                else {
                    continue;
                };
                if path != self.path(id)? {
                    continue;
                }
                if let Some(r) = read::<Report>(&path) {
                    if r.id == id && r.services.len() == 3 {
                        devices.push(r)
                    }
                }
            }
            devices.sort_by_key(|r| (r.id != self.config.id, std::cmp::Reverse(r.updated)));
        }
        Ok(View {
            local: self.config.clone(),
            available: self.root.is_dir(),
            devices,
        })
    }
    fn request(&self, id: Uuid, now: i64) -> Result<i64, String> {
        if !self.config.enabled || id == self.config.id || !self.path(id)?.is_file() {
            return Err("请先连接目标设备".into());
        }
        write(&self.request_path(id)?, &now)?;
        Ok(now)
    }
    fn tick(&mut self, now: i64) -> Result<Option<i64>, String> {
        if !self.config.enabled {
            return Ok(None);
        }
        if now - self.last_write >= 60 {
            self.publish(now)?;
        }
        let Some(ts) = read::<i64>(&self.request_path(self.config.id)?) else {
            return Ok(None);
        };
        if ts <= self.last_request
            || !(0..=300).contains(&now.saturating_sub(ts))
            || now - self.last_request < 60
        {
            return Ok(None);
        }
        self.last_request = ts;
        // Only consume the fixed refresh signal, never paths or command text.
        let _ = fs::remove_file(self.request_path(self.config.id)?);
        Ok(Some(ts))
    }
}
type Shared = Mutex<Sync>;
fn lock(s: &Shared) -> Result<std::sync::MutexGuard<'_, Sync>, String> {
    s.lock().map_err(|_| "设备状态不可用".to_string())
}
#[tauri::command]
pub async fn devices(state: tauri::State<'_, Shared>) -> Result<View, String> {
    lock(&state)?.view()
}
#[tauri::command]
pub async fn configure_devices(
    state: tauri::State<'_, Shared>,
    enabled: bool,
    name: String,
) -> Result<(), String> {
    lock(&state)?.configure(enabled, name)
}
#[tauri::command]
pub async fn request_device(state: tauri::State<'_, Shared>, id: Uuid) -> Result<i64, String> {
    lock(&state)?.request(id, Utc::now().timestamp())
}

pub fn start(app: &AppHandle) {
    let (Ok(dir), Some(home)) = (app.path().app_data_dir(), dirs::home_dir()) else {
        return;
    };
    let file = dir.join("device-v1.json");
    let config = read(&file).unwrap_or_else(|| Config {
        id: Uuid::new_v4(),
        name: "我的 Mac".into(),
        enabled: false,
    });
    let root = home.join("Library/Mobile Documents/com~apple~CloudDocs");
    let store = app.state::<crate::AppState>().store.clone();
    app.manage(Mutex::new(Sync {
        file,
        config,
        root,
        store,
        last_write: 0,
        last_request: 0,
        ack: None,
    }));
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let state = handle.state::<Shared>();
            let request = lock(&state).and_then(|mut s| s.tick(Utc::now().timestamp()));
            match request {
                Ok(Some(ts)) => {
                    let result =
                        crate::commands::refresh_all(Some(true), handle.clone(), handle.state())
                            .await;
                    if let Ok(mut s) = lock(&state) {
                        if result.is_ok() && s.config.enabled {
                            s.ack = Some(ts);
                            if let Err(e) = s.publish(Utc::now().timestamp()) {
                                tracing::warn!("device publish: {e}")
                            }
                        }
                    }
                }
                Err(e) => tracing::warn!("device sync: {e}"),
                _ => {}
            }
            tokio::time::sleep(Duration::from_secs(15)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::usage::models::{DataProvenance, UsageWindow};
    fn mac(base: &Path, name: &str) -> Sync {
        let dir = base.join(name);
        let root = base.join("Drive");
        fs::create_dir_all(&root).unwrap();
        Sync {
            file: dir.join("device.json"),
            root,
            store: UsageStore::open(&dir.join("usage.db")).unwrap(),
            config: Config {
                id: Uuid::new_v4(),
                name: name.into(),
                enabled: false,
            },
            last_write: 0,
            last_request: 0,
            ack: None,
        }
    }
    #[test]
    fn two_macs_request_ack_and_disconnect() {
        let tmp = tempfile::tempdir().unwrap();
        let mut a = mac(tmp.path(), "Studio");
        let mut b = mac(tmp.path(), "Book");
        assert!(a.view().unwrap().devices.is_empty());
        assert!(!a.root.join("OpenTokenMonitor").exists());
        a.configure(true, "Studio".into()).unwrap();
        b.configure(true, "Book".into()).unwrap();
        assert_eq!(a.view().unwrap().devices.len(), 2);
        assert_eq!(b.view().unwrap().devices[0].id, b.config.id);
        let now = Utc::now().timestamp();
        a.request(b.config.id, now).unwrap();
        assert_eq!(b.tick(now).unwrap(), Some(now));
        assert_eq!(b.tick(now + 1).unwrap(), None);
        b.ack = Some(now);
        b.publish(now + 2).unwrap();
        assert_eq!(a.view().unwrap().devices[1].ack, Some(now));
        a.request(b.config.id, now + 3).unwrap();
        assert_eq!(b.tick(now + 4).unwrap(), None);
        assert_eq!(b.tick(now + 310).unwrap(), None);
        b.configure(false, "Book".into()).unwrap();
        assert_eq!(a.view().unwrap().devices.len(), 1);
        assert!(a.request(b.config.id, now + 315).is_err());
    }
    #[test]
    fn summary_drops_identifiers_and_local_estimates() {
        let mut w = UsageWindow::percent(WindowType::Weekly, 0.0, None, "private note");
        w.group = Some("Claude and GPT Models".into());
        w.account_id = Some("private ID".into());
        w.quota_id = Some("private key".into());
        let mut s = UsageSnapshot {
            provider: ProviderId::Antigravity,
            windows: vec![w],
            source: DataSource::Cli,
            provenance: DataProvenance::Official,
            stale: false,
            credits: None,
            plan: None,
            fetched_at: Utc::now(),
        };
        let data = serde_json::to_string(&summary(&s)).unwrap();
        assert!(!data.contains("private"));
        assert!(data.contains("CLAUDE/GPT"));
        s.source = DataSource::LocalLog;
        assert!(summary(&s).is_empty());
    }
    #[test]
    fn ignores_corrupt_files_and_invalid_names() {
        let tmp = tempfile::tempdir().unwrap();
        let mut m = mac(tmp.path(), "test");
        assert!(m.configure(true, "  ".into()).is_err());
        m.configure(true, "A".into()).unwrap();
        fs::write(m.path(Uuid::new_v4()).unwrap(), b"{").unwrap();
        assert_eq!(m.view().unwrap().devices.len(), 1);
    }
}
