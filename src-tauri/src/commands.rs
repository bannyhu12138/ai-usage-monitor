//! Tauri command handlers — the public surface area called from the React
//! frontend via `invoke(...)`.
//!
//! Each handler is a thin coordinator: it pulls shared state, delegates to
//! the relevant module (provider registry, usage store, aggregator), and
//! emits `usage-updated` events when snapshots change so background polls and
//! manual refreshes both feed the same UI listener.
//!
//! Handlers in this file are registered in `lib.rs::run` via
//! `tauri::generate_handler![...]`.

use chrono::Utc;
use tauri::{AppHandle, Emitter, State};
use tracing::warn;

use crate::alerts::{build_alerts_with_thresholds, ThresholdConfig};
use crate::autostart::{launch_at_startup_enabled, set_launch_at_startup_enabled};
use crate::post_refresh::on_snapshots_updated;
use crate::providers::auth::AuthState;
use crate::tray::TrayTitleMode;
use crate::usage::aggregator;
use crate::usage::models::{
    CacheInsights, CostEntry, ModelBreakdownEntry, ProviderId, ProviderStatus, RecentActivityEntry,
    RefreshCadence, TrendData, UsageReport, UsageSnapshot,
};
use crate::usage_scanners;
use crate::{
    clear_persisted_api_key, persist_api_key, resolve_log_dir, restart_per_provider_scheduler,
    restart_scheduler, AppState,
};

// ───────────────────────── Updater ─────────────────────────
const RELEASE_API: &str =
    "https://api.github.com/repos/bannyhu12138/ai-usage-monitor/releases/latest";
#[derive(serde::Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    assets: Vec<ReleaseAsset>,
}
#[derive(serde::Deserialize)]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
}
#[derive(serde::Serialize)]
pub struct GithubUpdate {
    has_update: bool,
    current_version: String,
    latest_version: String,
    release_url: String,
    dmg_url: Option<String>,
    dmg_name: Option<String>,
    notes: String,
}

fn newer(current: &str, latest: &str) -> Result<bool, String> {
    let parse = |s: &str| {
        semver::Version::parse(s.strip_prefix('v').unwrap_or(s)).map_err(|e| e.to_string())
    };
    Ok(parse(latest)?.cmp_precedence(&parse(current)?).is_gt())
}

fn valid_package(url: &str, name: &str) -> bool {
    let allowed = |s: &str| {
        s.starts_with("https://github.com/bannyhu12138/ai-usage-monitor/")
            || s.starts_with("https://objects.githubusercontent.com/")
    };
    allowed(url)
        && reqwest::Url::parse(url).is_ok_and(|u| allowed(u.as_str()))
        && name.ends_with(".dmg")
        && !name.starts_with('.')
        && name.len() <= 255
        && !name.chars().any(|c| c.is_control() || "/\\:".contains(c))
}

async fn github_get(url: &str, seconds: u64) -> Result<reqwest::Response, String> {
    reqwest::Client::builder()
        .https_only(true)
        .user_agent("OpenTokenMonitor")
        .timeout(std::time::Duration::from_secs(seconds))
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_github_update(current_version: String) -> Result<GithubUpdate, String> {
    let release: Release = github_get(RELEASE_API, 15)
        .await?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let asset = release
        .assets
        .into_iter()
        .filter(|a| valid_package(&a.browser_download_url, &a.name))
        .filter_map(|a| {
            let n = a.name.to_ascii_lowercase();
            let arm = n.contains("aarch64") || n.contains("arm64");
            let intel = n.contains("x86_64") || n.contains("x64");
            let native = if cfg!(target_arch = "aarch64") {
                arm
            } else {
                intel
            };
            (native || !(arm || intel) || n.contains("universal")).then_some((native, a))
        })
        .max_by_key(|(native, _)| *native)
        .map(|(_, a)| a);
    Ok(GithubUpdate {
        has_update: newer(&current_version, &release.tag_name)?,
        current_version,
        latest_version: release.tag_name.trim_start_matches('v').to_owned(),
        release_url: release.html_url,
        dmg_url: asset.as_ref().map(|a| a.browser_download_url.clone()),
        dmg_name: asset.map(|a| a.name),
        notes: release.body.unwrap_or_default(),
    })
}

#[tauri::command]
pub async fn download_and_open_update(
    app: tauri::AppHandle,
    dmg_url: String,
    dmg_name: String,
) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    if !valid_package(&dmg_url, &dmg_name) {
        return Err("无效的升级包地址或文件名".into());
    }
    if !cfg!(target_os = "macos") {
        return Err("DMG 仅适用于 macOS".into());
    }
    let dir = dirs::home_dir().ok_or("未找到用户目录")?.join("Downloads");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| e.to_string())?;
    let path = dir.join(dmg_name);
    let mut response = github_get(&dmg_url, 600).await?;
    let temp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    let (file, temp_path) = temp.into_parts();
    let mut file = tokio::fs::File::from_std(file);
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    temp_path.persist(&path).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::process::CommandExt;
        use std::process::{Command, Stdio};

        const HELPER: &str = r#"
