mod ai;
mod files;
mod http;
mod keychain;
mod menu;
mod policy;
mod quick_compose;
mod server;
mod tray;
mod window;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_window_state::StateFlags;

const MAIN_WINDOW: &str = "main";

/// Something a menu or the global shortcut asks the UI to do. Matches `HostCommand` in packages/platform.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum HostCommand {
    Compose,
    Settings,
}

pub(crate) fn show_main_window(app: &AppHandle) {
    window::keep();
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Brings the window forward and hands the command to the UI.
pub(crate) fn send_to_ui(app: &AppHandle, command: HostCommand) {
    show_main_window(app);
    let _ = app.emit("host-command", command);
}

#[tauri::command]
fn set_unread_count(app: AppHandle, count: u32) -> Result<(), tauri::Error> {
    tray::set_unread(&app, count)?;
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        window.set_badge_count((count > 0).then_some(count.into()))?;
    }
    Ok(())
}

/// Starts RelayMail and blocks until it quits.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(
            // Without this, quitting while the window is hidden would hide it on the next launch too.
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .plugin(quick_compose::plugin())
        .invoke_handler(tauri::generate_handler![
            set_unread_count,
            files::save_file,
            server::server_request,
            quick_compose::set_quick_compose_shortcut,
            ai::ai_policy,
            ai::set_ai_policy,
            ai::ai_keys,
            ai::save_ai_key,
            ai::remove_ai_key,
            ai::send_ai_request,
            http::stop_ai_request
        ])
        .setup(|app| {
            app.manage(server::Server::new()?);
            // Before the window opens, or the page would find no accounts and show the demo.
            // Without its server the app still opens, and the settings say that it can't be reached.
            app.manage(server::start(app.handle()).unwrap_or(server::OwnServer(None)));
            app.manage(http::Http::new()?);
            let config = app.path().app_config_dir()?;
            app.manage(ai::SavedPolicy::open(config.join("ai-policy.json")));
            menu::install(app.handle())?;
            tray::install(app.handle())?;
            window::open(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Closing the window keeps the app in the menu bar, so scheduled mail still goes out.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                window::hide(window);
            }
            WindowEvent::Resized(_) => window::finish_hiding(window),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("failed to start RelayMail")
        .run(|app, event| {
            if let RunEvent::Reopen { .. } = event {
                show_main_window(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    /// Scripts on the page can only ask Rust, or they could get around Local-Only Mode. Pictures are the exception:
    /// mail shows those from the web once the user allows it.
    #[test]
    fn the_page_loads_nothing_from_the_network_but_pictures() {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = &config["app"]["security"]["csp"];
        assert_eq!(csp["default-src"], "'self'");
        assert_eq!(csp["script-src"], "'self'");
        assert_eq!(csp["connect-src"], "ipc: http://ipc.localhost");
        assert_eq!(csp["img-src"], "'self' data: blob: https:");
        assert_eq!(csp["worker-src"], "'self'");
        assert_eq!(csp["object-src"], "'none'");
        assert_eq!(csp["form-action"], "'none'");
    }
}
