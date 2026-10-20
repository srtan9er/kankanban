//! Isolated desktop-test profile. No automation write commands are exposed.
use std::{fs,path::{Path,PathBuf},io::Read};
use serde_json::{json,Value};
use tauri::Manager;
const CAPABILITY:&str="KKB_DESKTOP_AUTOMATION_PROTOCOL_1";
fn invalid()->String{crate::i18n::text("automation.profileInvalid",&[])}
fn validate(path:&Path)->Result<PathBuf,String>{
 if !path.is_absolute(){return Err(invalid());}
 let root=path.canonicalize().map_err(|_|invalid())?;
 let mut bytes=Vec::new();fs::File::open(root.join("automation-profile.json")).map_err(|_|invalid())?.take(4097).read_to_end(&mut bytes).map_err(|_|invalid())?;
 if bytes.len()>4096{return Err(invalid());}
 let marker:Value=serde_json::from_slice(&bytes).map_err(|_|invalid())?;
 if marker["kind"]!="kkb-desktop-test"||marker["version"]!=1{return Err(invalid());}
 Ok(root)
}
pub fn profile()->Result<Option<PathBuf>,String>{std::env::var_os("KKB_AUTOMATION_PROFILE").map(|p|{std::hint::black_box(CAPABILITY);validate(Path::new(&p))}).transpose()}
pub fn data_dir(app:&tauri::AppHandle)->Result<PathBuf,String>{
 match profile()?{Some(root)=>Ok(root.join("app-data")),None=>app.path().app_data_dir().map_err(|e|e.to_string())}
}
pub fn check_workspace(path:&Path)->Result<(),String>{
 if let Some(profile)=profile()?{validate_workspace(&profile,path)?;}Ok(())
}
fn validate_workspace(profile:&Path,path:&Path)->Result<(),String>{
 let actual=path.canonicalize().map_err(|_|invalid())?;
 if !actual.starts_with(profile.join("workspaces"))&&actual!=profile.join("app-data").join("workspace"){return Err(invalid());}Ok(())
}
#[tauri::command]
pub async fn automation_window_info(app:tauri::AppHandle,window:tauri::WebviewWindow)->Result<Value,String>{
 let profile=profile()?.ok_or_else(||crate::i18n::text("automation.disabled",&[]))?;
 #[cfg(windows)]
 let handle=format!("{}",window.hwnd().map_err(|e|e.to_string())?.0 as usize);
 #[cfg(not(windows))]
 let handle=String::new();
 Ok(json!({"protocol":1,"capability":CAPABILITY,"profile":crate::desktop::display_path(&profile),"workspace":crate::desktop::display_path(&crate::desktop::root(&app)?),"label":window.label(),"handle":handle,"pid":std::process::id()}))
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn missing_or_unmarked_profiles_are_rejected(){
  assert!(validate(Path::new("relative")).is_err());assert!(validate(&std::env::temp_dir()).is_err());
 }
 #[test]fn only_a_marked_absolute_profile_is_accepted(){
  let root=std::env::temp_dir().join(format!("kkb-profile-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir_all(&root).unwrap();fs::write(root.join("automation-profile.json"),r#"{"kind":"kkb-desktop-test","version":2}"#).unwrap();assert!(validate(&root).is_err());
  fs::write(root.join("automation-profile.json"),r#"{"kind":"kkb-desktop-test","version":1}"#).unwrap();assert_eq!(validate(&root).unwrap(),root.canonicalize().unwrap());fs::remove_dir_all(root).unwrap();
 }
 #[test]fn test_profile_cannot_select_a_real_or_traversed_workspace(){
  let root=std::env::temp_dir().join(format!("kkb-profile-path-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir_all(root.join("workspaces/first")).unwrap();fs::create_dir_all(root.join("app-data/workspace")).unwrap();let canonical=root.canonicalize().unwrap();
  assert!(validate_workspace(&canonical,&root.join("workspaces/first")).is_ok());assert!(validate_workspace(&canonical,&root.join("app-data/workspace")).is_ok());
  assert!(validate_workspace(&canonical,&std::env::temp_dir()).is_err());assert!(validate_workspace(&canonical,&root.join("workspaces/../app-data")).is_err());
  fs::remove_dir_all(root).unwrap();
 }
}