APP="/Applications/OpenTokenMonitor.app"
PLIST="$APP/Contents/Info.plist"
BIN="$APP/Contents/MacOS/open-token-monitor"

version() {
    [ -f "$1" ] && /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1" 2>/dev/null
}
mtime() {
    stat -f %m "$BIN" 2>/dev/null || echo 0
}
mounted() {
    for vol in /Volumes/OpenTokenMonitor*; do
        [ -d "$vol" ] && return 0
    done
    return 1
}

BEFORE_VER=$(version "$PLIST")
BEFORE_MTIME=$(mtime)
sleep 1
open "$1" || exit 1

deadline=$(( $(date +%s) + 15 ))
until mounted; do
    [ "$(date +%s)" -lt "$deadline" ] || exit 0
    sleep 1
done
TARGET_VER=$(version "$vol/OpenTokenMonitor.app/Contents/Info.plist")

deadline=$(( $(date +%s) + 600 ))
while :; do
    mounted || exit 0
    if [ -f "$PLIST" ] && [ -f "$BIN" ]; then
        CUR_VER=$(version "$PLIST")
        CUR_MTIME=$(mtime)
        if [ -n "$TARGET_VER" ] && [ "$CUR_VER" = "$TARGET_VER" ] &&
            { [ "$CUR_VER" != "$BEFORE_VER" ] || [ "$CUR_MTIME" != "$BEFORE_MTIME" ]; }; then
            installed=true
        elif [ -z "$TARGET_VER" ] && [ "$CUR_MTIME" -gt 0 ] && [ "$CUR_MTIME" != "$BEFORE_MTIME" ]; then
            installed=true
        else
            installed=false
        fi
        if [ "$installed" = true ]; then
            sleep 1
            mounted || exit 0
            [ -f "$BIN" ] && break
        fi
    fi
    [ "$(date +%s)" -lt "$deadline" ] || exit 0
    sleep 1
done

choice=$(osascript <<'APPLESCRIPT'
set prompt to "检测到 OpenTokenMonitor 已安装到 Applications。" & linefeed & linefeed & "是否推出安装映像并将 DMG 移到废纸篓？"
return button returned of (display dialog prompt with title "OpenTokenMonitor 更新完成" buttons {"保留映像", "推出并移到废纸篓"} default button "推出并移到废纸篓")
APPLESCRIPT
) || exit 1
if [ "$choice" = "推出并移到废纸篓" ]; then
    for vol in /Volumes/OpenTokenMonitor*; do
        [ -d "$vol" ] || continue
        hdiutil detach "$vol" -quiet || hdiutil detach "$vol" -force -quiet
    done
    osascript -e 'on run argv' -e 'tell application "Finder" to delete POSIX file (item 1 of argv)' -e 'end run' "$1"
    [ -d /Applications/OpenTokenMonitor.app ] && open -a /Applications/OpenTokenMonitor.app
fi
"#;
        Command::new("/bin/sh")
            .args(["-c", HELPER, "_"])
            .arg(&path)
            .process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("已下载，请在 Downloads 中手动打开 DMG：{e}"))?;

        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            app.exit(0);
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    Ok(())
}

