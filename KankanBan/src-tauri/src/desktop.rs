use std::{collections::{BTreeMap, BTreeSet}, fs, path::PathBuf, sync::Mutex, process::Command};
use serde::{Deserialize, Serialize};
use tauri::{Manager, PhysicalPosition, LogicalSize};

#[derive(Clone, Serialize, Deserialize)]
pub struct WindowPrefs { pub x: i32, pub y: i32, pub width: f64, pub height: f64, pub collapsed: bool, pub pinned: bool }
#[derive(Default)]
pub struct DesktopState {
    pub boards: Mutex<BTreeSet<String>>, pub root: Mutex<Option<PathBuf>>, pub prefs: Mutex<BTreeMap<String, WindowPrefs>>,
    pub chains: Mutex<crate::window_chain_runtime::WindowChainRuntime>,
    pub chain_destroy_suppression: Mutex<BTreeSet<String>>,
    pub chain_effects: tokio::sync::Mutex<()>,
    pub snap_distance:Mutex<Option<f64>>,
    pub content_scales:Mutex<BTreeMap<String,f64>>,
}
fn content_scale(app:&tauri::AppHandle,label:&str)->f64{app.state::<DesktopState>().content_scales.lock().ok().and_then(|scales|scales.get(label).copied()).unwrap_or(1.0)}
fn valid_content_scale(scale:f64)->bool{scale.is_finite()&&(0.6..=2.0).contains(&scale)}
fn collapsed_height(scale:f64)->f64{38.0*scale}
fn collapsed_extra(scale:f64)->f64{(layout_metrics().window_resize_square+layout_metrics().window_resize_gap)*scale}
fn display_width(width:f64,collapsed:bool,scale:f64)->f64{width+if collapsed {collapsed_extra(scale)}else{0.0}}
fn base_width(width:f64,collapsed:bool,scale:f64)->f64{(width-if collapsed {collapsed_extra(scale)}else{0.0}).max(0.0)}
fn css_point(x:f64,y:f64,dpi:f64,scale:f64)->(f64,f64){(x/(dpi*scale),y/(dpi*scale))}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LayoutMetrics {
    card_min_width: f64, card_min_height: f64, scrollbar: f64,
    child_padding: f64, child_header_height: f64, column_padding: f64,
    column_gap: f64, note_padding: f64, manager_padding: f64,
    sidebar_width: f64, window_border: f64, window_resize_square:f64, window_resize_gap:f64, board_main_chrome_height: f64,
}
fn layout_metrics() -> &'static LayoutMetrics {
    static METRICS: std::sync::OnceLock<LayoutMetrics> = std::sync::OnceLock::new();
    METRICS.get_or_init(|| serde_json::from_str(include_str!("../../src/core/layout-metrics.json")).expect(&crate::i18n::text("native/desktop.text001", &[])))
}
pub fn note_min_width() -> f64 {
    let m = layout_metrics(); m.card_min_width + m.child_padding + m.scrollbar + 40.0 + m.window_border
}
fn note_min_height() -> f64 {
    let m = layout_metrics(); m.card_min_height + m.child_header_height + 40.0 + 38.0 + 24.0 + m.window_border
}
fn board_min_width(main: bool) -> f64 {
    let m = layout_metrics();
    3.0 * (m.card_min_width + m.column_padding + m.scrollbar) + 2.0 * m.column_gap + m.window_border
        + if main {m.manager_padding + m.sidebar_width} else {m.note_padding}
}
fn minimum_height(app: &tauri::AppHandle, window: &tauri::WebviewWindow) -> f64 {
    let main=window.label()=="main";
    let board=app.state::<DesktopState>().boards.lock().map(|b|b.contains(window.label())).unwrap_or(false);
    let collapsed = app.state::<DesktopState>().prefs.lock().ok().and_then(|p| p.get(window.label()).map(|p|p.collapsed)).unwrap_or(false);
    minimum_window_height(main,collapsed,board)*content_scale(app,window.label())
}
fn minimum_window_height(main: bool, collapsed: bool, board: bool) -> f64 {
    if collapsed {38.0} else if main {if board {layout_metrics().card_min_height+layout_metrics().board_main_chrome_height}else{320.0}}
    else {note_min_height()}
}

fn minimum_width(app: &tauri::AppHandle, window: &tauri::WebviewWindow) -> f64 {
    let board = app.state::<DesktopState>().boards.lock().map(|b| b.contains(window.label())).unwrap_or(false);
    let collapsed=app.state::<DesktopState>().prefs.lock().ok().and_then(|p|p.get(window.label()).map(|p|p.collapsed)).unwrap_or(false);
    let scale=content_scale(app,window.label());display_width((if board { board_min_width(window.label() == "main") } else if window.label() == "main" { 480.0 } else { note_min_width() })*scale,collapsed,scale)
}

