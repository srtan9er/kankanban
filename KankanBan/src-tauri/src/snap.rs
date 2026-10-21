use tauri::Manager;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase")]
struct SnapSettings {default_distance:f64,min_distance:f64,max_distance:f64}
fn settings()->&'static SnapSettings {static VALUE:std::sync::OnceLock<SnapSettings>=std::sync::OnceLock::new();VALUE.get_or_init(||serde_json::from_str(include_str!("../../src/core/window-snap.json")).expect("bundled snap settings"))}
pub fn default_distance()->f64 {settings().default_distance}
pub fn valid_distance(value:f64)->bool {value.is_finite()&&value>=settings().min_distance&&value<=settings().max_distance}
pub fn saved_distance(value:Option<f64>)->f64 {value.filter(|v|valid_distance(*v)).unwrap_or_else(default_distance)}
fn snap_threshold(distance:f64,scale:f64)->f64 {distance*if scale.is_finite()&&scale>0.0{scale}else{1.0}}

/// 两个区间是否有重叠（容差 0，严格重叠）。
/// 这是"线段而非无限长直线"的关键：对齐左右边时要比 Y 区间，对齐上下边时要比 X 区间。
fn ranges_overlap(a0: f64, a1: f64, b0: f64, b1: f64) -> bool {
    a0 < b1 && b0 < a1
}