#[cfg(test)]
mod github_update_tests {
    use super::*;
    #[test]
    fn semantic_versions() {
        assert!(newer("0.4.9", "v0.5.0").unwrap());
        assert!(newer("0.5.9", "0.5.10").unwrap());
        assert!(!newer("0.5.0", "v0.5.0-rc.1").unwrap());
        assert!(!newer("0.5.0", "0.5.0+build").unwrap());
        assert!(newer("0.5.0", "latest").is_err());
    }
    #[test]
    fn update_allowlist() {
        let url = "https://github.com/bannyhu12138/ai-usage-monitor/releases/download/v1/app.dmg";
        assert!(valid_package(url, "app.dmg"));
        assert!(valid_package(
            "https://objects.githubusercontent.com/file",
            "app.dmg"
        ));
        for bad in [
            "https://objects.githubusercontent.com.evil.org/file",
            "https://github.com/bannyhu12138/ai-usage-monitor/../other",
            "http://objects.githubusercontent.com/file",
        ] {
            assert!(!valid_package(bad, "app.dmg"));
        }
        for bad in ["../app.dmg", "a/b.dmg", "a\\b.dmg", "app.zip", ".dmg"] {
            assert!(!valid_package(url, bad));
        }
    }
}

/// Placeholder shipped in `tauri.conf.json` before a real signing keypair is
/// generated. See BUILDING.md → "Release signing".
const UPDATER_PUBKEY_PLACEHOLDER: &str = "PUBKEY_PLACEHOLDER";

/// Whether this build has a real updater signing key configured.
///
/// The frontend checks this before calling `check()`. Without it, a build with
/// an unconfigured key fires a doomed request at the release endpoint on every
/// launch and surfaces a console error the user can do nothing about.
#[tauri::command]
pub fn is_updater_configured(app: AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|cfg| cfg.get("pubkey"))
        .and_then(|key| key.as_str())
        .map(|key| {
            let key = key.trim();
            !key.is_empty() && key != UPDATER_PUBKEY_PLACEHOLDER
        })
        .unwrap_or(false)
}

// ───────────────────────── Snapshot reads ─────────────────────────

#[tauri::command]
pub async fn get_usage_snapshot(
    provider: ProviderId,
    state: State<'_, AppState>,
) -> Result<UsageSnapshot, String> {
    // Cached snapshots keep the UI responsive; the explicit refresh commands
    // are the paths that force a live backend fetch.
    if let Some(snapshot) = state.store.get_snapshot(provider)? {
        return Ok(snapshot);
    }
    aggregator::refresh_provider(
        &state.registry,
        &state.store,
        provider,
        &state.fetch_context(),
    )
    .await
}

#[tauri::command]
pub async fn get_all_snapshots(state: State<'_, AppState>) -> Result<Vec<UsageSnapshot>, String> {
    let snapshots = state.store.get_all_snapshots()?;
    // First boot has no cache yet, so bootstrap by refreshing providers once.
    if snapshots.is_empty() {
        return aggregator::refresh_all(&state.registry, &state.store, &state.fetch_context())
            .await;
    }
    Ok(snapshots)
}

// ───────────────────────── History / trends ─────────────────────────

#[tauri::command]
pub async fn get_cost_history(
    provider: ProviderId,
    days: u32,
    state: State<'_, AppState>,
) -> Result<Vec<CostEntry>, String> {
    state.store.get_cost_history(provider, days)
}

#[tauri::command]
pub async fn get_usage_trends(
    provider: ProviderId,
    days: u32,
    state: State<'_, AppState>,
) -> Result<TrendData, String> {
    state.store.get_usage_trends(provider, days.max(1))
}

#[tauri::command]
pub async fn get_model_breakdown(
    provider: ProviderId,
    days: u32,
    state: State<'_, AppState>,
) -> Result<Vec<ModelBreakdownEntry>, String> {
    state.store.get_model_breakdown(provider, days)
}

