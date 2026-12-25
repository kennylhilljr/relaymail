//! API keys, kept in the macOS Keychain. The page can save and delete them and see which there are, but no command
//! hands one back.

use std::collections::{HashMap, HashSet};

use keyring::{Entry, Error, Result};

use crate::policy::Provider;

/// Keychain Access lists the items under this name.
const SERVICE: &str = "com.relaymail.desktop";
const PROVIDERS: [Provider; 4] = [
    Provider::Google,
    Provider::Anthropic,
    Provider::Openai,
    Provider::Ollama,
];

const fn account(provider: Provider) -> &'static str {
    match provider {
        Provider::Google => "ai.google",
        Provider::Anthropic => "ai.anthropic",
        Provider::Openai => "ai.openai",
        Provider::Ollama => "ai.ollama",
    }
}

fn entry(provider: Provider) -> Result<Entry> {
    Entry::new(SERVICE, account(provider))
}

/// The providers that have a key. This doesn't read the keys, because macOS may ask the user before it shows one.
pub fn saved() -> Result<Vec<Provider>> {
    if Entry::store_status().is_err() {
        return Err(Error::NoDefaultStore);
    }
    let own = HashMap::from([("service", SERVICE)]);
    let accounts: HashSet<String> = keyring_core::Entry::search(&own)?
        .iter()
        .filter_map(keyring_core::Entry::get_specifiers)
        .map(|(_, account)| account)
        .collect();
    let has_key = |provider: &Provider| accounts.contains(account(*provider));
    Ok(PROVIDERS.into_iter().filter(has_key).collect())
}

pub fn read(provider: Provider) -> Result<Option<String>> {
    match entry(provider)?.get_password() {
        Err(Error::NoEntry) => Ok(None),
        key => key.map(Some),
    }
}

pub fn save(provider: Provider, key: &str) -> Result<()> {
    entry(provider)?.set_password(key)
}

pub fn remove(provider: Provider) -> Result<()> {
    match entry(provider)?.delete_credential() {
        Err(Error::NoEntry) => Ok(()),
        result => result,
    }
}
