//! Which AI requests may leave this Mac. The web has the same rules in packages/ai-core/src/host.ts, and the tests
//! of both read packages/ai-core/fixtures/host-policy.json, so a new rule starts with a case in there.

use std::net::{Ipv4Addr, Ipv6Addr};

use reqwest::{Method, StatusCode, Url};
use serde::{Deserialize, Serialize};

use crate::http::Failure;

/// Matches `AiProviderId` in packages/platform.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Google,
    Anthropic,
    Openai,
    Ollama,
}

/// Matches `AiHostPolicy` in packages/platform.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostPolicy {
    pub local_only: bool,
    pub ollama_base_url: String,
}

impl Default for HostPolicy {
    fn default() -> Self {
        Self {
            local_only: false,
            ollama_base_url: "http://localhost:11434".into(),
        }
    }
}

/// True for this Mac and for addresses that exist only on the user's own network, including Tailscale's
/// 100.64.0.0/10.
pub fn is_private(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    if let Ok(address) = host.parse::<Ipv4Addr>() {
        let [first, second, ..] = address.octets();
        let is_shared = first == 100 && (64..128).contains(&second);
        return address.is_loopback() || address.is_private() || is_shared;
    }
    if host.starts_with('[') {
        return host
            .trim_matches(['[', ']'])
            .parse::<Ipv6Addr>()
            .is_ok_and(|address| address.is_loopback() || address.is_unique_local());
    }
    // Names without a dot, and endings that are reserved for private networks.
    !host.contains('.')
        || [".localhost", ".local", ".internal", ".home.arpa"]
            .iter()
            .any(|ending| host.ends_with(ending))
}

/// Ollama sends these to its own servers, whatever is installed: "glm-5:cloud", "gpt-oss:120b-cloud".
pub fn is_cloud_name(model: &str) -> bool {
    model.rsplit_once(':').is_some_and(|(_, tag)| {
        let tag = tag.trim_end().to_ascii_lowercase();
        !tag.contains('/') && (tag == "cloud" || tag.ends_with("-cloud"))
    })
}

/// Decides from the address alone. In Local-Only Mode the caller also has to ask Ollama where a model runs, and give
/// the answer to `check_shown`.
pub fn check_address(
    provider: Provider,
    method: &Method,
    url: &Url,
    policy: &HostPolicy,
) -> Result<(), Failure> {
    if method != Method::GET && method != Method::POST {
        return Err(Failure::NotAllowed);
    }
    if policy.local_only && provider != Provider::Ollama {
        return Err(Failure::LocalOnly);
    }
    if !is_known_call(provider, method == Method::GET, url, policy) {
        return Err(Failure::NotAllowed);
    }
    if policy.local_only && !is_private(url) {
        return Err(Failure::LocalOnly);
    }
    Ok(())
}

/// The only calls RelayMail makes. A page that got hold of this host can't use a key for anything else.
fn is_known_call(provider: Provider, is_get: bool, url: &Url, policy: &HostPolicy) -> bool {
    let address = url.origin().ascii_serialization() + url.path();
    match (provider, is_get) {
        (Provider::Google, true) => {
            address == "https://generativelanguage.googleapis.com/v1beta/models"
        }
        (Provider::Google, false) => address
            .strip_prefix("https://generativelanguage.googleapis.com/v1beta/models/")
            .and_then(|rest| rest.strip_suffix(":streamGenerateContent"))
            .is_some_and(is_model_name),
        (Provider::Anthropic, true) => address == "https://api.anthropic.com/v1/models",
        (Provider::Anthropic, false) => address == "https://api.anthropic.com/v1/messages",
        (Provider::Openai, true) => address == "https://api.openai.com/v1/models",
        (Provider::Openai, false) => address == "https://api.openai.com/v1/responses",
        (Provider::Ollama, _) => {
            let paths: &[&str] = if is_get {
                &["/api/tags", "/api/version"]
            } else {
                &["/api/show", "/api/pull", "/api/chat", "/api/embed"]
            };
            paths.iter().any(|path| {
                Url::parse(&format!("{}{path}", policy.ollama_base_url))
                    .is_ok_and(|known| known == *url)
            })
        }
    }
}

fn is_model_name(text: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|char| char.is_ascii_alphanumeric() || matches!(char, '_' | '.' | '-'))
}

/// Ollama can pass mail on to another server. This reads what it says about a model, and only a clear answer counts.
pub fn check_shown(status: StatusCode, answer: &[u8]) -> Result<(), Failure> {
    #[derive(Deserialize)]
    struct Shown {
        remote_host: Option<String>,
    }
    // The request itself will report that the model is missing.
    if status == StatusCode::NOT_FOUND {
        return Ok(());
    }
    if !status.is_success() {
        return Err(Failure::LocalOnly);
    }
    match serde_json::from_slice(answer) {
        Ok(Shown { remote_host }) if remote_host.as_deref().unwrap_or_default().is_empty() => {
            Ok(())
        }
        _ => Err(Failure::LocalOnly),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    struct Cases {
        hosts: Vec<HostCase>,
        models: Vec<ModelCase>,
        shown: Vec<ShownCase>,
        requests: Vec<RequestCase>,
    }

    #[derive(Deserialize)]
    struct HostCase {
        url: String,
        private: bool,
    }

    #[derive(Deserialize)]
    struct ModelCase {
        name: String,
        cloud: bool,
    }

    #[derive(Deserialize)]
    struct ShownCase {
        status: u16,
        body: String,
        expect: String,
    }

    #[derive(Deserialize)]
    struct RequestCase {
        provider: Provider,
        method: String,
        url: String,
        #[serde(flatten)]
        policy: HostPolicy,
        expect: String,
    }

    fn cases() -> Cases {
        serde_json::from_str(include_str!(
            "../../../../packages/ai-core/fixtures/host-policy.json"
        ))
        .unwrap()
    }

    #[test]
    fn knows_the_own_network() {
        for HostCase { url, private } in cases().hosts {
            assert_eq!(is_private(&Url::parse(&url).unwrap()), private, "{url}");
        }
    }

    #[test]
    fn knows_the_models_that_run_at_ollama() {
        for ModelCase { name, cloud } in cases().models {
            assert_eq!(is_cloud_name(&name), cloud, "{name}");
        }
    }

    fn word_for(result: Result<(), Failure>) -> serde_json::Value {
        result.map_or_else(
            |failure| serde_json::to_value(failure).unwrap(),
            |()| "ok".into(),
        )
    }

    #[test]
    fn reads_what_ollama_says_about_a_model() {
        for case in cases().shown {
            let status = StatusCode::from_u16(case.status).unwrap();
            let result = check_shown(status, case.body.as_bytes());
            assert_eq!(word_for(result), case.expect, "{status} {}", case.body);
        }
    }

    #[test]
    fn sends_what_the_policy_allows_and_nothing_else() {
        for case in cases().requests {
            let method = case.method.parse().unwrap();
            let url = Url::parse(&case.url).unwrap();
            let result = check_address(case.provider, &method, &url, &case.policy);
            assert_eq!(
                word_for(result),
                case.expect,
                "{method} {url} with {:?}",
                case.policy
            );
        }
    }
}
