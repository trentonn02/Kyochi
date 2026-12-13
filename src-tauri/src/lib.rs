// Kyōchi desktop shell. The app itself is the web build in ../dist; this adds a
// file-based copy of the learning progress in the user's AppData folder.
//
// IndexedDB inside WebView2 stays the live store. After every change the frontend
// sends a full export here (debounced) and we write it atomically to
//   %APPDATA%\app.kyouchi.desktop\progress.json   (previous copy: progress.prev.json)
// On start, if IndexedDB is empty (new install, cleared WebView data), the
// frontend restores from this file.

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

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
  // refuse anything that isn't a Kyōchi export, so a bug can't overwrite the file with junk
  let v: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
  if v.get("app").and_then(|a| a.as_str()) != Some("kyouchi") {
    return Err("not a Kyōchi export".into());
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

// ---------- cloud-sync sign-in hand-off ----------
// Google sign-in doesn't work reliably inside the WebView, so the app opens the web version's sign-in page
// in the normal browser. That page posts the Google token back to a one-time listener on 127.0.0.1, which
// checks the random `state` the app generated and passes the token to the frontend ("auth-callback" event).

static AUTH_GEN: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthTokens {
  id_token: String,
  access_token: String,
}

/// Start listening for the sign-in page's callback; returns the port. Stops after 10 minutes,
/// after one valid callback, or when auth_stop / another auth_listen is called.
#[tauri::command]
fn auth_listen(app: AppHandle, state: String) -> Result<u16, String> {
  let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
  let port = listener.local_addr().map_err(|e| e.to_string())?.port();
  listener.set_nonblocking(true).map_err(|e| e.to_string())?;
  let generation = AUTH_GEN.fetch_add(1, Ordering::SeqCst) + 1;
  std::thread::spawn(move || {
    let deadline = Instant::now() + Duration::from_secs(600);
    while Instant::now() < deadline && AUTH_GEN.load(Ordering::SeqCst) == generation {
      match listener.accept() {
        Ok((stream, _)) => {
          if let Some(tokens) = handle_auth_request(stream, &state) {
            let _ = app.emit("auth-callback", tokens);
            if let Some(w) = app.get_webview_window("main") {
              let _ = w.unminimize();
              let _ = w.set_focus();
            }
            break;
          }
        }
        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
        Err(_) => break,
      }
    }
  });
  Ok(port)
}

#[tauri::command]
fn auth_stop() {
  AUTH_GEN.fetch_add(1, Ordering::SeqCst);
}

/// Open the sign-in page in the default browser (only the app's own web pages).
#[tauri::command]
fn open_login_page(app: AppHandle, url: String) -> Result<(), String> {
  let allowed = url.starts_with("https://trentonn02.github.io/Kyochi/?") || url.starts_with("http://localhost:5173/?");
  if !allowed {
    return Err("unexpected sign-in URL".into());
  }
  app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Open the download page of the newest release (for a manual reinstall when an update can't be verified).
#[tauri::command]
fn open_releases_page(app: AppHandle) -> Result<(), String> {
  app
    .opener()
    .open_url("https://github.com/trentonn02/Kyochi/releases/latest", None::<&str>)
    .map_err(|e| e.to_string())
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
  let page = format!(
    "<!doctype html><html lang=\"ja\"><meta charset=\"utf-8\"><title>Kyōchi</title>\
     <body style=\"font-family:sans-serif;background:#f6f2e9;color:#2b2a26;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center\">\
     <div><div style=\"font-size:40px;margin-bottom:12px\">郷知</div>{body}</div></body></html>"
  );
  let _ = write!(
    stream,
    "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{page}",
    page.len()
  );
  let _ = stream.flush();
}

/// Read one HTTP request; on a valid POST /callback return the tokens.
fn handle_auth_request(mut stream: TcpStream, state: &str) -> Option<AuthTokens> {
  let _ = stream.set_nonblocking(false);
  let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
  let mut buf = Vec::new();
  let mut chunk = [0u8; 4096];
  let header_end = loop {
    let n = stream.read(&mut chunk).ok()?;
    if n == 0 {
      return None;
    }
    buf.extend_from_slice(&chunk[..n]);
    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
      break i + 4;
    }
    if buf.len() > 32 * 1024 {
      return None;
    }
  };
  let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
  let mut lines = head.split("\r\n");
  let request_line = lines.next().unwrap_or("");
  let mut parts = request_line.split_whitespace();
  let (method, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
  if method != "POST" || path != "/callback" {
    respond(&mut stream, "404 Not Found", "<p>Not found</p>");
    return None;
  }
  let len: usize = lines
    .filter_map(|l| l.split_once(':'))
    .find(|(k, _)| k.trim().eq_ignore_ascii_case("content-length"))
    .and_then(|(_, v)| v.trim().parse().ok())
    .unwrap_or(0);
  if len > 64 * 1024 {
    return None;
  }
  while buf.len() < header_end + len {
    let n = stream.read(&mut chunk).ok()?;
    if n == 0 {
      break;
    }
    buf.extend_from_slice(&chunk[..n]);
  }
  let body = String::from_utf8_lossy(&buf[header_end..buf.len().min(header_end + len)]).to_string();
  let mut got_state = String::new();
  let mut tokens = AuthTokens { id_token: String::new(), access_token: String::new() };
  for pair in body.split('&') {
    let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
    let v = form_decode(v);
    match k {
      "state" => got_state = v,
      "idToken" => tokens.id_token = v,
      "accessToken" => tokens.access_token = v,
      _ => {}
    }
  }
  if got_state != state || tokens.id_token.is_empty() {
    respond(&mut stream, "400 Bad Request", "<p>This sign-in link has expired. Please start again from the app.<br>このサインインリンクは有効期限が切れています。アプリからもう一度やり直してください。</p>");
    return None;
  }
  respond(
    &mut stream,
    "200 OK",
    "<p style=\"font-size:18px\">サインインしました。このタブを閉じて、Kyōchiアプリに戻ってください。<br>Signed in — you can close this tab and return to Kyōchi.</p>",
  );
  Some(tokens)
}

/// application/x-www-form-urlencoded value → text
fn form_decode(s: &str) -> String {
  let b = s.as_bytes();
  let mut out = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    match b[i] {
      b'+' => out.push(b' '),
      b'%' if i + 2 < b.len() => {
        match u8::from_str_radix(std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("zz"), 16) {
          Ok(v) => {
            out.push(v);
            i += 2;
          }
          Err(_) => out.push(b'%'),
        }
      }
      c => out.push(c),
    }
    i += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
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
    .invoke_handler(tauri::generate_handler![
      save_progress,
      load_progress,
      progress_path,
      open_data_folder,
      auth_listen,
      auth_stop,
      open_login_page,
      open_releases_page
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
