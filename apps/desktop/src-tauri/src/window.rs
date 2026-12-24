use tauri::{
    AppHandle, Url,
    webview::{NewWindowResponse, WebviewWindowBuilder},
};
use tauri_plugin_opener::OpenerExt;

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
