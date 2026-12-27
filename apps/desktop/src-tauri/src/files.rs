use std::{
    ffi::OsStr,
    fs::{self, OpenOptions},
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use percent_encoding::percent_decode_str;
use tauri::{
    AppHandle, Manager,
    ipc::{InvokeBody, Request},
};

/// Puts an attachment in the Downloads folder. Its bytes are the body of the call, and its name is a header.
#[tauri::command(async)]
pub fn save_file(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("The file has to be sent as raw bytes.".into());
    };
    let name = request
        .headers()
        .get("file-name")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let name = percent_decode_str(name).decode_utf8_lossy();
    let folder = app.path().download_dir().map_err(|e| e.to_string())?;
    save_new(&folder, &name, data).map_err(|e| e.to_string())?;
    Ok(())
}

/// Never replaces a file. A second "report.pdf" becomes "report 2.pdf", as in the Finder.
fn save_new(folder: &Path, name: &str, data: &[u8]) -> io::Result<PathBuf> {
    let (stem, ending) = safe_name(name);
    let mut path = folder.join(format!("{stem}{ending}"));
    let mut number = 1;
    let mut file = loop {
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                number += 1;
                path = folder.join(format!("{stem} {number}{ending}"));
            }
            opened => break opened?,
        }
    };
    let written = mark_as_downloaded(&path).and_then(|()| file.write_all(data));
    if let Err(error) = written {
        let _ = fs::remove_file(&path);
        return Err(error);
    }
    Ok(path)
}

/// Splits the name where a number can go in. The sender chose it, so only its last part counts, or it could point
/// to another folder. A dot at the start would hide the file, and macOS refuses names of more than 255 bytes.
fn safe_name(name: &str) -> (String, String) {
    let name = Path::new(name)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy();
    let name = Path::new(name.trim_start_matches('.'));
    let part = |text: Option<&OsStr>, longest: usize| {
        let text = text.unwrap_or_default().to_string_lossy();
        text[..text.floor_char_boundary(longest)].to_owned()
    };
    let stem = part(name.file_stem(), 200);
    let extension = part(name.extension(), 40);
    (
        if stem.is_empty() {
            "attachment".into()
        } else {
            stem
        },
        if extension.is_empty() {
            extension
        } else {
            format!(".{extension}")
        },
    )
}

/// Makes macOS check the file before it opens it, the same as a download from a browser.
fn mark_as_downloaded(path: &Path) -> io::Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs());
    let value = format!("0081;{now:x};RelayMail;");
    xattr::set(path, "com.apple.quarantine", value.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new_folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("relaymail-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir(&folder).unwrap();
        folder
    }

    #[test]
    fn keeps_the_file_that_was_there() {
        let folder = new_folder("keep");
        let first = save_new(&folder, "report.pdf", b"first").unwrap();
        let second = save_new(&folder, "report.pdf", b"second").unwrap();
        assert_eq!(first, folder.join("report.pdf"));
        assert_eq!(second, folder.join("report 2.pdf"));
        assert_eq!(fs::read(first).unwrap(), b"first");
        assert_eq!(fs::read(second).unwrap(), b"second");
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn stays_in_the_folder_whatever_the_sender_called_it() {
        let folder = new_folder("stay");
        for name in ["../../escape.sh", "/etc/escape.sh", "..", "", "a/../b.txt"] {
            let path = save_new(&folder, name, b"x").unwrap();
            assert_eq!(path.parent(), Some(folder.as_path()), "{name}");
        }
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn saves_what_macos_would_hide_or_refuse_under_another_name() {
        let folder = new_folder("names");
        let save = |name: &str| {
            let path = save_new(&folder, name, b"x").unwrap();
            path.file_name().unwrap().to_str().unwrap().to_owned()
        };
        assert_eq!(save(".zshrc"), "zshrc");
        assert_eq!(save("..."), "attachment");
        let long = format!("{}.pdf", "ü".repeat(200));
        assert_eq!(save(&long), format!("{}.pdf", "ü".repeat(100)));
        assert_eq!(save(&long), format!("{} 2.pdf", "ü".repeat(100)));
        save(&"x.".repeat(300));
        save(&format!("x.{}", "y".repeat(300)));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn macos_checks_the_file_before_opening_it() {
        let folder = new_folder("check");
        let path = save_new(&folder, "tool.command", b"#!/bin/sh").unwrap();
        let mark = xattr::get(path, "com.apple.quarantine").unwrap().unwrap();
        assert!(String::from_utf8_lossy(&mark).contains(";RelayMail;"));
        fs::remove_dir_all(folder).unwrap();
    }
}
