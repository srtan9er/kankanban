//! Native windows use the exact same Chinese text catalog as TypeScript.
use serde_json::Value;
use std::sync::OnceLock;

static CATALOG: OnceLock<Value> = OnceLock::new();

pub fn text(key: &str, values: &[(&str, String)]) -> String {
    let catalog = CATALOG.get_or_init(|| {
        let mut catalog:Value=serde_json::from_str(include_str!("../../src/i18n/zh-CN.json")).unwrap_or_else(|error|panic!("{error}"));
        for (id,provider) in crate::extensions::PROVIDERS {
            catalog[format!("extension/{id}")]=serde_json::from_str(provider.texts).unwrap_or_else(|error|panic!("{error}"));
        }
        catalog
    });
    crate::i18n_core::format(catalog,key,values)
}