#[tauri::command]
pub async fn get_cache_insights(
    provider: ProviderId,
    state: State<'_, AppState>,
) -> Result<CacheInsights, String> {
    state
        .store
        .get_cache_insights(provider, Utc::now().date_naive())
}

#[tauri::command]
pub async fn get_recent_activity(
    provider: ProviderId,
    limit: u32,
) -> Result<Vec<RecentActivityEntry>, String> {
    // Clamp so the webview can't request an unbounded scan (the activity cache
    // is also keyed on limit), and keep the file scan off the async workers.
    let limit = limit.clamp(1, 200) as usize;
    tauri::async_runtime::spawn_blocking(move || {
        usage_scanners::scan_recent_activity(provider, limit)
    })
    .await
    .map_err(|e| format!("recent activity scan failed: {e}"))
}

#[tauri::command]
pub async fn export_usage_report(
    days: u32,
    state: State<'_, AppState>,
) -> Result<UsageReport, String> {
    let snapshots = state.store.get_all_snapshots()?;
    let mut model_breakdowns = Vec::new();
    for provider in ProviderId::all() {
        model_breakdowns.extend(state.store.get_model_breakdown(provider, days.max(1))?);
    }

    // Build alerts per-provider so a user's custom threshold ladder applies to
    // reports (falling back to the fixed 75/90/95 ladder when a provider has no
    // configured thresholds).
    let thresholds = state
        .per_provider_thresholds
        .lock()
        .map_err(|_| "thresholds lock poisoned")?;
    let mut alerts = Vec::new();
    for provider in ProviderId::all() {
        let provider_snapshots: Vec<_> = snapshots
            .iter()
            .filter(|snapshot| snapshot.provider == provider)
            .cloned()
            .collect();
        let config = thresholds
            .get(&provider)
            .cloned()
            .unwrap_or_else(ThresholdConfig::default);
        alerts.extend(build_alerts_with_thresholds(&provider_snapshots, &config));
    }

    Ok(UsageReport {
        generated_at: Utc::now(),
        alerts,
        snapshots,
        model_breakdowns,
    })
}

// ───────────────────────── Refresh ─────────────────────────