#[tauri::command]
pub async fn set_board_view(app: tauri::AppHandle, window: tauri::WebviewWindow, board: bool) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    crate::window_chain_runtime::cancel_active(&app)?;
    {
        let state = app.state::<DesktopState>();
        let mut boards = state.boards.lock().map_err(|e| e.to_string())?;
        if board { boards.insert(window.label().to_owned()); } else { boards.remove(window.label()); }
    }
    let width = minimum_width(&app, &window);
    let height = minimum_height(&app, &window);
    window.set_min_size(Some(LogicalSize::new(width, height))).map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    if (size.width as f64 / scale) < width || (size.height as f64 / scale) < height {
        window.set_size(LogicalSize::new((size.width as f64 / scale).max(width), (size.height as f64 / scale).max(height))).map_err(|e| e.to_string())?;
    }
    save_window(&app, &window);
    crate::window_chain_runtime::reflow(&app,window.label(),true)?;
    Ok(())
    }).await
}

fn app_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> { crate::automation::data_dir(app) }
/// The directory picker is read-only; selection does not change the active workspace.
#[tauri::command]
pub async fn choose_workspace_folder(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    require_main(&window)?;
    use tauri_plugin_dialog::DialogExt;
    let initial = root(&app)?;
    let title = crate::i18n::text("native/desktop.chooseWorkspace", &[]);
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_parent(&window).set_title(title).set_directory(initial)
            .blocking_pick_folder()
            .map(|selected| selected.into_path().map(|path| display_path(&path)).map_err(|error| crate::i18n::text("native/desktop.folderPickerFailed", &[("arg0",error.to_string())])))
            .transpose()
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn select_workspace(app: tauri::AppHandle, window: tauri::WebviewWindow, path: Option<String>, check_only: Option<bool>) -> Result<(), String> {
    require_main(&window)?;
    let base = app_dir(&app)?;
    let path = match path { Some(value) => PathBuf::from(value.trim()), None => { let value=base.join("workspace");fs::create_dir_all(&value).map_err(|e|e.to_string())?;value } };
    if !path.is_absolute() || !path.is_dir() { return Err(crate::i18n::text("native/desktop.text002", &[]).into()); }
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    crate::automation::check_workspace(&path)?;
    if check_only.unwrap_or(false) {return Ok(());}
    let base = app_dir(&app)?;
    let tmp = base.join("workspace-path.tmp");
    fs::write(&tmp, display_path(&path)).map_err(|e| e.to_string())?;
    fs::rename(tmp, base.join("workspace-path.txt")).map_err(|e| e.to_string())
}
pub fn check_path(app: &tauri::AppHandle, raw: &str) -> Result<(), String> {
    let root = root(app)?;
    let path = PathBuf::from(raw);
    let lexical_root = PathBuf::from(display_path(&root));
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) { return Err(crate::i18n::text("native/desktop.text003", &[]).into()); }
    if path != lexical_root.join(".gitignore") && path != lexical_root.join(".gitignore.tmp") && !path.starts_with(lexical_root.join(".kkb")) { return Err(crate::i18n::text("native/desktop.text004", &[]).into()); }
    let mut existing = path.as_path();
    while !existing.exists() { existing = existing.parent().ok_or(crate::i18n::text("native/desktop.text005", &[]))?; }
    if !existing.canonicalize().map_err(|e| e.to_string())?.starts_with(&root) { return Err(crate::i18n::text("native/desktop.text006", &[]).into()); }
    Ok(())
}
pub fn display_path(path: &std::path::Path) -> String {
    let value = path.to_string_lossy();
    let normal = if let Some(unc) = value.strip_prefix(r"\\?\UNC\") { format!(r"\\{unc}") }
        else { value.strip_prefix(r"\\?\").unwrap_or(&value).to_owned() };
    normal.replace('\\', "/")
}
pub fn require_main(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { Err("卡片窗口不能直接写入工作区".into()) } else { Ok(()) }
}
pub fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let state = app.state::<DesktopState>();
    let mut stored = state.root.lock().map_err(|e| e.to_string())?;
    if let Some(root) = stored.as_ref() { return Ok(root.clone()); }
    let base = app_dir(app)?; fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let root = fs::read_to_string(base.join("workspace-path.txt")).ok().map(|s| PathBuf::from(s.trim())).unwrap_or_else(|| base.join("workspace"));
    crate::automation::check_workspace(&root)?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let data = root.join(".kkb");
    fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    let lock = data.join("writer.lock");
    if lock.exists() {
        let owner = fs::read_to_string(lock.join("pid")).unwrap_or_default().trim().parse::<u32>().ok();
        if owner.map(process_alive).unwrap_or(true) { return Err("工作区正在由另一个应用、MCP 或 CLI 使用。请先关闭另一个写者。".into()); }
        let _ = fs::remove_file(lock.join("pid"));
        fs::remove_dir(&lock).map_err(|e| format!("无法清理过期工作区锁：{e}"))?;
    }
    fs::create_dir(&lock).map_err(|e| format!("工作区被占用：{e}"))?;
    if let Err(e) = fs::write(lock.join("pid"), std::process::id().to_string()) { let _ = fs::remove_file(lock.join("pid")); let _ = fs::remove_dir(&lock); return Err(e.to_string()); }
    // Snapshot core files only; never recurse into the backup destination or lease.
    let backups = data.join("backups");
    let backup = backups.join("before-iteration1");
    if data.join("tree.json").exists() && !backup.exists() {
        fs::create_dir_all(&backups).map_err(|e| e.to_string())?;
        let staging = backups.join(format!("staging-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
        if let Err(error) = copy_directory(&data, &staging).and_then(|()| fs::rename(&staging, &backup).map_err(|e| e.to_string())) {
            let _ = fs::remove_file(lock.join("pid")); let _ = fs::remove_dir(&lock);
            return Err(format!("创建升级前备份失败，未打开工作区：{error}"));
        }
    }
    *state.prefs.lock().map_err(|e| e.to_string())? = fs::read(root.join(".kkb/window-prefs.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    *state.chains.lock().map_err(|e|e.to_string())?=crate::window_chain_runtime::load(&root);
    let view:serde_json::Value=fs::read(root.join(".kkb/view-state.json")).ok().and_then(|bytes|serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    *state.snap_distance.lock().map_err(|e|e.to_string())?=Some(crate::snap::saved_distance(view.get("windowSnapDistance").and_then(serde_json::Value::as_f64)));
    *stored = Some(root.clone());
    Ok(root)
}
fn copy_directory(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    if fs::symlink_metadata(from).map_err(|e| e.to_string())?.file_type().is_symlink() { return Err("备份源包含符号链接".into()); }
    fs::create_dir(to).map_err(|e| e.to_string())?;
    for item in fs::read_dir(from).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        if from.file_name().and_then(|name| name.to_str()) == Some(".kkb") && (item.file_name() == "backups" || item.file_name() == "writer.lock" || item.file_name() == "mcp-bridge.json" || item.file_name() == "mcp-bridge.tmp") { continue; }
        let kind = item.file_type().map_err(|e| e.to_string())?;
        if kind.is_symlink() { return Err("备份源包含符号链接".into()); }
        if kind.is_dir() { copy_directory(&item.path(), &to.join(item.file_name()))?; }
        else { fs::copy(item.path(), to.join(item.file_name())).map_err(|e| e.to_string())?; }
    }
    Ok(())
}
#[cfg(windows)]
fn process_alive(pid: u32) -> bool {
    #[link(name="kernel32")] extern "system" { fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut std::ffi::c_void; fn CloseHandle(handle: *mut std::ffi::c_void) -> i32; fn GetLastError() -> u32; }
    unsafe { let handle = OpenProcess(0x1000, 0, pid); if handle.is_null() { GetLastError() != 87 } else { CloseHandle(handle); true } }
}
#[cfg(not(windows))]
fn process_alive(pid: u32) -> bool { std::path::Path::new(&format!("/proc/{pid}")).exists() }

pub fn release(app: &tauri::AppHandle) {
    crate::mcp_bridge::stop(app);
    if let Ok(mut runtime)=app.state::<DesktopState>().chains.lock(){runtime.suspended=true;}
    if let Ok(mut stored) = app.state::<DesktopState>().root.lock() {
        if let Some(root) = stored.take() { let lock = root.join(".kkb/writer.lock"); let _ = fs::remove_file(lock.join("pid")); let _ = fs::remove_dir(lock); }
    }
}
pub fn save_window(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let _=save_windows(app,std::iter::once(window.clone()));
}
pub fn save_windows(app: &tauri::AppHandle, windows: impl IntoIterator<Item=tauri::WebviewWindow>) -> Result<(),String> {
    save_windows_with_pins(app,windows,None)
}
pub fn save_pin_preferences(app: &tauri::AppHandle, pins: &BTreeMap<String,bool>) -> Result<(),String> {
    // Existing geometry can be between follow frames. Pin-only changes must
    // preserve it until the display motion publishes its settled positions.
    let missing={let state=app.state::<DesktopState>();let prefs=state.prefs.lock().map_err(|error|error.to_string())?;
        pins.keys().filter(|label|!prefs.contains_key(*label)).cloned().collect::<BTreeSet<_>>()};
    save_windows_with_pins(app,app.webview_windows().into_iter().filter(|(label,_)|missing.contains(label)).map(|(_,window)|window),Some(pins))
}
fn save_windows_with_pins(app: &tauri::AppHandle, windows: impl IntoIterator<Item=tauri::WebviewWindow>, pins: Option<&BTreeMap<String,bool>>) -> Result<(),String> {
    let state = app.state::<DesktopState>();
    let root = state.root.lock().map_err(|error|error.to_string())?.clone();
    let Some(root) = root else { return Ok(()); };
    let mut prefs=state.prefs.lock().map_err(|error|error.to_string())?;
    for window in windows {
        let position=window.outer_position().map_err(|error|error.to_string())?;
        let size=window.inner_size().map_err(|error|error.to_string())?;
        let scale=window.scale_factor().map_err(|error|error.to_string())?;
        let value=prefs.entry(window.label().to_owned()).or_insert(WindowPrefs{x:position.x,y:position.y,width:size.width as f64/scale,height:size.height as f64/scale,collapsed:false,pinned:false});
        value.x=position.x;value.y=position.y;
        remember_window_size(value,size.width as f64/scale,size.height as f64/scale,content_scale(app,window.label()),scale);
    }
    if let Some(pins)=pins {for (label,pinned) in pins {if let Some(value)=prefs.get_mut(label){value.pinned=*pinned;}}}
    let bytes=serde_json::to_vec_pretty(&*prefs).map_err(|error|error.to_string())?;
    let temporary=root.join(".kkb/window-prefs.tmp");fs::write(&temporary,bytes).and_then(|()|fs::rename(temporary,root.join(".kkb/window-prefs.json"))).map_err(|error|error.to_string())
}
pub fn restore_window(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let _ = window.set_min_size(Some(LogicalSize::new(minimum_width(app,window),minimum_height(app,window))));
    let pref = app.state::<DesktopState>().prefs.lock().ok().and_then(|p| p.get(window.label()).cloned());
    if let Some(p) = pref {
        let _ = window.set_size(LogicalSize::new(display_width(p.width,p.collapsed,content_scale(app,window.label())).max(minimum_width(app, window)), if p.collapsed { collapsed_height(content_scale(app,window.label())) } else { p.height.max(minimum_height(app,window)) }));
        let monitors = window.available_monitors().unwrap_or_default();
        let visible = monitors.iter().any(|m| { let a = m.work_area(); p.x + 80 > a.position.x && p.y + 38 > a.position.y && p.x < a.position.x + a.size.width as i32 && p.y < a.position.y + a.size.height as i32 });
        if visible { let _ = window.set_position(PhysicalPosition::new(p.x, p.y)); }
        let _ = window.set_always_on_top(p.pinned);
    }
}

#[tauri::command]
pub async fn finish_exit(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    if window.label() != "main" { return Err("只有主窗口可以退出应用".into()); }
    crate::window_chain_runtime::suspend(&app)?;
    if let Err(error)=save_windows(&app,app.webview_windows().into_values()) {
        app.state::<DesktopState>().chains.lock().map_err(|error|error.to_string())?.suspended=false;
        return Err(error);
    }
    release(&app); app.exit(0); Ok(())
    }).await
}
#[tauri::command]
pub async fn reload_workspace(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    require_main(&window)?;
    let previous = root(&app)?;
    crate::window_chain_runtime::suspend(&app)?;
    if let Err(error)=save_windows(&app,app.webview_windows().into_values()) {
        app.state::<DesktopState>().chains.lock().map_err(|error|error.to_string())?.suspended=false;
        return Err(error);
    }
    // Destroy mirrors before changing the writer root, so no old card can write into the new workspace.
    for (label, card_window) in app.webview_windows() {
        if label.starts_with("card-") {
            crate::window_chain_runtime::suppress_destroy(&app,&label)?;
            if let Err(error)=card_window.destroy(){
                app.state::<DesktopState>().chain_destroy_suppression.lock().map_err(|error|error.to_string())?.remove(&label);
                app.state::<DesktopState>().chains.lock().map_err(|error|error.to_string())?.suspended=false;
                return Err(error.to_string());
            }
        }
    }
    release(&app);
    if let Err(error) = root(&app) {
        // A locked/unreadable destination must not strand the current session.
        let base = app_dir(&app)?;
        fs::write(base.join("workspace-path.txt"), display_path(&previous)).map_err(|e|e.to_string())?;
        root(&app)?;
        return Err(error);
    }
    app.state::<DesktopState>().boards.lock().map_err(|e|e.to_string())?.clear();
    app.state::<DesktopState>().content_scales.lock().map_err(|e|e.to_string())?.clear();
    window.set_zoom(1.0).map_err(|e|e.to_string())?;
    restore_window(&app, &window);
    Ok(())
    }).await
}

#[tauri::command]
pub async fn window_preferences(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Option<WindowPrefs> {
    app.state::<DesktopState>().prefs.lock().ok().and_then(|p| p.get(window.label()).cloned())
}
fn remember_window_size(value:&mut WindowPrefs,width:f64,height:f64,scale:f64,dpi:f64){
    // OS sizes round to physical pixels. Do not treat a half-pixel rounding
    // difference as a user resize, or folding repeatedly makes the card grow.
    if (width-display_width(value.width,value.collapsed,scale)).abs()>0.51/dpi{value.width=base_width(width,value.collapsed,scale);}
    if !value.collapsed {value.height=height;}
}
fn resized_height(height:f64,min:f64,max:f64,collapsed:bool,scale:f64)->f64{if collapsed {collapsed_height(scale)}else{height.clamp(min,max)}}
#[tauri::command]
pub async fn set_window_scale(app:tauri::AppHandle,window:tauri::WebviewWindow,scale:f64)->Result<(),String>{
    if !valid_content_scale(scale){return Err(crate::i18n::text("windowControls.invalidFontScale",&[]));}
    crate::window_chain_runtime::with_window_effects(&app,||{
        let old=content_scale(&app,window.label());if old==scale{return window.set_zoom(scale).map_err(|e|e.to_string());}
        crate::window_chain_runtime::cancel_active(&app)?;
        window.set_zoom(scale).map_err(|e|e.to_string())?;
        app.state::<DesktopState>().content_scales.lock().map_err(|e|e.to_string())?.insert(window.label().to_owned(),scale);
        let result=(||{
            let dpi=window.scale_factor().map_err(|e|e.to_string())?;let size=window.inner_size().map_err(|e|e.to_string())?;
            let min_w=minimum_width(&app,&window);let min_h=minimum_height(&app,&window);
            let preference=app.state::<DesktopState>().prefs.lock().map_err(|e|e.to_string())?.get(window.label()).cloned();
            let collapsed=preference.as_ref().is_some_and(|p|p.collapsed);
            window.set_min_size(Some(LogicalSize::new(min_w,min_h))).map_err(|e|e.to_string())?;
            let height=if collapsed {collapsed_height(scale)}else{(size.height as f64/dpi).max(min_h)};
            let measured=base_width(size.width as f64/dpi,collapsed,old);
            let base=preference.filter(|p|(size.width as f64/dpi-display_width(p.width,collapsed,old)).abs()<=0.51/dpi).map(|p|p.width).unwrap_or(measured);
            let width=display_width(base,collapsed,scale).max(min_w);
            if (width-size.width as f64/dpi).abs()>0.1||(height-size.height as f64/dpi).abs()>0.1{
                window.set_size(LogicalSize::new(width,height)).map_err(|e|e.to_string())?;
                crate::window_chain_runtime::reflow(&app,window.label(),true)?;
                save_windows(&app,std::iter::once(window.clone()))?;
            }
            Ok(())
        })();
        if result.is_err(){app.state::<DesktopState>().content_scales.lock().map_err(|e|e.to_string())?.insert(window.label().to_owned(),old);let _=window.set_zoom(old);let _=window.set_min_size(Some(LogicalSize::new(minimum_width(&app,&window),minimum_height(&app,&window))));}
        result
    }).await
}
#[tauri::command]
pub async fn set_note_mode(app: tauri::AppHandle, window: tauri::WebviewWindow, collapsed: Option<bool>, pinned: Option<bool>) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,||set_note_mode_inner(&app,&window,collapsed,pinned)).await
}
pub(crate) fn set_note_mode_inner(app: &tauri::AppHandle, window: &tauri::WebviewWindow, collapsed: Option<bool>, pinned: Option<bool>) -> Result<(), String> {
    if collapsed.is_some(){crate::window_chain_runtime::cancel_active(app)?;}
    if collapsed.is_some() || !crate::window_chain_runtime::display_active(app)?{save_windows(app,std::iter::once(window.clone()))?;}
    let preference = { let state = app.state::<DesktopState>(); let mut prefs = state.prefs.lock().map_err(|e| e.to_string())?;
        let p = prefs.get_mut(window.label()).ok_or("窗口状态不存在")?;
        if let Some(value) = collapsed { p.collapsed = value; } p.clone() };
    window.set_min_size(Some(LogicalSize::new(minimum_width(&app,&window),minimum_height(&app,&window)))).map_err(|e|e.to_string())?;
    window.set_size(LogicalSize::new(display_width(preference.width,preference.collapsed,content_scale(app,window.label())).max(minimum_width(&app, &window)), if preference.collapsed { collapsed_height(content_scale(app,window.label())) } else { preference.height.max(minimum_height(&app,&window)) })).map_err(|e| e.to_string())?;
    window.set_always_on_top(preference.pinned).map_err(|e| e.to_string())?;
    if let Some(pinned)=pinned {crate::window_chain_runtime::set_pinned(app,window.label(),pinned)?;}
    if collapsed.is_some(){crate::window_chain_runtime::reflow(&app,window.label(),true)?;save_windows(app,std::iter::once(window.clone()))?;}Ok(())
}
#[tauri::command]
pub async fn set_window_snap_distance(app:tauri::AppHandle,window:tauri::WebviewWindow,distance:f64)->Result<(),String>{
    require_main(&window)?;
    if !crate::snap::valid_distance(distance){return Err(crate::i18n::text("windowSnap.invalid",&[]));}
    crate::window_chain_runtime::with_window_effects(&app,||{crate::window_chain_runtime::cancel_active(&app)?;*app.state::<DesktopState>().snap_distance.lock().map_err(|e|e.to_string())?=Some(distance);Ok(())}).await
}
#[tauri::command]
pub async fn move_note(app: tauri::AppHandle, window: tauri::WebviewWindow, x: f64, y: f64, finish: bool) -> Result<serde_json::Value, String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    if let Some(hints)=crate::window_chain_runtime::move_active(&app,&window,x,y,finish)? {return Ok(hints);}
    let hint = crate::snap::move_and_snap(&app, &window, x, y, finish)?;
    if finish { save_window(&app, &window); } Ok(hint)
    }).await
}
#[tauri::command]
pub async fn begin_window_drag(app: tauri::AppHandle, window: tauri::WebviewWindow, fixed: bool) -> Result<(),String> {
    crate::window_chain_runtime::with_window_effects(&app,||crate::window_chain_runtime::begin(&app,window.label(),fixed)).await
}
#[tauri::command]
pub async fn cancel_window_drag(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(),String> {
    crate::window_chain_runtime::with_window_effects(&app,||crate::window_chain_runtime::cancel(&app,window.label())).await
}
#[tauri::command]
pub async fn raise_window_chain(app:tauri::AppHandle,window:tauri::WebviewWindow)->Result<(),String>{
    crate::window_chain_runtime::with_window_effects(&app,||{
        let chains=app.state::<DesktopState>().chains.lock().map_err(|error|error.to_string())?.visible_chains();
        crate::window_chain_zorder::raise_group(&app,&chains,window.label(),true)
    }).await
}
#[tauri::command]
pub async fn minimize_note(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(),String> {
    crate::window_chain_runtime::with_window_effects(&app,||window.minimize().map_err(|error|error.to_string())).await
}
#[tauri::command]
pub async fn resize_note(app: tauri::AppHandle, window: tauri::WebviewWindow, width: f64, height: f64, finish: Option<bool>) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    crate::window_chain_runtime::cancel_active(&app)?;
    if !width.is_finite() || !height.is_finite() { return Err("尺寸无效".into()); }
    let scale = window.scale_factor().unwrap_or(1.0);
    let area = window.current_monitor().ok().flatten().map(|m| m.work_area().size);
    let min_w = minimum_width(&app, &window);
    let max_w = area.map(|s| s.width as f64 / scale).unwrap_or(1600.0).max(min_w);
    let min_h = minimum_height(&app, &window);
    let max_h = area.map(|s| s.height as f64 / scale).unwrap_or(1200.0).max(min_h);
    let collapsed=app.state::<DesktopState>().prefs.lock().map_err(|e|e.to_string())?.get(window.label()).is_some_and(|p|p.collapsed);
    window.set_size(LogicalSize::new(width.clamp(min_w, max_w), resized_height(height,min_h,max_h,collapsed,content_scale(&app,window.label())))).map_err(|e| e.to_string())?;
    crate::window_chain_runtime::reflow(&app,window.label(),finish.unwrap_or(true))?;
    if finish.unwrap_or(true) {save_windows(&app,std::iter::once(window))?;} Ok(())
    }).await
}
#[derive(Serialize)] pub struct Hit { label: String, x: f64, y: f64 }
#[tauri::command]
pub async fn window_at_point(app: tauri::AppHandle, x: f64, y: f64, ignore_label: Option<String>) -> Option<Hit> {
    #[cfg(windows)]
    let root_hwnd = unsafe {
        #[repr(C)] struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
        #[link(name="user32")] extern "system" {
            fn GetTopWindow(hwnd: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
            fn GetWindow(hwnd: *mut std::ffi::c_void, command: u32) -> *mut std::ffi::c_void;
            fn IsWindowVisible(hwnd: *mut std::ffi::c_void) -> i32;
            fn IsIconic(hwnd: *mut std::ffi::c_void) -> i32;
            fn GetWindowRect(hwnd: *mut std::ffi::c_void, rect: *mut Rect) -> i32;
        }
        let ignored = ignore_label.as_ref().and_then(|label| app.get_webview_window(label)).and_then(|w| w.hwnd().ok()).map(|h| h.0);
        let mut hwnd = GetTopWindow(std::ptr::null_mut());
        while !hwnd.is_null() {
            let mut rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            if Some(hwnd) != ignored && IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 && GetWindowRect(hwnd, &mut rect) != 0 &&
                x >= rect.left as f64 && x < rect.right as f64 && y >= rect.top as f64 && y < rect.bottom as f64 { break; }
            hwnd = GetWindow(hwnd, 2);
        }
        hwnd
    };
    for (label, w) in app.webview_windows() {
        if ignore_label.as_deref() == Some(label.as_str()) { continue; }
        #[cfg(windows)] if w.hwnd().ok().map(|h| h.0) != Some(root_hwnd) { continue; }
        let (Ok(p), Ok(s)) = (w.inner_position(), w.inner_size()) else { continue; };
        if x >= p.x as f64 && y >= p.y as f64 && x < p.x as f64 + s.width as f64 && y < p.y as f64 + s.height as f64 {
            let (x,y)=css_point(x-p.x as f64,y-p.y as f64,w.scale_factor().unwrap_or(1.0),content_scale(&app,&label));return Some(Hit{label,x,y});
        }
    }
    None
}
#[tauri::command]
pub async fn position_card_window(app: tauri::AppHandle, card_id: String, x: f64, y: f64) -> Result<(), String> {
    crate::window_chain_runtime::with_window_effects(&app,|| {
    crate::window_chain_runtime::cancel_active(&app)?;
    let w = app.get_webview_window(&format!("card-{card_id}")).ok_or("窗口尚未打开")?;
    w.set_position(PhysicalPosition::new(x as i32, y as i32)).map_err(|e| e.to_string())?;
    crate::window_chain_runtime::reflow(&app,w.label(),true)?;save_windows(&app,std::iter::once(w))
    }).await
}
pub(crate) fn command(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x08000000); }
    c
}
#[tauri::command]
pub async fn open_link(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.contains(['\r','\n','\0']) { return Err("只允许打开 http 或 https 链接".into()); }
    #[cfg(windows)] { command("rundll32.exe").args(["url.dll,FileProtocolHandler", &url]).spawn().map_err(|e| e.to_string())?; }
    #[cfg(not(windows))] { command("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn collapsed_resize_remembers_width_without_destroying_expanded_height(){
        let mut value=WindowPrefs{x:0,y:0,width:300.0,height:640.0,collapsed:true,pinned:false};
        remember_window_size(&mut value,420.0,38.0,1.0,1.0);
        assert_eq!(value.width,396.0);assert_eq!(value.height,640.0);
        assert_eq!(resized_height(250.0,38.0,1200.0,true,1.0),38.0);
        assert_eq!(resized_height(250.0,57.0,1200.0,true,1.5),57.0);
        value.collapsed=false;remember_window_size(&mut value,450.0,700.0,1.0,1.0);
        assert_eq!(value.width,450.0);assert_eq!(value.height,700.0);
        assert_eq!(resized_height(20.0,240.0,1200.0,false,1.0),240.0);
    }
    #[test]
    fn page_scale_changes_titlebar_and_cross_window_coordinates_together(){
        assert_eq!(collapsed_height(2.0),76.0);assert_eq!(collapsed_height(0.6),22.8);
        assert_eq!(css_point(300.0,180.0,1.25,1.5),(160.0,96.0));
        for scale in [0.6,1.0,1.5,2.0]{assert!(valid_content_scale(scale));}
        for scale in [0.0,-1.0,2.1,f64::NAN,f64::INFINITY]{assert!(!valid_content_scale(scale));}
    }
    #[test]
    fn folding_reserves_one_resize_square_and_margin_without_changing_the_base_width(){
        for scale in [0.6,1.0,1.25,2.0]{
            assert_eq!(display_width(400.0,true,scale),400.0+24.0*scale);
            assert_eq!(display_width(400.0,false,scale),400.0);
        }
    }
    #[test]
    fn repeated_fold_save_restore_and_zoom_never_accumulate_extra_width(){
        for scale in [0.6,1.0,1.25,2.0]{
            let mut p=WindowPrefs{x:80,y:120,width:400.0,height:640.0,collapsed:false,pinned:false};
            for _ in 0..20{
                p.collapsed=true;let shown=display_width(p.width,true,scale);
                remember_window_size(&mut p,shown,collapsed_height(scale),scale,1.0);
                assert!((p.width-400.0).abs()<1e-9);assert_eq!(p.height,640.0);
                let restored:WindowPrefs=serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
                assert!((display_width(restored.width,true,scale)-shown).abs()<1e-9);
                p.collapsed=false;remember_window_size(&mut p,display_width(restored.width,false,scale),640.0,scale,1.0);
                assert!((p.width-400.0).abs()<1e-9);assert_eq!((p.x,p.y),(80,120));
            }
            p.collapsed=true;remember_window_size(&mut p,display_width(500.0,true,scale),collapsed_height(scale),scale,1.0);
            assert!((p.width-500.0).abs()<1e-9);assert_eq!(p.height,640.0);
            let zoomed=display_width(base_width(display_width(500.0,true,scale),true,scale),true,1.5);
            assert!((zoomed-536.0).abs()<1e-9);
        }
    }
    #[test]
    fn rounded_physical_width_does_not_creep_during_repeated_folds(){
        for dpi in [1.0,1.25,1.5,2.0]{for scale in [0.6,1.1,1.25,1.333,2.0]{
            let mut p=WindowPrefs{x:80,y:120,width:400.0,height:640.0,collapsed:false,pinned:false};
            for _ in 0..30{
                p.collapsed=true;let physical=(display_width(p.width,true,scale)*dpi).round()/dpi;
                remember_window_size(&mut p,physical,collapsed_height(scale),scale,dpi);
                p.collapsed=false;let physical=(p.width*dpi).round()/dpi;
                remember_window_size(&mut p,physical,640.0,scale,dpi);
            }
            assert!((p.width-400.0).abs()<1e-9,"dpi={dpi}, scale={scale}, width={}",p.width);
            remember_window_size(&mut p,400.0+1.0/dpi,640.0,scale,dpi);
            assert!((p.width-(400.0+1.0/dpi)).abs()<1e-9,"a real one-pixel resize must still save");
        }}
    }
    #[test]
    fn card_and_board_minima_include_scrollbars_and_chrome() {
        assert_eq!(note_min_width(), 222.0);
        assert_eq!(note_min_height(), 240.0);
        assert_eq!(board_min_width(false), 552.0);
        assert_eq!(board_min_width(true), 804.0);
    }
    #[test]
    fn manager_can_collapse_to_title_height_without_losing_its_expanded_minimum() {
        assert_eq!(minimum_window_height(true,true,false),38.0);
        assert_eq!(minimum_window_height(true,true,true),38.0);
        assert_eq!(minimum_window_height(true,false,false),320.0);
        assert_eq!(minimum_window_height(false,true,false),38.0);
    }
    #[test]
    fn display_paths_remove_windows_verbatim_prefix_without_breaking_unc() {
        assert_eq!(display_path(std::path::Path::new(r"\\?\C:\data\workspace")), "C:/data/workspace");
        assert_eq!(display_path(std::path::Path::new(r"\\?\UNC\server\share")), "//server/share");
    }
}

/// Global button state is only polled while a webview drag is active.
#[tauri::command]
pub fn drag_mouse_buttons() -> Option<u8> {
    #[cfg(windows)] {
        #[link(name="user32")]
        extern "system" { fn GetAsyncKeyState(key: i32) -> i16; }
        let mut buttons=0u8;
        unsafe {
            if GetAsyncKeyState(0x01)<0 { buttons|=1; }
            if GetAsyncKeyState(0x02)<0 { buttons|=2; }
            if GetAsyncKeyState(0x04)<0 { buttons|=4; }
        }
        Some(buttons)
    }
    #[cfg(not(windows))] { None }
}
