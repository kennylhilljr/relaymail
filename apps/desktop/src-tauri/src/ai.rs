//! AI requests of the page, which has no network access of its own. Local-Only Mode is checked here once more, below
//! the UI, and the keys never go back to the page.

use std::{
    collections::HashMap,
    fs,
    io::ErrorKind,
    path::PathBuf,
    sync::{Mutex, MutexGuard, PoisonError},
};

use reqwest::{Client, Method, RequestBuilder, StatusCode, Url, header};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, async_runtime};

use crate::{
    http::{self, Events, Failure, Http},
    keychain,
    policy::{self, HostPolicy, Provider},
};

/// The headers of a request that are passed on. Matches `PASSED_HEADERS` in packages/ai-core/src/host.ts.
const PASSED_HEADERS: [&str; 4] = [
    "content-type",
    "accept",
    "anthropic-version",
    "anthropic-beta",
];

fn address(policy: &HostPolicy) -> Option<Url> {
    Url::parse(&policy.ollama_base_url)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https"))
}

/// The policy and the file that keeps it.
pub struct SavedPolicy {
    file: PathBuf,
    current: Mutex<HostPolicy>,
}

impl SavedPolicy {
    pub fn open(file: PathBuf) -> Self {
        let current = match fs::read_to_string(&file) {
            Err(error) if error.kind() == ErrorKind::NotFound => HostPolicy::default(),
            text => text
                .ok()
                .and_then(|text| serde_json::from_str(&text).ok())
                .filter(|policy| address(policy).is_some())
                // Nobody knows what it said, so the strict setting counts.
                .unwrap_or(HostPolicy {
                    local_only: true,
                    ..HostPolicy::default()
                }),
        };
        Self {
            file,
            current: Mutex::new(current),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HostPolicy> {
        self.current.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Matches `Partial<AiHostPolicy>` in packages/platform.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyPatch {
    local_only: Option<bool>,
    ollama_base_url: Option<String>,
}

#[tauri::command]
pub fn ai_policy(saved: State<'_, SavedPolicy>) -> HostPolicy {
    saved.lock().clone()
}

#[tauri::command(async)]
pub fn set_ai_policy(
    saved: State<'_, SavedPolicy>,
    patch: PolicyPatch,
) -> Result<HostPolicy, String> {
    let mut current = saved.lock();
    let mut next = current.clone();
    if let Some(local_only) = patch.local_only {
        next.local_only = local_only;
    }
    if let Some(ollama_base_url) = patch.ollama_base_url {
        next.ollama_base_url = ollama_base_url;
    }
    let url = address(&next).ok_or("This is no address of a server.")?;
    // A token belongs to the server it was entered for.
    if address(&current).is_none_or(|before| before.origin() != url.origin()) {
        keychain::remove(Provider::Ollama).map_err(refused_by_keychain)?;
    }
    // From now on it counts, even if the file can't be written.
    *current = next.clone();
    let text = serde_json::to_vec(&next).map_err(|error| error.to_string())?;
    if let Some(folder) = saved.file.parent() {
        fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    fs::write(&saved.file, text).map_err(|error| error.to_string())?;
    Ok(next)
}

/// Matches `AiKeys` in packages/platform.
#[derive(Serialize)]
pub struct Keys {
    problem: Option<&'static str>,
    saved: Vec<Provider>,
}

fn refused_by_keychain(error: keyring::Error) -> String {
    format!("The Keychain didn't allow that. {error}")
}

#[tauri::command(async)]
pub fn ai_keys() -> Keys {
    match keychain::saved() {
        Ok(saved) => Keys {
            problem: None,
            saved,
        },
        Err(_) => Keys {
            problem: Some("no-storage"),
            saved: Vec::new(),
        },
    }
}

#[tauri::command(async)]
pub fn save_ai_key(provider: Provider, key: String) -> Result<(), String> {
    keychain::save(provider, &key).map_err(refused_by_keychain)
}

#[tauri::command(async)]
pub fn remove_ai_key(provider: Provider) -> Result<(), String> {
    keychain::remove(provider).map_err(refused_by_keychain)
}

/// Matches what tauri-ai-host.ts sends.
#[derive(Deserialize)]
pub struct PageRequest {
    provider: Provider,
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
}

/// Checks a request, adds the key and sends it. Everything that happens after that arrives through `events`.
#[tauri::command]
pub fn send_ai_request(app: AppHandle, id: u32, request: PageRequest, events: Events) {
    let work = send(app.clone(), request, events.clone());
    http::start(&app, id, events, work);
}

async fn send(app: AppHandle, request: PageRequest, events: Events) -> Result<(), Failure> {
    let provider = request.provider;
    let policy = app.state::<SavedPolicy>().lock().clone();
    let method: Method = request.method.parse().map_err(|_| Failure::NotAllowed)?;
    let url = Url::parse(&request.url).map_err(|_| Failure::NotAllowed)?;
    policy::check_address(provider, &method, &url, &policy)?;

    // macOS may ask the user first, so this can take a while.
    let key = async_runtime::spawn_blocking(move || keychain::read(provider))
        .await
        .ok()
        .and_then(Result::ok)
        .flatten();
    if key.is_none() && provider != Provider::Ollama {
        return Err(Failure::NoKey);
    }
    let http = app.state::<Http>();
    let client = http.client(policy::is_private(&url));
    let body = request.body.unwrap_or_default();
    let carries_mail = url.path().ends_with("/api/chat") || url.path().ends_with("/api/embed");
    if policy.local_only && carries_mail {
        check_model(client, &policy, key.as_deref(), &body).await?;
    }

    let mut outgoing = authorize(client.request(method, url), provider, key.as_deref());
    for name in PASSED_HEADERS {
        if let Some(value) = request.headers.get(name) {
            outgoing = outgoing.header(name, value);
        }
    }
    let outgoing = outgoing
        .body(body)
        .build()
        .map_err(|_| Failure::NotAllowed)?;
    http::relay(client, outgoing, &events).await
}

fn authorize(request: RequestBuilder, provider: Provider, key: Option<&str>) -> RequestBuilder {
    match (provider, key) {
        (_, None) => request,
        (Provider::Google, Some(key)) => request.header("x-goog-api-key", key),
        (Provider::Anthropic, Some(key)) => request.header("x-api-key", key),
        (Provider::Openai | Provider::Ollama, Some(key)) => request.bearer_auth(key),
    }
}

/// Ollama can pass mail on to its own cloud, so in Local-Only Mode it has to say first where the model runs.
async fn check_model(
    client: &Client,
    policy: &HostPolicy,
    key: Option<&str>,
    body: &str,
) -> Result<(), Failure> {
    #[derive(Deserialize, Serialize)]
    struct Named {
        model: String,
    }
    #[derive(Deserialize)]
    struct Shown {
        remote_host: Option<String>,
    }
    let named: Named = serde_json::from_str(body).map_err(|_| Failure::NotAllowed)?;
    if policy::is_cloud_name(&named.model) {
        return Err(Failure::LocalOnly);
    }
    let question = serde_json::to_string(&named).map_err(|_| Failure::NotAllowed)?;
    let request = client
        .post(format!("{}/api/show", policy.ollama_base_url))
        .header(header::CONTENT_TYPE, "application/json")
        .body(question);
    let response = authorize(request, Provider::Ollama, key)
        .send()
        .await
        .map_err(|_| Failure::Unreachable)?;
    // The request itself will report that the model is missing.
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(());
    }
    if !response.status().is_success() {
        return Err(Failure::LocalOnly);
    }
    let answer = response.bytes().await.map_err(|_| Failure::Unreachable)?;
    match serde_json::from_slice(&answer) {
        Ok(Shown { remote_host }) if remote_host.as_deref().unwrap_or_default().is_empty() => {
            Ok(())
        }
        _ => Err(Failure::LocalOnly),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_strict_setting_when_the_file_makes_no_sense() {
        let file = std::env::temp_dir().join(format!("relaymail-policy-{}", std::process::id()));
        let read = |text: &str| {
            fs::write(&file, text).unwrap();
            SavedPolicy::open(file.clone()).lock().clone()
        };
        let own = r#"{"localOnly":false,"ollamaBaseUrl":"http://gpu-box:11434"}"#;
        assert_eq!(read(own).ollama_base_url, "http://gpu-box:11434");
        assert!(!read(own).local_only);
        for text in [
            "",
            "{",
            "{}",
            r#"{"localOnly":false,"ollamaBaseUrl":"box"}"#,
        ] {
            assert!(read(text).local_only, "{text}");
        }
        fs::remove_file(&file).unwrap();
        assert_eq!(*SavedPolicy::open(file).lock(), HostPolicy::default());
    }
}