#[tauri::command]
pub async fn refresh_provider(
    provider: ProviderId,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UsageSnapshot, String> {
    let mut ctx = state.fetch_context();
    ctx.force_quota = true;
    usage_scanners::invalidate_activity_cache();
    let snapshot =
        aggregator::refresh_provider(&state.registry, &state.store, provider, &ctx).await?;
    let _ = app.emit("usage-updated", snapshot.clone());
    if let Ok(all) = state.store.get_all_snapshots() {
        on_snapshots_updated(&app, &all);
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn refresh_all(
    force: Option<bool>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<UsageSnapshot>, String> {
    usage_scanners::invalidate_activity_cache();
    let mut ctx = state.fetch_context();
    ctx.force_quota = force.unwrap_or(false);
    let snapshots = aggregator::refresh_all(&state.registry, &state.store, &ctx).await?;
    on_snapshots_updated(&app, &snapshots);
    let _ = app.emit("usage-updated", snapshots.clone());
    Ok(snapshots)
}

// ───────────────────────── Settings / lifecycle ─────────────────────────

#[tauri::command]
pub async fn set_api_key(
    provider: ProviderId,
    key: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Only the in-memory map update holds the lock; persistence (a blocking
    // file write) happens after it is released so refreshes aren't stalled.
    let clear = key.trim().is_empty();
    {
        let mut keys = state
            .api_keys
            .lock()
            .map_err(|_| "api key lock poisoned".to_string())?;
        if clear {
            keys.remove(&provider);
        } else {
            keys.insert(provider, key.clone());
        }
    }
    if clear {
        if let Err(err) = clear_persisted_api_key(&app, provider) {
            warn!(
                "failed to clear persisted api key for {}: {err}",
                provider.as_str()
            );
        }
        return Ok(());
    }

    if let Err(err) = persist_api_key(&app, provider, &key) {
        warn!("failed to persist api key for {}: {err}", provider.as_str());
    }
    Ok(())
}

#[tauri::command]
pub async fn clear_api_key(
    provider: ProviderId,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .api_keys
        .lock()
        .map_err(|_| "api key lock poisoned".to_string())?
        .remove(&provider);
    if let Err(err) = clear_persisted_api_key(&app, provider) {
        warn!(
            "failed to clear persisted api key for {}: {err}",
            provider.as_str()
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn get_provider_status(
    provider: ProviderId,
    state: State<'_, AppState>,
) -> Result<ProviderStatus, String> {
    let p = state
        .registry
        .get(provider)
        .ok_or_else(|| format!("Provider {provider:?} not found"))?;
    Ok(p.check_status().await)
}

#[tauri::command]
pub async fn get_auth_state(
    provider: ProviderId,
    state: State<'_, AppState>,
) -> Result<AuthState, String> {
    let p = state
        .registry
        .get(provider)
        .ok_or_else(|| format!("Provider {provider:?} not found"))?;
    Ok(p.compute_auth_state(&state.fetch_context()))
}

#[tauri::command]
pub fn get_log_directory(app: AppHandle) -> Result<String, String> {
    Ok(resolve_log_dir(Some(&app)).to_string_lossy().to_string())
}

#[tauri::command]
pub async fn set_refresh_cadence(
    cadence: RefreshCadence,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    {
        let mut cadence_slot = state
            .cadence
            .lock()
            .map_err(|_| "cadence lock poisoned".to_string())?;
        *cadence_slot = cadence;
    }
    restart_scheduler(&app, &state, cadence);
    Ok(())
}

#[tauri::command]
pub async fn set_per_provider_cadence(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: ProviderId,
    cadence: RefreshCadence,
) -> Result<(), String> {
    {
        let mut cadence_slot = state
            .per_provider_cadence
            .lock()
            .map_err(|_| "cadence lock poisoned".to_string())?;
        cadence_slot.insert(provider, cadence);
    }
    let app_handle = app.clone();
    restart_per_provider_scheduler(&app_handle, &state);
    Ok(())
}

#[tauri::command]
pub async fn get_per_provider_cadence(
    provider: ProviderId,
    state: State<'_, AppState>,
) -> Result<RefreshCadence, String> {
    let per_provider = state
        .per_provider_cadence
        .lock()
        .map_err(|_| "cadence lock poisoned".to_string())?
        .get(&provider)
        .copied();
    match per_provider {
        Some(cadence) => Ok(cadence),
        None => Ok(*state
            .cadence
            .lock()
            .map_err(|_| "cadence lock poisoned".to_string())?),
    }
}

#[tauri::command]
pub async fn get_launch_at_startup(app: AppHandle) -> Result<bool, String> {
    launch_at_startup_enabled(&app)
}

#[tauri::command]
pub async fn set_launch_at_startup(enabled: bool, app: AppHandle) -> Result<bool, String> {
    set_launch_at_startup_enabled(&app, enabled)
}

#[tauri::command]
pub async fn quit_app(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}

// ───────────────────────── Menu bar & notifications ─────────────────────────

/// Async so it runs off the main thread: re-rendering the tray waits on the
/// main thread, which must stay free.
#[tauri::command]
pub async fn set_tray_title_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: TrayTitleMode,
) -> Result<(), String> {
    *state
        .tray_title_mode
        .lock()
        .map_err(|_| "tray title lock poisoned")? = mode;
    crate::post_refresh::rerender_tray_title(&app);
    Ok(())
}

#[tauri::command]
pub fn get_tray_title_mode(state: State<'_, AppState>) -> Result<TrayTitleMode, String> {
    Ok(*state
        .tray_title_mode
        .lock()
        .map_err(|_| "tray title lock poisoned")?)
}

/// Backend notifications (threshold escalations, pace and budget warnings)
/// honour this switch; see `alert_engine`.
#[tauri::command]
pub fn set_notifications_enabled(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    *state
        .notifications_enabled
        .lock()
        .map_err(|_| "notifications lock poisoned")? = enabled;
    Ok(())
}