#[derive(Clone, Copy)]
struct NoteRect {
    id: u32,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl NoteRect {
    fn right(&self) -> i32 { self.x + self.w }
    fn bottom(&self) -> i32 { self.y + self.h }
}

#[derive(Default, Clone, Copy, Serialize)]
struct SnapHint {
    left: bool,
    right: bool,
    top: bool,
    bottom: bool,
}

pub struct CalculatedSnap {pub x:f64,pub y:f64,pub hints:serde_json::Value,pub chain_after:Option<String>}
#[derive(Clone, Copy)]
pub(crate) struct WindowRect {pub x:i32,pub y:i32,pub width:i32,pub height:i32}
/// Resolve the accepted corner through the same candidates that position the window.
/// Native labels remain stable even when exclusions change enumeration IDs.
fn calculate_windows_with_distance(windows:&BTreeMap<String,WindowRect>,source:&str,x:f64,y:f64,size:(i32,i32),area:Option<(i32,i32,i32,i32)>,scale:f64,exclude:&BTreeSet<String>,distance:f64)->CalculatedSnap {
    let labels:Vec<_>=windows.keys().filter(|label|label.as_str()==source || !exclude.contains(*label)).collect();
    let rects:Vec<_>=labels.iter().enumerate().map(|(id,label)|{let r=windows.get(*label).expect("enumerated window exists");NoteRect{id:id as u32,x:r.x,y:r.y,w:r.width,h:r.height}}).collect();
    let source_id=labels.iter().position(|label|label.as_str()==source).map(|id|id as u32).unwrap_or(u32::MAX);
    let (sx,sy,hint,_,after)=snap_position_with_distance(&rects,source_id,x,y,size.0,size.1,area,scale,distance);
    let chain_after=after.and_then(|id|labels.get(id as usize)).filter(|label|crate::window_chain_runtime::eligible(label) && !exclude.contains(label.as_str())).map(|label|(*label).clone());
    CalculatedSnap{x:sx,y:sy,hints:serde_json::to_value(hint).unwrap_or_default(),chain_after}
}
#[cfg(test)]
fn calculate_windows(windows:&BTreeMap<String,WindowRect>,source:&str,x:f64,y:f64,size:(i32,i32),area:Option<(i32,i32,i32,i32)>,scale:f64,exclude:&BTreeSet<String>)->CalculatedSnap {calculate_windows_with_distance(windows,source,x,y,size,area,scale,exclude,default_distance())}
pub fn calculate(app: &tauri::AppHandle, window: &tauri::WebviewWindow, x: f64, y: f64, exclude: &std::collections::BTreeSet<String>) -> Result<CalculatedSnap, String> {
    if !x.is_finite() || !y.is_finite() { return Err(crate::i18n::text("native/snap.text001", &[]).into()); }
    let mut rects = BTreeMap::new();
    for (label, other) in app.webview_windows() {
        if let (Ok(p), Ok(s)) = (other.outer_position(), other.outer_size()) {
            rects.insert(label, WindowRect { x: p.x, y: p.y, width: s.width as i32, height: s.height as i32 });
        }
    }
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().unwrap_or(1.0);
    let area = window.current_monitor().ok().flatten().map(|monitor| {
        let a = monitor.work_area(); (a.position.x, a.position.y, a.size.width as i32, a.size.height as i32)
    });
    let distance=app.state::<crate::desktop::DesktopState>().snap_distance.lock().map_err(|error|error.to_string())?.unwrap_or_else(default_distance);
    Ok(calculate_windows_with_distance(&rects,window.label(),x,y,(size.width as i32,size.height as i32),area,scale,exclude,distance))
}
pub fn move_and_snap(app: &tauri::AppHandle, window: &tauri::WebviewWindow, x: f64, y: f64, finish: bool) -> Result<serde_json::Value, String> {
    let snapped=calculate(app,window,x,y,&std::collections::BTreeSet::new())?;
    window.set_position(tauri::PhysicalPosition::new(if finish {snapped.x}else{x} as i32,if finish {snapped.y}else{y} as i32)).map_err(|error|error.to_string())?;
    Ok(snapped.hints)
}



/// 一个吸附候选。
struct SnapCand {
    pos: f64,
    label: String,
    /// 命中时该高亮被拖便签的哪条边
    side: &'static str,
    /// 资格：平行于吸附边的那条轴上必须与对方有重叠（见 snap_position）
    eligible: bool,
    /// 该候选自己的阈值
    thr: f64,
    /// 该候选属于哪张便签；屏幕工作区边缘为 None。
    /// 用于"拐角吸附"：某一轴已经吸到某张便签后，那张便签在另一轴的候选无视资格判定。
    note_id: Option<u32>,
}

/// 单轴吸附结果。
struct AxisHit {
    pos: f64,
    label: Option<String>,
    side: Option<&'static str>,
    thr: f64,
    note_id: Option<u32>,
}

/// 单轴吸附：在候选里挑离 desired 最近的一个，要求它【有资格】且距离不超过它自己的阈值。
fn snap_axis(desired: f64, cands: &[SnapCand]) -> AxisHit {
    let mut best = desired;
    let mut best_d = f64::INFINITY;
    let mut hit: Option<(String, &'static str, f64, Option<u32>)> = None;
    for c in cands {
        if !c.eligible { continue }
        let d = (c.pos - desired).abs();
        if d <= c.thr && d < best_d {
            best_d = d;
            best = c.pos;
            hit = Some((c.label.clone(), c.side, c.thr, c.note_id));
        }
    }
    match hit {
        Some((label, side, thr, note_id)) => {
            AxisHit { pos: best, label: Some(label), side: Some(side), thr, note_id }
        }
        None => AxisHit { pos: best, label: None, side: None, thr: 0.0, note_id: None },
    }
}

/// 计算吸附位置与对齐提示。
///
/// 对 x/y 两轴分别构造候选坐标，各自取最近的一个：
///   - 我的左/上边 对齐 对方(或屏幕)的左/上边
///   - 我的左/上边 对齐 对方的右/下边（并排贴合）
///   - 我的右/下边 对齐 对方的左/上边（反向并排贴合）
///   - 我的右/下边 对齐 对方的右/下边
///
/// 【线段语义】比的是"平行于吸附边"那条轴上的重叠，不是无限长的对齐直线：
///   - 对齐左右边（改 X）→ 要求两者 Y 区间有重叠
///   - 对齐上下边（改 Y）→ 要求两者 X 区间有重叠
/// 否则一张便签的 X 只要接近，哪怕在 Y 方向相隔几百像素也会被吸过去。
/// 屏幕工作区边缘不设这条限制：屏幕边本身就是贯穿整条边的。
///
/// 注意：拖动过程中【不应用】返回的坐标，只用它对出提示；
/// 真正移动窗口是在 drag_end 里做的。
fn snap_position_with_distance(
    rects: &[NoteRect],
    source_id: u32,
    desired_x: f64,
    desired_y: f64,
    w: i32,
    h: i32,
    area: Option<(i32, i32, i32, i32)>, // 工作区 (x, y, w, h)
    scale: f64,
    distance: f64,
) -> (f64, f64, SnapHint, Option<String>, Option<u32>) {
    if distance<=0.0{return (desired_x,desired_y,SnapHint::default(),None,None);}
    let (wf, hf) = (w as f64, h as f64);

    // 被拖便签【移动后】的矩形，用于"平行于吸附边的轴上必须重叠"的判断
    let (self_x0, self_x1) = (desired_x, desired_x + wf);
    let (self_y0, self_y1) = (desired_y, desired_y + hf);
    let thr_self = snap_threshold(distance,scale);

    let mut xs: Vec<SnapCand> = Vec::new();
    let mut ys: Vec<SnapCand> = Vec::new();

    // 屏幕工作区边缘（用 work_area 而不是整块屏幕，免得吸到任务栏底下）
    if let Some((ax, ay, aw, ah)) = area {
        let (axf, ayf, awf, ahf) = (ax as f64, ay as f64, aw as f64, ah as f64);
        xs.push(SnapCand { pos: axf, label: crate::i18n::text("native/snap.text002", &[]).into(), side: "left", eligible: true, thr: thr_self, note_id: None });
        xs.push(SnapCand { pos: axf + awf - wf, label: crate::i18n::text("native/snap.text003", &[]).into(), side: "right", eligible: true, thr: thr_self, note_id: None });
        ys.push(SnapCand { pos: ayf, label: crate::i18n::text("native/snap.text004", &[]).into(), side: "top", eligible: true, thr: thr_self, note_id: None });
        ys.push(SnapCand { pos: ayf + ahf - hf, label: crate::i18n::text("native/snap.text005", &[]).into(), side: "bottom", eligible: true, thr: thr_self, note_id: None });
    }

    for r in rects {
        if r.id == source_id { continue }
        let tag = format!("note-{}", r.id);
        let (l, t) = (r.x as f64, r.y as f64);
        let (rt, b) = (r.right() as f64, r.bottom() as f64);
        let thr = snap_threshold(distance,scale);
        let nid = Some(r.id);

        // 线段语义：对齐左右边比 Y 区间，对齐上下边比 X 区间
        let y_ov = ranges_overlap(self_y0, self_y1, t, b);
        let x_ov = ranges_overlap(self_x0, self_x1, l, rt);

        xs.push(SnapCand { pos: l,       label: crate::i18n::text("native/snap.text006", &[("arg0", format!("{}", tag))]),   side: "left",  eligible: y_ov, thr, note_id: nid });
        xs.push(SnapCand { pos: rt,      label: crate::i18n::text("native/snap.text007", &[("arg0", format!("{}", tag))]),   side: "left",  eligible: y_ov, thr, note_id: nid });
        xs.push(SnapCand { pos: l - wf,  label: crate::i18n::text("native/snap.text008", &[("arg0", format!("{}", tag))]), side: "right", eligible: y_ov, thr, note_id: nid });
        xs.push(SnapCand { pos: rt - wf, label: crate::i18n::text("native/snap.text009", &[("arg0", format!("{}", tag))]), side: "right", eligible: y_ov, thr, note_id: nid });

        ys.push(SnapCand { pos: t,       label: crate::i18n::text("native/snap.text010", &[("arg0", format!("{}", tag))]),   side: "top",    eligible: x_ov, thr, note_id: nid });
        ys.push(SnapCand { pos: b,       label: crate::i18n::text("native/snap.text011", &[("arg0", format!("{}", tag))]),   side: "top",    eligible: x_ov, thr, note_id: nid });
        ys.push(SnapCand { pos: t - hf,  label: crate::i18n::text("native/snap.text012", &[("arg0", format!("{}", tag))]), side: "bottom", eligible: x_ov, thr, note_id: nid });
        ys.push(SnapCand { pos: b - hf,  label: crate::i18n::text("native/snap.text013", &[("arg0", format!("{}", tag))]), side: "bottom", eligible: x_ov, thr, note_id: nid });
    }

    // ---- 第一遍：按正常资格各轴判定，看哪一轴先吸上 ----
    let first_x = snap_axis(desired_x, &xs);
    let first_y = snap_axis(desired_y, &ys);

    // ---- 第二遍：拐角吸附 ----
    // 若某一轴已经吸附到【某张便签】，则那张便签在【另一轴】的候选无视线段判定。
    //
    // 为什么需要：并排摆放时两者在 X 上并不重叠（严格重叠，挨着不算），
    // 于是 Y 候选恒被否掉 —— "并排之后再把上边对齐"永远做不到。
    // 放行后就能一路吸成完全对齐的矩形。上下堆叠后对齐左边同理（所以两轴都放行）。
    //
    // 安全性：能触发放行的便签，必然已经在另一轴通过过线段判定 ——
    // 也就是它本来就挨着被拖便签。远处那张便签不会因为这条而突然把人吸走。
    let bypass_x = first_y.note_id;
    let bypass_y = first_x.note_id;
    if bypass_x.is_some() {
        for c in xs.iter_mut() {
            if c.note_id.is_some() && c.note_id == bypass_x {
                c.eligible = true;
            }
        }
    }
    if bypass_y.is_some() {
        for c in ys.iter_mut() {
            if c.note_id.is_some() && c.note_id == bypass_y {
                c.eligible = true;
            }
        }
    }

    let hx = snap_axis(desired_x, &xs);
    let hy = snap_axis(desired_y, &ys);

    let mut hint = SnapHint::default();
    match hx.side {
        Some("left") => hint.left = true,
        Some("right") => hint.right = true,
        _ => {}
    }
    match hy.side {
        Some("top") => hint.top = true,
        Some("bottom") => hint.bottom = true,
        _ => {}
    }

    let desc = match (&hx.label, &hy.label) {
        (Some(a), Some(b)) => Some(format!("{a} + {b}")),
        (Some(a), None) => Some(a.clone()),
        (None, Some(b)) => Some(b.clone()),
        (None, None) => None,
    };
    let shown_thr = match (&hx.label, &hy.label) {
        (Some(_), Some(_)) => hx.thr.max(hy.thr),
        (Some(_), None) => hx.thr,
        _ => hy.thr,
    };
    let desc = desc.map(|d| crate::i18n::text("native/snap.text014", &[("arg0", format!("{}", d)), ("arg1", format!("{:.1}", shown_thr))]));

    // The accepted position must be a complete lower-left corner, with both raw
    // axes inside that target's own snap threshold. Coincident screen edges or
    // an existing tail must not make this depend on enumeration/label order.
    let chain_after=rects.iter().find(|rect|{
        let threshold=snap_threshold(distance,scale);
        rect.id!=source_id && hx.pos==rect.x as f64 && hy.pos==rect.bottom() as f64
            && (desired_x-rect.x as f64).abs()<=threshold && (desired_y-rect.bottom() as f64).abs()<=threshold
    }).map(|rect|rect.id);
    (hx.pos, hy.pos, hint, desc, chain_after)
}


#[cfg(test)]
fn snap_position(rects:&[NoteRect],source_id:u32,x:f64,y:f64,w:i32,h:i32,area:Option<(i32,i32,i32,i32)>,scale:f64)->(f64,f64,SnapHint,Option<String>,Option<u32>){snap_position_with_distance(rects,source_id,x,y,w,h,area,scale,default_distance())}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepted_lower_left_corner_connects_then_the_head_moves_its_follower() {
        use crate::window_chain_runtime::{Point, Rect, WindowChainRuntime};
        use std::collections::BTreeMap;
        let head = "card-same__head";
        let follower = "card-same__follower";
        let rects = BTreeMap::from([
            (head.into(), Rect { x: 100.0, y: 100.0, width: 400.0, height: 300.0 }),
            (follower.into(), Rect { x: 800.0, y: 100.0, width: 400.0, height: 200.0 }),
        ]);
        let mut runtime = WindowChainRuntime::default();
        assert!(runtime.begin(follower, rects.clone(), false));
        let snapped=calculate_windows(&BTreeMap::from([
            (head.into(),WindowRect{x:100,y:100,width:400,height:300}),
            (follower.into(),WindowRect{x:800,y:100,width:400,height:200}),
        ]),follower,114.0,414.0,(400,200),None,1.0,&Default::default());
        let (x,y)=(snapped.x,snapped.y);
        let (_, _, hint, _, _) = snap_position(
            &[NoteRect { id: 1, x: 100, y: 100, w: 400, h: 300 }],
            2, 114.0, 414.0, 400, 200, None, 1.0,
        );
        assert_eq!((x, y), (100.0, 400.0));
        assert!(hint.left && hint.top);
        assert_eq!(snapped.chain_after.as_deref(),Some(head));
        runtime.preview_with_snap(follower, Point { x: 114.0, y: 414.0 }, Point { x, y }, 12.0,snapped.chain_after.as_deref()).unwrap();
        runtime.finish(follower).unwrap();
        assert_eq!(runtime.chains.next.get(head).map(String::as_str), Some(follower));
        let mut connected = rects;
        connected.get_mut(follower).unwrap().x = x;
        connected.get_mut(follower).unwrap().y = y;
        assert!(runtime.begin(head, connected, false));
        let motion = runtime.preview(head, Point { x: 300.0, y: 200.0 }, Point { x: 300.0, y: 200.0 }, 12.0).unwrap();
        assert_eq!(motion.positions.get(follower), Some(&Point { x: 300.0, y: 500.0 }));
        let mut writes=BTreeMap::new();
        crate::window_chain_runtime::apply_positions(&motion.positions,|label,x,y|{writes.insert(label.to_owned(),(x,y));Ok(())}).unwrap();
        assert_eq!(writes,BTreeMap::from([(head.into(),(300,200)),(follower.into(),(300,500))]));
    }
    #[test]
    fn accepted_corner_at_monitor_left_keeps_window_provenance_at_each_scale() {
        for (left,scale,width,height,offset) in [(0,1.0,400,300,14),(-1920,1.0,400,300,14),(-3840,2.0,800,600,28)] {
            let windows=BTreeMap::from([
                ("card-head__one".into(),WindowRect{x:left,y:100,width,height}),
                ("card-follower__two".into(),WindowRect{x:left+900,y:100,width,height:200}),
            ]);
            let snapped=calculate_windows(&windows,"card-follower__two",(left+offset) as f64,(100+height+offset) as f64,(width,200),Some((left,0,3840,2160)),scale,&Default::default());
            assert_eq!((snapped.x,snapped.y),(left as f64,(100+height) as f64));
            assert_eq!(snapped.chain_after.as_deref(),Some("card-head__one"),"left={left}, scale={scale}");
        }
    }
    #[test]
    fn other_edges_single_axis_and_screen_do_not_establish_a_chain() {
        let windows=BTreeMap::from([
            ("card-head__one".into(),WindowRect{x:100,y:100,width:400,height:300}),
            ("card-follower__two".into(),WindowRect{x:800,y:100,width:400,height:200}),
        ]);
        for desired in [(200.0,414.0),(514.0,114.0),(114.0,114.0)] {
            let snap=calculate_windows(&windows,"card-follower__two",desired.0,desired.1,(400,200),None,1.0,&Default::default());
            assert_eq!(snap.chain_after,None,"desired={desired:?}");
        }
        let screen=calculate_windows(&BTreeMap::new(),"card-follower__two",-1915.0,6.0,(400,200),Some((-1920,0,1920,1040)),1.0,&Default::default());
        assert_eq!((screen.x,screen.y),(-1920.0,0.0));assert_eq!(screen.chain_after,None);
        let main=BTreeMap::from([("main".into(),WindowRect{x:100,y:100,width:400,height:300})]);
        let snap=calculate_windows(&main,"card-follower__two",114.0,414.0,(400,200),None,1.0,&Default::default());
        assert_eq!((snap.x,snap.y),(100.0,400.0));assert_eq!(snap.chain_after.as_deref(),Some("main"));
        let excluded=BTreeSet::from(["card-head__one".to_owned()]);
        let snap=calculate_windows(&windows,"card-follower__two",114.0,414.0,(400,200),None,1.0,&excluded);
        assert_eq!((snap.x,snap.y),(114.0,414.0));assert_eq!(snap.chain_after,None);
    }
    #[test]
    fn different_axis_targets_without_a_complete_corner_do_not_establish_a_chain() {
        use crate::window_chain_runtime::{Point,Rect,WindowChainRuntime};
        let windows=BTreeMap::from([
            ("card-a-x".into(),WindowRect{x:100,y:300,width:400,height:400}),
            ("card-b-y".into(),WindowRect{x:50,y:100,width:500,height:300}),
            ("card-c-nearby".into(),WindowRect{x:100,y:70,width:100,height:300}),
        ]);
        let snap=calculate_windows(&windows,"card-source",105.0,405.0,(400,200),None,1.0,&Default::default());
        assert_eq!((snap.x,snap.y),(100.0,400.0));
        assert_eq!(snap.chain_after,None);
        let mut rects:BTreeMap<_,_>=windows.iter().map(|(label,r)|(label.clone(),Rect{x:r.x as f64,y:r.y as f64,width:r.width as f64,height:r.height as f64})).collect();
        rects.insert("card-source".into(),Rect{x:800.0,y:100.0,width:400.0,height:200.0});
        let mut runtime=WindowChainRuntime::default();runtime.begin("card-source",rects,false);
        let motion=runtime.preview_with_snap("card-source",Point{x:105.0,y:405.0},Point{x:snap.x,y:snap.y},12.0,snap.chain_after.as_deref()).unwrap();
        assert!(!motion.attached);
        runtime.finish("card-source").unwrap();assert_eq!(runtime.chains.prev("card-source"),None);
    }
    #[test]
    fn final_absent_corner_is_authoritative_over_the_raw_preview_radius() {
        use crate::window_chain_runtime::{Point,Rect,WindowChainRuntime};
        let mut runtime=WindowChainRuntime::default();
        runtime.begin("card-source",BTreeMap::from([
            ("card-head".into(),Rect{x:100.0,y:100.0,width:400.0,height:300.0}),
            ("card-source".into(),Rect{x:800.0,y:100.0,width:400.0,height:200.0}),
        ]),false);
        let desired=Point{x:105.0,y:405.0};
        assert!(runtime.preview("card-source",desired,desired,12.0).unwrap().attached);
        assert!(!runtime.preview_with_snap("card-source",desired,desired,12.0,None).unwrap().attached);
        runtime.finish("card-source").unwrap();assert_eq!(runtime.chains.prev("card-source"),None);
    }
    #[test]
    fn accepted_corner_inserts_a_middle_suffix_and_moves_all_full_labels() {
        use crate::window_chain::WindowChains;
        use crate::window_chain_runtime::{apply_positions,Point,Rect,WindowChainRuntime};
        for labels in [
            ["card-head__first","card-shared__middle","card-shared__tail","card-ext-git__new"],
            ["card-z-head__first","card-a-shared__middle","card-a-shared__tail","card-ext-git__new"],
        ] {
        let mut windows=BTreeMap::from([
            (labels[0].into(),WindowRect{x:100,y:100,width:400,height:300}),
            (labels[1].into(),WindowRect{x:100,y:400,width:400,height:200}),
            (labels[2].into(),WindowRect{x:100,y:600,width:400,height:100}),
            (labels[3].into(),WindowRect{x:800,y:100,width:400,height:150}),
        ]);
        let rects=|windows:&BTreeMap<String,WindowRect>|windows.iter().map(|(label,r)|(label.clone(),Rect{x:r.x as f64,y:r.y as f64,width:r.width as f64,height:r.height as f64})).collect();
        let mut runtime=WindowChainRuntime::default();
        runtime.chains=WindowChains::from_links(BTreeMap::from([(labels[0].into(),labels[1].into()),(labels[1].into(),labels[2].into())]));
        assert!(runtime.begin(labels[3],rects(&windows),false));
        let snap=calculate_windows(&windows,labels[3],114.0,414.0,(400,150),None,1.0,&runtime.members(labels[3]));
        assert_eq!(snap.chain_after.as_deref(),Some(labels[0]));
        runtime.preview_with_snap(labels[3],Point{x:114.0,y:414.0},Point{x:snap.x,y:snap.y},12.0,snap.chain_after.as_deref()).unwrap();
        let completed=runtime.finish(labels[3]).unwrap();
        apply_positions(&completed.positions,|label,x,y|{let r=windows.get_mut(label).unwrap();r.x=x;r.y=y;Ok(())}).unwrap();
        assert_eq!(runtime.chains.suffix(labels[0]),[labels[0],labels[3],labels[1],labels[2]]);
        assert!(runtime.begin(labels[3],rects(&windows),false));
        let motion=runtime.preview(labels[3],Point{x:700.0,y:200.0},Point{x:700.0,y:200.0},12.0).unwrap();
        let mut writes=BTreeMap::new();
        apply_positions(&motion.positions,|label,x,y|{writes.insert(label.to_owned(),(x,y));Ok(())}).unwrap();
        assert_eq!(writes,BTreeMap::from([(labels[3].into(),(700,200)),(labels[1].into(),(700,350)),(labels[2].into(),(700,550))]));
        assert!(!writes.contains_key(labels[0]));
        let restored=runtime.cancel(labels[3]).unwrap();
        assert_eq!(restored.positions.get(labels[3]),Some(&Point{x:100.0,y:400.0}));
        assert_eq!(runtime.chains.suffix(labels[0]),[labels[0],labels[3],labels[1],labels[2]]);
        }
    }
    #[test]
    fn snaps_adjacent_edges_but_not_infinite_lines() {
        let other = NoteRect { id: 2, x: 400, y: 100, w: 200, h: 200 };
        let (x, _, hint, _, _) = snap_position(&[other], 1, 205.0, 120.0, 200, 200, None, 1.0);
        assert_eq!(x, 200.0); assert!(hint.right);
        let (x, y, _, _, _) = snap_position(&[other], 1, 205.0, 800.0, 200, 200, None, 1.0);
        assert_eq!((x, y), (205.0, 800.0));
    }
    #[test]
    fn snaps_to_monitor_work_area_with_negative_origin() {
        let (x, y, hint, _, _) = snap_position(&[], 1, -1915.0, 6.0, 200, 200, Some((-1920, 0, 1920, 1040)), 1.0);
        assert_eq!((x, y), (-1920.0, 0.0)); assert!(hint.left && hint.top);
    }
}

#[cfg(test)] mod fixed_snap_regression {
 use super::*;
 #[test] fn window_width_does_not_expand_the_default_capture_distance(){
  for width in [200,800,2000]{let windows=BTreeMap::from([("card-head".into(),WindowRect{x:100,y:100,width,height:300})]);let snap=calculate_windows(&windows,"card-tail",140.0,440.0,(width,200),None,1.0,&Default::default());assert_eq!((snap.x,snap.y),(140.0,440.0),"width={width}");assert_eq!(snap.chain_after,None);}
 }
 #[test] fn manager_is_an_ordinary_chain_candidate(){let windows=BTreeMap::from([("main".into(),WindowRect{x:100,y:100,width:600,height:300})]);let snap=calculate_windows(&windows,"card-tail",110.0,410.0,(300,200),None,1.0,&Default::default());assert_eq!(snap.chain_after.as_deref(),Some("main"));}
}

