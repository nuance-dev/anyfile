//! Newer versions. Nothing here runs by itself: the app looks only when somebody asks it to, and takes only what was signed with the key in tauri.conf.json.
use crate::Desk;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// A store brings new versions itself.
pub fn from_store() -> bool {
    #[cfg(target_os = "macos")] { crate::mac::boxed() }
    #[cfg(target_os = "windows")] { std::env::current_exe().is_ok_and(|p| p.components().any(|c| c.as_os_str().eq_ignore_ascii_case("WindowsApps"))) }
    #[cfg(target_os = "linux")] { std::env::var_os("SNAP").is_some() || std::env::var_os("FLATPAK_ID").is_some() }
}
/// Can this copy replace itself? One from a package manager, or a loose program, is better replaced the way it came.
fn own() -> bool {
    #[cfg(target_os = "macos")] { true }
    #[cfg(target_os = "windows")] { std::env::current_exe().is_ok_and(|p| p.with_file_name("uninstall.exe").exists()) }
    #[cfg(target_os = "linux")] { std::env::var_os("APPIMAGE").is_some() }
}
/// Every system has one entry in the list, whatever the package.
fn system() -> String { format!("{}-{}", if cfg!(target_os = "macos") { "darwin" } else { std::env::consts::OS }, std::env::consts::ARCH) }
async fn newest(app: &AppHandle) -> Result<Option<Update>, String> {
    let look = app.updater_builder().target(system()).timeout(std::time::Duration::from_secs(20)).build().map_err(|e| e.to_string())?;
    look.check().await.map_err(|e| { eprintln!("update: {e:?}"); e.to_string() })
}

/// What this copy is: its version, the day it was built, and who replaces it.
#[tauri::command(async)]
pub fn about(app: AppHandle) -> (String, u64, &'static str) { (app.package_info().version.to_string(), env!("BUILT").parse().unwrap_or(0), if from_store() { "store" } else if own() { "own" } else { "page" }) }

/// The newer version, if there is one.
#[tauri::command]
pub async fn look(app: AppHandle) -> Result<Option<String>, String> { if from_store() { return Ok(None); } Ok(newest(&app).await?.map(|u| u.version)) }

#[derive(Default)]
pub struct Renewal { busy: AtomicBool, part: AtomicU8 }
/// How much has arrived, in hundredths.
#[tauri::command(async)]
pub fn arrived(state: State<Renewal>) -> u8 { state.part.load(Ordering::Relaxed) }

/// Fetches the newer version, checks its signature and puts it in place. On Windows the installer then closes the app and starts it again.
#[tauri::command]
pub async fn renew(app: AppHandle, state: State<'_, Renewal>, desk: State<'_, Desk>) -> Result<(), String> {
    if from_store() || !own() { return Err("page".into()); }
    if desk.unsaved() { return Err("unsaved".into()); }
    if state.busy.swap(true, Ordering::AcqRel) { return Err("busy".into()); }
    state.part.store(0, Ordering::Relaxed);
    let done = async {
        let Some(new) = newest(&app).await? else { return Err("none".into()) }; let mut got = 0;
        let bytes = new.download(|n, all| { got += n as u64; if let Some(all) = all.filter(|a| *a > 0) { state.part.store((got * 100 / all).min(100) as u8, Ordering::Relaxed); } }, || {}).await.map_err(|e| e.to_string())?;
        // it took a while: something may have been changed since
        if desk.unsaved() { return Err("unsaved".to_string()); }
        new.install(bytes).map_err(|e| e.to_string())
    }.await;
    state.busy.store(false, Ordering::Release); done
}

/// Starts the new version, unless a window still holds changes.
#[tauri::command(async)]
pub fn again(app: AppHandle, desk: State<Desk>) -> bool { if desk.unsaved() { return false; } app.restart() }

/// The page to fetch it from by hand.
#[tauri::command(async)]
pub fn page() { let _ = open::that_detached("https://github.com/nuance-dev/muestro/releases/latest"); }
