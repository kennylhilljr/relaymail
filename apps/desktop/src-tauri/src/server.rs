//! The way to the RelayMail server on this Mac, which signs in to mail accounts. The page has no network access
//! of its own, and this command reaches nothing else.

use std::{
    fs::{self, File},
    io,
    net::{Ipv4Addr, SocketAddr, TcpStream},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use reqwest::{Client, Method, Url, header, redirect};
use tauri::{
    AppHandle, Manager, State,
    ipc::{InvokeBody, Request, Response},
};

use crate::ai::SavedPolicy;

const PORT: u16 = 7993;
const SERVER: &str = "http://127.0.0.1:7993";

/// The server that came with the app. It ends when the pipe in here closes, which also happens after a crash.
pub struct OwnServer(#[allow(dead_code)] pub Option<Child>);

/// Starts the server that is built into the app and waits until it answers. One that already runs is used as it is.
pub fn start(app: &AppHandle) -> tauri::Result<OwnServer> {
    let folder = app.path().resource_dir()?.join("server");
    let node = folder.join("node");
    if cfg!(dev) || !node.exists() || is_running() {
        return Ok(OwnServer(None));
    }
    let settings = app.path().home_dir()?.join(".relaymail/.env");
    let logs = app.path().app_log_dir()?;
    fs::create_dir_all(&logs)?;
    let mut child = Command::new(node)
        .arg(format!("--env-file-if-exists={}", settings.display()))
        .arg(folder.join("index.mjs"))
        .arg("--with-app")
        .env("RELAYMAIL_API_PORT", PORT.to_string())
        .env("RELAYMAIL_WEB_DIR", folder.join("web"))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(File::create(logs.join("server.log"))?)
        .spawn()?;
    wait_for(&mut child)?;
    Ok(OwnServer(Some(child)))
}

fn is_running() -> bool {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, PORT));
    TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok()
}

/// Gives up when the server has stopped or takes too long. The page then says that it can't be reached.
fn wait_for(child: &mut Child) -> io::Result<()> {
    let end = Instant::now() + Duration::from_secs(10);
    while Instant::now() < end && child.try_wait()?.is_none() && !is_running() {
        thread::sleep(Duration::from_millis(50));
    }
    Ok(())
}

pub struct Server(Client);

impl Server {
    pub fn new() -> reqwest::Result<Self> {
        Client::builder()
            // Mail that stays on this Mac has no business with a proxy.
            .no_proxy()
            .redirect(redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            // A mail server may look for viruses in a large message for minutes before it accepts it.
            .read_timeout(Duration::from_secs(330))
            .build()
            .map(Self)
    }
}

/// Only the API of the server. Its address can't be changed with a clever path.
fn address(path: &str) -> Option<Url> {
    let server = Url::parse(SERVER).ok()?;
    let url = server.join(path).ok()?;
    (url.origin() == server.origin() && url.path().starts_with("/api/")).then_some(url)
}

/// What Claude asks for goes to Anthropic, so none of it passes in Local-Only Mode. The server reads escaped letters
/// like plain ones, and no path that the page uses has any in this place.
fn is_for_claude(url: &Url) -> bool {
    url.path_segments()
        .and_then(|mut parts| parts.nth(1))
        .is_some_and(|part| part == "claude" || part.contains('%'))
}

/// Passes a request on and returns the body of the answer. The body holds errors too, so the status isn't needed.
#[tauri::command]
pub async fn server_request(
    server: State<'_, Server>,
    policy: State<'_, SavedPolicy>,
    request: Request<'_>,
) -> Result<Response, String> {
    let field = |name: &str| request.headers().get(name)?.to_str().ok();
    let url = field("path")
        .and_then(address)
        .ok_or("This is no address of the RelayMail server.")?;
    if policy.is_local_only() && is_for_claude(&url) {
        return Err("Local-Only Mode is on.".into());
    }
    let method: Method = field("method")
        .and_then(|name| name.parse().ok())
        .ok_or("This request has no method.")?;
    let mut outgoing = server
        .0
        .request(method, url)
        // The server only listens to its own page.
        .header(header::ORIGIN, SERVER);
    if let InvokeBody::Raw(body) = request.body()
        && !body.is_empty()
    {
        outgoing = outgoing
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.clone());
    }
    let answer = async { outgoing.send().await?.bytes().await }
        .await
        .map_err(|_| "The RelayMail server can't be reached.")?;
    Ok(Response::new(answer.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reaches_nothing_but_the_api() {
        let url = address("/api/accounts/imap-1/sync").unwrap();
        assert_eq!(
            url.as_str(),
            "http://127.0.0.1:7993/api/accounts/imap-1/sync"
        );
        for path in [
            "/",
            "/apiary",
            "/api/../index.html",
            "//example.com/api/status",
            "@example.com/api/status",
            "http://example.com/api/status",
            "http://127.0.0.1:11434/api/tags",
            "file:///api/status",
        ] {
            assert!(address(path).is_none(), "{path}");
        }
    }

    #[test]
    fn knows_what_is_for_claude() {
        let check = |path: &str| is_for_claude(&address(path).unwrap());
        for path in [
            "/api/claude/next",
            "/api/claude/answer",
            "/api/x/../claude/next",
            "/api/%63laude/next",
        ] {
            assert!(check(path), "{path}");
        }
        assert!(!check("/api/accounts/claude/sync"));
        assert!(!check("/api/status"));
    }
}
