pub mod ops;
use serde_json::{json,Value};
use std::path::{Path,PathBuf};
use super::Provider;

pub const PROVIDER:Provider=Provider{configure,execute,status,texts:include_str!("../../../src/extensions/git/zh-CN.json")};
fn configure(value:&Value,default:&Path)->Result<Value,String>{
 let root=ops::validate_config(value,default)?;
 Ok(json!({"root":crate::desktop::display_path(&root)}))
}
fn root(value:&Value)->Result<PathBuf,String>{
 value["root"].as_str().map(PathBuf::from).ok_or_else(||crate::i18n::text("extensions.invalidConfig",&[]))
}
fn execute(config:&Value,method:&str,args:&Value)->Result<Value,String>{ops::execute_desktop(&root(config)?,method,args)}
fn status(config:&Value)->Value{config.clone()}
