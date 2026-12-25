use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

use objc2_app_kit::NSWindow;
use tauri::{
    AppHandle, Url, Window,
    webview::{NewWindowResponse, WebviewWindowBuilder},
};
use tauri_plugin_opener::OpenerExt;

/// True while the window leaves full screen in order to hide.
static IS_HIDING: AtomicBool = AtomicBool::new(false);

/// Opens the main window. The rest of its settings are in tauri.conf.json, but these two rules can only be set
/// here: a link never replaces the app, and whatever asks for a new window opens in the browser.
pub fn open(app: &AppHandle) -> tauri::Result<()> {
    let handle = app.clone();
    WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
        .on_navigation(is_own_page)
        .on_new_window(move |url, _features| {
            if matches!(url.scheme(), "https" | "http" | "mailto") {
                let _ = handle.opener().open_url(url, None::<&str>);
            }
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

/// Hides the window. From full screen that would leave a black screen behind, so the window gets out of there first.
pub fn hide(window: &Window) {
    let is_full_screen = window.is_fullscreen().unwrap_or(false);
    IS_HIDING.store(is_full_screen, Relaxed);
    if !is_full_screen {
        let _ = window.hide();
    } else if let Ok(handle) = window.ns_window() {
        // SAFETY: This is the NSWindow behind `window`, and window events come in on the main thread.
        let native = unsafe { &*handle.cast::<NSWindow>() };
        // After Tauri's `set_fullscreen`, `is_fullscreen` would say false before the window is really out.
        native.toggleFullScreen(None);
    }
}

/// Goes on with hiding when the window is out of full screen. The last thing that happens there is a new size.
pub fn finish_hiding(window: &Window) {
    if IS_HIDING.load(Relaxed) && !window.is_fullscreen().unwrap_or(true) {
        IS_HIDING.store(false, Relaxed);
        let _ = window.hide();
    }
}

/// For when somebody asks for the window before it is gone.
pub fn keep() {
    IS_HIDING.store(false, Relaxed);
}

/// The app itself, and the documents without an address that mail is shown in.
fn is_own_page(url: &Url) -> bool {
    matches!(url.scheme(), "tauri" | "about") || (cfg!(dev) && url.host_str() == Some("localhost"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_never_replaces_the_app() {
        let allowed = |url: &str| is_own_page(&url.parse().unwrap());
        assert!(allowed("tauri://localhost/index.html"));
        assert!(allowed("about:srcdoc"));
        assert!(!allowed("https://example.com/"));
        assert!(!allowed("data:text/html,hello"));
        assert!(!allowed("file:///etc/passwd"));
    }
}
