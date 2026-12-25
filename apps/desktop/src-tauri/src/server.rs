//! The way to the RelayMail server on this Mac, which signs in to mail accounts. The page has no network access
//! of its own, and this command reaches nothing else.

use std::time::Duration;

use reqwest::{Client, Method, Url, header, redirect};
use tauri::{
    State,
    ipc::{InvokeBody, Request, Response},
};

const SERVER: &str = "http://127.0.0.1:7993";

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

/// Passes a request on and returns the body of the answer. The body holds errors too, so the status isn't needed.
#[tauri::command]
pub async fn server_request(
    server: State<'_, Server>,
    request: Request<'_>,
) -> Result<Response, String> {
    let field = |name: &str| request.headers().get(name)?.to_str().ok();
    let url = field("path")
        .and_then(address)
        .ok_or("This is no address of the RelayMail server.")?;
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
}
