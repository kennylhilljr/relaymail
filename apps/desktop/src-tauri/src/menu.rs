use tauri::{
    AppHandle,
    menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder},
};

use crate::{HostCommand, send_to_ui, show_main_window};

/// Builds the macOS menu bar. The tray menu reuses the same item ids, so one handler serves both.
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let settings = MenuItemBuilder::with_id("settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let compose = MenuItemBuilder::with_id("compose", "New Message")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;

    let relaymail = SubmenuBuilder::new(app, "RelayMail")
        .about(None)
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&compose)
        .separator()
        .close_window()
        .build()?;
    // Without an Edit menu, Cmd+C and Cmd+V do nothing in the web view.
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View").fullscreen().build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .build()?;

    app.set_menu(
        MenuBuilder::new(app)
            .items(&[&relaymail, &file, &edit, &view, &window])
            .build()?,
    )?;
    app.on_menu_event(|app, event| match event.id().as_ref() {
        "compose" => send_to_ui(app, HostCommand::Compose),
        "settings" => send_to_ui(app, HostCommand::Settings),
        "show" => show_main_window(app),
        "quit" => app.exit(0),
        _ => {}
    });
    Ok(())
}
