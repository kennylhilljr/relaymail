//! Streams the answers of AI providers to the page.

use std::{
    collections::HashMap,
    sync::{Mutex, PoisonError},
    time::Duration,
};

use reqwest::{Client, Request, redirect};
use serde::Serialize;
use tauri::{
    AppHandle, Manager, State,
    async_runtime::{self, JoinHandle},
    ipc::{Channel, InvokeResponseBody},
};

/// Why a request wasn't sent or didn't finish. Matches `HostErrorCode` in packages/platform.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    LocalOnly,
    NotAllowed,
    NoKey,
    Unreachable,
}

/// What the page hears about a request. The pieces of the answer come in between, as raw bytes.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Event {
    Head {
        status: u16,
        headers: HashMap<&'static str, String>,
    },
    Failed(Failure),
    Done,
}

pub type Events = Channel<InvokeResponseBody>;

fn emit(events: &Events, event: &Event) {
    if let Ok(json) = serde_json::to_string(event) {
        let _ = events.send(InvokeResponseBody::Json(json));
    }
}

/// The headers of an answer that mean something to the page.
const HEADERS: [&str; 2] = ["retry-after", "retry-after-ms"];

pub struct Http {
    /// Goes through the proxy that is set up in macOS.
    outside: Client,
    /// For this Mac and the user's own network. Mail that has to stay there can't go through a proxy.
    inside: Client,
    running: Mutex<HashMap<u32, JoinHandle<()>>>,
}

impl Http {
    pub fn new() -> reqwest::Result<Self> {
        let client = || {
            Client::builder()
                .user_agent(concat!("RelayMail/", env!("CARGO_PKG_VERSION")))
                // A redirect could take a key or mail to a server that nobody has checked.
                .redirect(redirect::Policy::none())
                .connect_timeout(Duration::from_secs(10))
                // A large local model can take minutes to load before its first word.
                .read_timeout(Duration::from_secs(600))
        };
        Ok(Self {
            outside: client().build()?,
            inside: client().no_proxy().build()?,
            running: Mutex::default(),
        })
    }

    pub fn client(&self, is_inside: bool) -> &Client {
        if is_inside {
            &self.inside
        } else {
            &self.outside
        }
    }

    fn forget(&self, id: u32) -> Option<JoinHandle<()>> {
        self.running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&id)
    }
}

/// Sends a request and passes the answer on while it comes in.
pub async fn relay(client: &Client, request: Request, events: &Events) -> Result<(), Failure> {
    let unreachable = |_| Failure::Unreachable;
    let mut response = client.execute(request).await.map_err(unreachable)?;
    let value = |name| response.headers().get(name)?.to_str().ok();
    let headers = HEADERS
        .into_iter()
        .filter_map(|name| Some((name, value(name)?.to_owned())))
        .collect();
    let status = response.status().as_u16();
    emit(events, &Event::Head { status, headers });
    while let Some(piece) = response.chunk().await.map_err(unreachable)? {
        let _ = events.send(InvokeResponseBody::Raw(piece.to_vec()));
    }
    Ok(())
}

/// Lets a request run in the background, so that `stop_ai_request` can end it at any point.
pub fn start<Work>(app: &AppHandle, id: u32, events: Events, work: Work)
where
    Work: Future<Output = Result<(), Failure>> + Send + 'static,
{
    let http = app.state::<Http>();
    // The task needs this lock before it takes itself off the list, so it is always on it first.
    let mut running = http.running.lock().unwrap_or_else(PoisonError::into_inner);
    let host = app.clone();
    let task = async_runtime::spawn(async move {
        let end = match work.await {
            Ok(()) => Event::Done,
            Err(failure) => Event::Failed(failure),
        };
        emit(&events, &end);
        host.state::<Http>().forget(id);
    });
    running.insert(id, task);
}

/// Drops the connection. A local model stops writing when that happens.
#[tauri::command]
pub fn stop_ai_request(http: State<'_, Http>, id: u32) {
    if let Some(task) = http.forget(id) {
        task.abort();
    }
}
