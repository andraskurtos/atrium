use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::Manager;

/// OS keychain service name; the sole item stored is the rotating refresh token.
const KEYCHAIN_SERVICE: &str = "atrium";
const KEYCHAIN_ACCOUNT: &str = "refresh-token";
const ENV_SERVER_URL: &str = "ATRIUM_SERVER_URL";
const DEFAULT_SERVER_URL: &str = "http://127.0.0.1:5000";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerConfig {
    server_url: String,
}

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|err| err.to_string())
}

#[tauri::command]
fn keychain_get_refresh_token() -> Result<Option<String>, String> {
    let entry = keyring_entry()?;
    match entry.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn keychain_set_refresh_token(token: String) -> Result<(), String> {
    let entry = keyring_entry()?;
    entry.set_password(&token).map_err(|err| err.to_string())
}

#[tauri::command]
fn keychain_delete_refresh_token() -> Result<(), String> {
    let entry = keyring_entry()?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

fn config_file_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("config.json"))
}

fn server_url_from_file(app: &tauri::AppHandle) -> Option<String> {
    let path = config_file_path(app)?;
    let raw = fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    value
        .get("serverUrl")
        .and_then(|entry| entry.as_str())
        .map(str::trim)
        .filter(|url| is_http_url(url))
        .map(str::to_string)
}

fn is_http_url(url: &str) -> bool {
    url.starts_with("http://") || url.starts_with("https://")
}

fn resolve_server_url(app: &tauri::AppHandle) -> String {
    if let Ok(from_env) = std::env::var(ENV_SERVER_URL) {
        let trimmed = from_env.trim().trim_end_matches('/');
        if is_http_url(trimmed) {
            return trimmed.to_string();
        }
    }
    if let Some(from_file) = server_url_from_file(app) {
        return from_file.trim_end_matches('/').to_string();
    }
    DEFAULT_SERVER_URL.to_string()
}

/// Returns the configured self-hosted Atrium server base URL
/// (env `ATRIUM_SERVER_URL`, then `config.json`, then localhost default).
#[tauri::command]
fn get_server_config(app: tauri::AppHandle) -> ServerConfig {
    ServerConfig {
        server_url: resolve_server_url(&app),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            keychain_get_refresh_token,
            keychain_set_refresh_token,
            keychain_delete_refresh_token,
            get_server_config
        ])
        .run(tauri::generate_context!())
        .expect("error while running Atrium");
}