#[cfg(test)] mod configurable_snap_regression {
 use super::*;
 #[test] fn fixed_distance_applies_to_edges_corners_screen_and_chain_at_every_scale(){
  for scale in [1.0,1.25,2.0]{for width in [200,700,2000]{let d=8.0*scale;let windows=BTreeMap::from([("main".into(),WindowRect{x:100,y:100,width,height:300})]);
   let snap=calculate_windows_with_distance(&windows,"card-tail",100.0+d,400.0+d,(width,200),None,scale,&Default::default(),8.0);assert_eq!((snap.x,snap.y),(100.0,400.0));assert_eq!(snap.chain_after.as_deref(),Some("main"));
   let far=calculate_windows_with_distance(&windows,"card-tail",100.0+d+1.0,400.0+d+1.0,(width,200),None,scale,&Default::default(),8.0);assert_eq!((far.x,far.y),(100.0+d+1.0,400.0+d+1.0));assert_eq!(far.chain_after,None);
   let screen=calculate_windows_with_distance(&BTreeMap::new(),"main",d,d,(width,200),Some((0,0,4000,2000)),scale,&Default::default(),8.0);assert_eq!((screen.x,screen.y),(0.0,0.0));
  }}
 }
 #[test] fn zero_disables_even_exact_edge_and_chain_matches(){let windows=BTreeMap::from([("main".into(),WindowRect{x:100,y:100,width:400,height:300})]);let snap=calculate_windows_with_distance(&windows,"card-tail",100.0,400.0,(400,200),None,1.0,&Default::default(),0.0);assert_eq!(snap.chain_after,None);assert_eq!(snap.hints,serde_json::json!({"left":false,"right":false,"top":false,"bottom":false}));}
 #[test] fn saved_settings_validate_finite_bounded_values_and_default_old_workspaces(){for invalid in [f64::NAN,f64::INFINITY,-1.0,65.0]{assert!(!valid_distance(invalid));assert_eq!(saved_distance(Some(invalid)),16.0);}assert_eq!(saved_distance(None),16.0);for valid in [0.0,8.0,64.0]{assert!(valid_distance(valid));assert_eq!(saved_distance(Some(valid)),valid);}}
}
