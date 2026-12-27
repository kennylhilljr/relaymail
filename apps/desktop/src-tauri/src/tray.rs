use tauri::{AppHandle, menu::MenuBuilder, tray::TrayIconBuilder};

const TRAY: &str = "main";

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text("compose", "New Message")
        .text("show", "Open RelayMail")
        .separator()
        .text("quit", "Quit RelayMail")
        .build()?;
    TrayIconBuilder::with_id(TRAY)
        .icon_templated(tauri::include_image!("icons/tray.png"))
        .tooltip("RelayMail")
        .menu(&menu)
        .build(app)?;
    Ok(())
}

/// Shows the unread count beside the icon, or nothing when the inbox is read.
pub fn set_unread(app: &AppHandle, count: u32) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY) else {
        return Ok(());
    };
    let title = match count {
        0 => String::new(),
        1..=999 => count.to_string(),
        _ => "999+".into(),
    };
    tray.set_title(Some(title))
}
