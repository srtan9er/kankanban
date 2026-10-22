//! Compiled-in native providers. Register here; the task scheduler contains no business dispatch.
use serde_json::Value;
use std::path::Path;
pub mod git;

#[derive(Clone,Copy)]
pub struct Provider {
 pub configure:fn(&Value,&Path)->Result<Value,String>,
 pub execute:fn(&Value,&str,&Value)->Result<Value,String>,
 pub status:fn(&Value)->Value,
 pub texts:&'static str,
}
pub const PROVIDERS:&[(&str,Provider)]=&[("git",git::PROVIDER)];
pub fn provider(id:&str)->Option<Provider>{PROVIDERS.iter().find(|(key,_)|*key==id).map(|(_,provider)|*provider)}

#[cfg(test)]
mod tests {
 use super::*;
 fn configure(value:&Value,_:&Path)->Result<Value,String>{Ok(value.clone())}
 fn execute(config:&Value,method:&str,_:&Value)->Result<Value,String>{Ok(serde_json::json!({"count":config["count"],"method":method}))}
 #[test] fn provider_contract_accepts_non_repository_state(){
  let provider=Provider{configure,execute,status:Value::clone,texts:"{}"};
  let config=(provider.configure)(&serde_json::json!({"count":3}),Path::new("workspace")).unwrap();
  assert_eq!((provider.execute)(&config,"read",&Value::Null).unwrap()["count"],3);
  assert_eq!((provider.status)(&config)["count"],3);
 }
}
