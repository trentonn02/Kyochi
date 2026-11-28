// Kyouchi desktop shell. The app itself is the web build in ../dist; this adds a
// file-based copy of the learning progress in the user's AppData folder.
//
// IndexedDB inside WebView2 stays the live store. After every change the frontend
// sends a full export here (debounced) and we write it atomically to
//   %APPDATA%\app.kyouchi.desktop\progress.json   (previous copy: progress.prev.json)
// On start, if IndexedDB is empty (new install, cleared WebView data), the
// frontend restores from this file.

use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const FILE: &str = "progress.json";
const PREV: &str = "progress.prev.json";

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

/// Write the progress export atomically (temp file + rename), keeping the previous copy.
#[tauri::command]
fn save_progress(app: AppHandle, json: String) -> Result<(), String> {
  // refuse anything that isn't a Kyouchi export, so a bug can't overwrite the file with junk
  let v: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
  if v.get("app").and_then(|a| a.as_str()) != Some("kyouchi") {
    return Err("not a Kyouchi export".into());
  }
  let dir = data_dir(&app)?;
  let path = dir.join(FILE);
  let tmp = dir.join("progress.json.tmp");
  fs::write(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
  if path.exists() {
    let _ = fs::copy(&path, dir.join(PREV));
  }
  fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
  Ok(())
}

/// The saved export, or null when there is none (or it's unreadable, in which case try the previous copy).
#[tauri::command]
fn load_progress(app: AppHandle) -> Result<Option<String>, String> {
  let dir = data_dir(&app)?;
  for name in [FILE, PREV] {
    if let Ok(s) = fs::read_to_string(dir.join(name)) {
      if serde_json::from_str::<serde_json::Value>(&s).is_ok() {
        return Ok(Some(s));
      }
    }
  }
  Ok(None)
}

#[tauri::command]
fn progress_path(app: AppHandle) -> Result<String, String> {
  Ok(data_dir(&app)?.join(FILE).to_string_lossy().into_owned())
}

/// Open the data folder in Explorer.
#[tauri::command]
fn open_data_folder(app: AppHandle) -> Result<(), String> {
  let dir = data_dir(&app)?;
  #[cfg(target_os = "windows")]
  std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e| e.to_string())?;
  #[cfg(target_os = "macos")]
  std::process::Command::new("open").arg(&dir).spawn().map_err(|e| e.to_string())?;
  #[cfg(target_os = "linux")]
  std::process::Command::new("xdg-open").arg(&dir).spawn().map_err(|e| e.to_string())?;
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // in-app updates: signed releases from GitHub (see plugins.updater in tauri.conf.json)
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![save_progress, load_progress, progress_path, open_data_folder])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
