use std::{fs,path::{Path,PathBuf,Component},io::Read};
use serde_json::{json,Value};
use base64::Engine;
use sha2::{Digest,Sha256};
fn invalid()->String{crate::i18n::text("themes.invalid",&[])}
fn linked(metadata:&fs::Metadata)->bool {
 #[cfg(windows)] {use std::os::windows::fs::MetadataExt;metadata.file_attributes()&0x400!=0}
 #[cfg(not(windows))] {metadata.file_type().is_symlink()}
}
fn normalized_hash(bytes:&[u8])->Option<String>{let text=std::str::from_utf8(bytes).ok()?;Some(format!("{:x}",Sha256::digest(text.replace("\r\n","\n").as_bytes())))}
fn upgrade_factory(path:&Path,source:&str,previous_hashes:&[&str])->Result<(),String>{
 let metadata=fs::symlink_metadata(path).map_err(|e|e.to_string())?;
 if linked(&metadata)||!metadata.is_file()||metadata.len()>1024*1024{return Ok(());}
 let previous=bounded_read(path,1024*1024)?;if !normalized_hash(&previous).is_some_and(|hash|previous_hashes.contains(&hash.as_str())){return Ok(());}
 static NEXT:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);
 let temp=path.with_file_name(format!(".kkb-theme-{}-{}.tmp",std::process::id(),NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed)));
 let mut created=false;let result=(||{
  use std::io::Write;let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;created=true;
  file.write_all(source.as_bytes()).map_err(|e|e.to_string())?;file.sync_all().map_err(|e|e.to_string())?;drop(file);
  // A same-directory rename replaces the directory entry, never a symlink's target.
  // Recheck after preparing the replacement so an intervening personal edit wins.
  let metadata=fs::symlink_metadata(path).map_err(|e|e.to_string())?;
  if linked(&metadata)||!metadata.is_file()||metadata.len()>1024*1024||bounded_read(path,1024*1024)?!=previous{return Ok(());}
  fs::rename(&temp,path).map_err(|e|e.to_string())?;Ok(())
 })();
 if created{let _=fs::remove_file(&temp);}result
}
fn seed_font_asset(root:&Path,relative:&str,bytes:&[u8])->Result<(),String>{
 // Only built-in relative paths call this function. Never seed through a linked subdirectory.
 let mut parent=root.to_path_buf();
 for component in Path::new(relative).parent().ok_or_else(invalid)?.components(){
  if !matches!(component,Component::Normal(_)){return Err(invalid());}parent.push(component);
  match fs::create_dir(&parent){Ok(())=>{},Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{},Err(e)=>return Err(e.to_string())}
  let metadata=fs::symlink_metadata(&parent).map_err(|e|e.to_string())?;
  if linked(&metadata)||!metadata.is_dir(){return Ok(());}
 }
 let path=root.join(relative);
 if fs::symlink_metadata(&path).is_ok(){return Ok(());}
 static NEXT:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);
 let temp=parent.join(format!(".kkb-font-{}-{}.tmp",std::process::id(),NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed)));
 let mut created=false;let result=(||{
  use std::io::Write;let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;created=true;
  file.write_all(bytes).map_err(|e|e.to_string())?;file.sync_all().map_err(|e|e.to_string())?;drop(file);
  // Publish a complete file without replacing an entry another window/user just created.
  match fs::hard_link(&temp,&path){Ok(())=>Ok(()),Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>Ok(()),Err(e)=>Err(e.to_string())}
 })();
 if created{let _=fs::remove_file(&temp);}result
}
fn seed(root:&Path)->Result<(),String>{
 fs::create_dir_all(root).map_err(|e|e.to_string())?;
 for (name,source,previous_hashes) in [
  ("default-fonts.css",include_str!("../../src/themes/default-fonts.css"),&[][..]),
  ("paper.css",include_str!("../../src/themes/paper.css"),&["773c29d5639a6a1923ffdaf1cda6159c0678658819b2407cde20190eeba596ab"][..]),
  ("paper-dark.css",include_str!("../../src/themes/paper-dark.css"),&[][..]),
  ("lightmind.css",include_str!("../../src/themes/lightmind.css"),&["fd2b0617b15bd9b8638bb8e5167c02c66ae4a4bd851edbeb9422ddbf07cbac6a","fd31484e8121d7414105fb5a3d2b5e117ce483ea038a4178d9c600f49142ac00"][..]),
 ]{
  let path=root.join(name);
  if let Ok(metadata)=fs::symlink_metadata(&path){if linked(&metadata)||!metadata.is_file(){continue;}}
  match fs::OpenOptions::new().write(true).create_new(true).open(&path){Ok(mut file)=>{use std::io::Write;file.write_all(source.as_bytes()).map_err(|e|e.to_string())?;},Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{if !previous_hashes.is_empty(){upgrade_factory(&path,source,previous_hashes)?;}},Err(e)=>return Err(e.to_string())}
 }
 for (relative,bytes) in [
  ("fonts/maple-mono-cn/font.css",include_bytes!("../../src/themes/fonts/maple-mono-cn/font.css").as_slice()),
  ("fonts/maple-mono-cn/MapleMono-CN-Regular.woff2",include_bytes!("../../src/themes/fonts/maple-mono-cn/MapleMono-CN-Regular.woff2").as_slice()),
  ("fonts/maple-mono-cn/MapleMono-CN-Bold.woff2",include_bytes!("../../src/themes/fonts/maple-mono-cn/MapleMono-CN-Bold.woff2").as_slice()),
  ("fonts/maple-mono-cn/OFL.txt",include_bytes!("../../src/themes/fonts/maple-mono-cn/OFL.txt").as_slice()),
 ]{seed_font_asset(root,relative,bytes)?;}
 Ok(())
}
fn directory(app:&tauri::AppHandle)->Result<PathBuf,String>{let root=crate::automation::data_dir(app)?.join("themes");seed(&root)?;Ok(root)}
fn bounded_read(path:&Path,limit:u64)->Result<Vec<u8>,String>{let mut bytes=Vec::new();fs::File::open(path).map_err(|e|e.to_string())?.take(limit+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;if bytes.len() as u64>limit{return Err(crate::i18n::text("themes.tooLarge",&[]));}Ok(bytes)}
fn read_asset(root:&Path,relative:&str)->Result<Value,String>{
 let path=Path::new(relative);if relative.contains(['\\',':','\0'])||!path.components().all(|c|matches!(c,Component::Normal(_))){return Err(invalid());}
 let base=fs::canonicalize(root).map_err(|e|e.to_string())?;let path=root.join(path);if !path.exists(){return Ok(Value::Null);}
 let path=fs::canonicalize(path).map_err(|e|e.to_string())?;if !path.starts_with(&base)||!path.is_file(){return Err(invalid());}
 let ext=path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase();let bytes=bounded_read(&path,if ext=="css"{1024*1024}else{8*1024*1024})?;
 if ext=="css"{return Ok(json!({"kind":"css","content":String::from_utf8(bytes).map_err(|_|invalid())?}));}
 let mime=match ext.as_str(){"woff2"=>"font/woff2","woff"=>"font/woff","ttf"=>"font/ttf","otf"=>"font/otf","png"=>"image/png","jpg"|"jpeg"=>"image/jpeg","gif"=>"image/gif","webp"=>"image/webp",_=>return Err(crate::i18n::text("themes.unsupported",&[]))};
 Ok(json!({"kind":"asset","content":format!("data:{mime};base64,{}",base64::engine::general_purpose::STANDARD.encode(bytes))}))
}
fn catalog(root:&Path)->Result<Vec<Value>,String>{
 let mut entries=Vec::new();for entry in fs::read_dir(root).map_err(|e|e.to_string())?{let entry=entry.map_err(|e|e.to_string())?;let path=entry.path();if path.is_symlink(){continue;}let folder=path.is_dir();let css=if folder{path.join("theme.css")}else{path.clone()};let name=entry.file_name().to_string_lossy().to_string();
  if !css.is_file()||css.extension().and_then(|v|v.to_str())!=Some("css")||name.ends_with(".user.css")||!folder&&name=="default-fonts.css"{continue;}
  let id=if folder{format!("{name}/theme.css")}else{name.clone()};let metadata=if folder{path.join("theme.json")}else{path.with_extension("json")};
  let meta:Value=if metadata.is_file()&&!metadata.is_symlink(){serde_json::from_slice(&bounded_read(&metadata,64*1024)?).map_err(|_|invalid())?}else{Value::Null};
  let default_name=match id.as_str(){"paper.css"=>crate::i18n::text("themes.paper",&[]),"paper-dark.css"=>crate::i18n::text("themes.paperDark",&[]),"lightmind.css"=>crate::i18n::text("themes.lightmind",&[]),_=>name.trim_end_matches(".css").to_owned()};
  let mode=meta["mode"].as_str().filter(|v|["light","dark"].contains(v)).or(match id.as_str(){"paper.css"|"lightmind.css"=>Some("light"),"paper-dark.css"=>Some("dark"),_=>None});
  entries.push(json!({"id":id,"name":meta["name"].as_str().unwrap_or(&default_name),"mode":mode}));
 }entries.sort_by_key(|t|t["id"].as_str().unwrap_or("").to_owned());Ok(entries)
}
#[tauri::command]
pub async fn theme_catalog(app:tauri::AppHandle)->Result<Value,String>{let root=directory(&app)?;Ok(json!({"directory":crate::desktop::display_path(&root),"themes":catalog(&root)?}))}
#[tauri::command]
pub async fn theme_read(app:tauri::AppHandle,path:String)->Result<Value,String>{read_asset(&directory(&app)?,&path)}
#[tauri::command]
pub async fn theme_open_folder(app:tauri::AppHandle,window:tauri::WebviewWindow)->Result<(),String>{crate::desktop::require_main(&window)?;let root=directory(&app)?;crate::desktop::command(if cfg!(windows){"explorer.exe"}else{"xdg-open"}).arg(root).spawn().map_err(|_|crate::i18n::text("themes.folderFailed",&[]))?;Ok(())}

#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn default_font_files_live_in_the_theme_directory_and_preserve_personal_edits(){
  let p=fixture();seed(&p).unwrap();
  assert!(read_asset(&p,"default-fonts.css").unwrap()["content"].as_str().unwrap().contains("--kkb-ui-family"));
  let font=p.join("fonts/maple-mono-cn/MapleMono-CN-Regular.woff2");assert!(fs::metadata(&font).unwrap().len()>1024*1024);
  assert!(p.join("fonts/maple-mono-cn/OFL.txt").is_file());
  assert!(!fs::read_dir(font.parent().unwrap()).unwrap().any(|entry|entry.unwrap().file_name().to_string_lossy().starts_with(".kkb-font-")));
  assert!(!catalog(&p).unwrap().iter().any(|entry|entry["id"]=="default-fonts.css"));
  fs::write(&font,b"personal font").unwrap();fs::write(p.join("default-fonts.css"),"personal settings").unwrap();seed(&p).unwrap();
  assert_eq!(fs::read(&font).unwrap(),b"personal font");assert_eq!(fs::read_to_string(p.join("default-fonts.css")).unwrap(),"personal settings");fs::remove_dir_all(p).unwrap();
 }
 #[test] fn font_seeding_does_not_modify_an_existing_hardlink_or_a_conflicting_folder_entry(){
  let p=fixture();let outside=p.join("personal.woff2");fs::write(&outside,b"personal").unwrap();let root=p.join("themes");fs::create_dir_all(root.join("fonts/maple-mono-cn")).unwrap();
  fs::hard_link(&outside,root.join("fonts/maple-mono-cn/MapleMono-CN-Regular.woff2")).unwrap();seed(&root).unwrap();assert_eq!(fs::read(&outside).unwrap(),b"personal");
  let blocked=p.join("blocked");fs::create_dir(&blocked).unwrap();fs::write(blocked.join("fonts"),b"personal file").unwrap();seed(&blocked).unwrap();assert_eq!(fs::read(blocked.join("fonts")).unwrap(),b"personal file");fs::remove_dir_all(p).unwrap();
 }
 fn fixture()->std::path::PathBuf {static NEXT:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);let p=std::env::temp_dir().join(format!("kkb-theme-{}-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos(),NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed)));std::fs::create_dir_all(&p).unwrap();p}
 #[test] fn css_and_bundled_themes_have_optional_metadata_and_user_overrides_are_not_themes(){
  let p=fixture();std::fs::write(p.join("simple.css"),":root{}").unwrap();std::fs::write(p.join("base.user.css"),"").unwrap();std::fs::create_dir(p.join("forest")).unwrap();std::fs::write(p.join("forest/theme.css"),"").unwrap();std::fs::write(p.join("forest/theme.json"),r#"{"name":"Forest","mode":"dark"}"#).unwrap();
  let entries=catalog(&p).unwrap();assert_eq!(entries.len(),2);assert!(entries.iter().any(|t|t["id"]=="forest/theme.css"&&t["name"]=="Forest"&&t["mode"]=="dark"));std::fs::remove_dir_all(p).unwrap();
 }
 #[test] fn theme_reads_are_confined_to_the_theme_directory_and_supported_file_types(){
  let p=fixture();std::fs::write(p.join("theme.css"),"p { color:red }").unwrap();std::fs::write(p.join("font.woff2"),b"font").unwrap();std::fs::write(p.join("private.json"),"secret").unwrap();
  assert_eq!(read_asset(&p,"theme.css").unwrap()["kind"],"css");assert!(read_asset(&p,"font.woff2").unwrap()["content"].as_str().unwrap().starts_with("data:font/woff2;base64,"));
  for path in ["../outside.css","/absolute.css","C:/outside.css","private.json"]{assert!(read_asset(&p,path).is_err(),"{path}");}std::fs::remove_dir_all(p).unwrap();
 }
 #[test] fn installing_examples_preserves_user_edited_files(){let p=fixture();seed(&p).unwrap();std::fs::write(p.join("paper.css"),"custom").unwrap();seed(&p).unwrap();assert_eq!(std::fs::read_to_string(p.join("paper.css")).unwrap(),"custom");std::fs::remove_dir_all(p).unwrap();}
 fn previous_factory(name:&str)->String {
  let (source,marker,previous)=match name {
   "paper.css"=>(include_str!("../../src/themes/paper.css"),"--md-mono-family:"," --md-mono-family:\"Cascadia Code\",Consolas,monospace;"),
   "lightmind.css"=>(include_str!("../../src/themes/lightmind.css"),"--font-mono:","  --font-mono:\"JetBrains Mono\",\"JetBrainsMono NF\",\"Fira Code\",\"Cascadia Code\",\"SF Mono\",Consolas,\"Courier New\",\"LXGW WenKai\",\"LXGW WenKai Screen\",\"霞鹜文楷\",\"Noto Serif CJK SC\",\"PingFang SC\",monospace;"),
   _=>panic!("unknown fixture"),
  };
  let source=source.replace("\r\n","\n");
  let source=if name=="lightmind.css"{source.replace("  --kkb-ui-family:var(--font-body);\n","").replace("  --md-heading-family:var(--font-heading);\n","").replace("font-family:var(--kkb-ui-family)","font-family:var(--font-body)").replace("font-family:var(--md-font-family)","font-family:var(--font-body)").replace("font-family:var(--md-heading-family)","font-family:var(--font-heading)").replace("font-family:var(--md-mono-family)","font-family:var(--font-mono)")}else{source};
  let line=source.lines().find(|line|line.trim_start().starts_with(marker)).unwrap();source.replace(line,previous).replace(" * Warm paper, forest green, local body fonts and the shared Maple Mono code font."," * Warm paper, forest green and the original local font fallback chains.")
 }
 #[test] fn untouched_factory_themes_upgrade_but_any_personal_change_is_preserved(){
  use sha2::{Digest,Sha256};let p=fixture();
  for (name,hash,current) in [
   ("paper.css","773c29d5639a6a1923ffdaf1cda6159c0678658819b2407cde20190eeba596ab",include_str!("../../src/themes/paper.css")),
   ("lightmind.css","fd2b0617b15bd9b8638bb8e5167c02c66ae4a4bd851edbeb9422ddbf07cbac6a",include_str!("../../src/themes/lightmind.css")),
  ] {
   let previous=previous_factory(name);assert_eq!(format!("{:x}",Sha256::digest(previous.as_bytes())),hash);
   assert_ne!(previous,current.replace("\r\n","\n"),"factory font must have changed");
   for old in [previous.clone(),previous.replace("\n","\r\n")] {
    fs::write(p.join(name),old).unwrap();seed(&p).unwrap();assert_eq!(fs::read_to_string(p.join(name)).unwrap(),current);
   }
   let personal=format!("{previous}\n/* personal change */\n");fs::write(p.join(name),&personal).unwrap();seed(&p).unwrap();assert_eq!(fs::read_to_string(p.join(name)).unwrap(),personal);
  }fs::remove_dir_all(p).unwrap();
 }
 #[test] fn untouched_maple_factory_uses_theme_roles_without_overwriting_customized_copies(){
  let p=fixture();let previous=previous_factory("lightmind.css");let line=previous.lines().find(|line|line.trim_start().starts_with("--font-mono:")).unwrap();
  let previous=previous.replace(line,"  --font-mono:var(--kkb-mono-family);").replace(" * Warm paper, forest green and the original local font fallback chains."," * Warm paper, forest green, local body fonts and the shared Maple Mono code font.");
  assert_eq!(normalized_hash(previous.as_bytes()).as_deref(),Some("fd31484e8121d7414105fb5a3d2b5e117ce483ea038a4178d9c600f49142ac00"));
  fs::write(p.join("lightmind.css"),&previous).unwrap();seed(&p).unwrap();assert_eq!(fs::read_to_string(p.join("lightmind.css")).unwrap(),include_str!("../../src/themes/lightmind.css"));
  let personal=format!("{previous}\n/* personal */\n");fs::write(p.join("lightmind.css"),&personal).unwrap();seed(&p).unwrap();assert_eq!(fs::read_to_string(p.join("lightmind.css")).unwrap(),personal);fs::remove_dir_all(p).unwrap();
 }
 #[test] fn factory_upgrade_replaces_only_the_theme_entry_and_preserves_external_hardlinks(){
  let p=fixture();let root=p.join("themes");fs::create_dir(&root).unwrap();let outside=p.join("outside.css");let old=previous_factory("paper.css");fs::write(&outside,&old).unwrap();fs::hard_link(&outside,root.join("paper.css")).unwrap();
  seed(&root).unwrap();assert_eq!(fs::read_to_string(&outside).unwrap(),old);assert_eq!(fs::read_to_string(root.join("paper.css")).unwrap(),include_str!("../../src/themes/paper.css"));assert!(!fs::read_dir(&root).unwrap().any(|entry|entry.unwrap().file_name().to_string_lossy().starts_with(".kkb-theme-")));fs::remove_dir_all(p).unwrap();
 }
 #[test] fn existing_theme_directories_are_never_written_through(){let p=fixture();let nested=p.join("paper.css");fs::create_dir(&nested).unwrap();fs::write(nested.join("personal.css"),"personal").unwrap();seed(&p).unwrap();assert_eq!(fs::read_to_string(nested.join("personal.css")).unwrap(),"personal");fs::remove_dir_all(p).unwrap();}
 #[test] fn lightmind_is_installed_as_a_light_theme_without_replacing_personal_changes(){
  let p=fixture();seed(&p).unwrap();let entries=catalog(&p).unwrap();
  assert!(entries.iter().any(|t|t["id"]=="lightmind.css"&&t["mode"]=="light"));
  assert_eq!(read_asset(&p,"lightmind.css").unwrap()["kind"],"css");
  std::fs::write(p.join("lightmind.css"),"personal LightMind").unwrap();seed(&p).unwrap();
  assert_eq!(std::fs::read_to_string(p.join("lightmind.css")).unwrap(),"personal LightMind");std::fs::remove_dir_all(p).unwrap();
 }
}
