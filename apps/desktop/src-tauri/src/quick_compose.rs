use tauri::{AppHandle, Wry, plugin::TauriPlugin};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::{HostCommand, send_to_ui};

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                send_to_ui(app, HostCommand::Compose);
            }
        })
        .build()
}

/// Replaces the system-wide compose shortcut. `None` turns it off.
#[tauri::command]
pub fn set_quick_compose_shortcut(app: AppHandle, shortcut: Option<String>) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    match shortcut {
        Some(keys) => shortcuts.register(keys.as_str()).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}
