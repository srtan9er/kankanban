import {useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type PointerEvent as ReactPointerEvent} from 'react';
import {EditMode} from './edit-mode.ts';
import {ViewportInkToolbar} from './ViewportInkToolbar.tsx';
import {AddIcon} from './AddIcon.tsx';
import {hitInk,type InkDocument} from '../core/drawing.ts';
import {useInk,useDoodleMode,InkPill} from './Ink.tsx';
import {CanvasPresentation,type CanvasView,type CanvasCamera} from '../core/canvas-view.ts';
import type {CanvasFrame} from '../core/canvas-frame.ts';
import {useCanvasCamera} from './useCanvasCamera.ts';
import {uiText} from '../i18n/text.ts';
import {watchDragRelease} from './drag-release.ts';
import {CANVAS_PAN_START} from './useFixedCanvasDrag.ts';
import {canvasGesture,type CanvasDragBindings} from '../core/canvas-drag.ts';
import {registerEditor} from './drafts.ts';
import type {PlaneEntry} from '../core/types.ts';
import {CARD_MIN_WIDTH,CARD_MIN_HEIGHT} from '../core/layout-metrics.ts';
import {rebasePlane,type Point,type PlaneSize} from '../core/plane-geometry.ts';
import {CANVAS_DRAG_EVENT,CANVAS_WINDOW_SHIFT,canvasPick,type CanvasDrag,type CanvasPick} from './canvas-events.ts';

type Preview={scene:CanvasPresentation;point:Point;id:string;frame:CanvasFrame};
export function CanvasViewport({parent,entries,visibleIds,renderCard,onCommit,onCreate,nativeDrag,dragBindings,drawing,onDrawing,savedView,onView}: {
 drawing:InkDocument;onDrawing:(next:InkDocument,before:InkDocument,frame?:CanvasFrame)=>Promise<unknown>;
 savedView?:CanvasView|undefined;onView?:((view:CanvasView)=>Promise<unknown>)|undefined;
 dragBindings:CanvasDragBindings;onCreate:(x:number,y:number)=>Promise<unknown>|void;
 /** Kept for source callers; browsing no longer invokes content rebasing. */
 onRebase?:(offset:Point,period:PlaneSize,viewport:PlaneSize)=>Promise<unknown>;
 parent:string;entries:PlaneEntry[];visibleIds:Set<string>;renderCard:(id:string)=>ReactNode;
 onCommit:(id:string,x:number,y:number,w:number,h:number,period:PlaneSize,frame?:CanvasFrame)=>Promise<unknown>;nativeDrag:boolean;
}){
 const {editable}=useContext(EditMode),viewport=useRef<HTMLDivElement>(null),model=useRef<CanvasPresentation|null>(null),paintOrigin=useRef<Point>({x:0,y:0}),worldPointer=useRef<Point>({x:0,y:0}),hitOffsets=useRef<Record<string,Point>>({}),newStroke=useRef<{before:Set<string>;offset:Point}|null>(null);
 const ink=useInk(drawing,(next,before)=>{
  const scene=model.current!,offsets=scene.entityOffsets();for(const stroke of next.strokes)if(!offsets[`stroke:${stroke.id}`])offsets[`stroke:${stroke.id}`]={...paintOrigin.current};
  return onDrawing({...next,width:scene.period.width,height:scene.period.height},before,{offsets});
 });
 if(!model.current)model.current=new CanvasPresentation(entries,ink.document,savedView);
 const seeds=useRef(new Map<string,Point>());
 const scene=model.current,source=useRef({entries,document:ink.document});
 if(source.current.entries!==entries||source.current.document!==ink.document){scene.update(entries,ink.document);source.current={entries,document:ink.document};}
 if(newStroke.current){const added=ink.document.strokes.filter(s=>!newStroke.current!.before.has(s.id));if(added.length){for(const stroke of added)scene.seedStroke(stroke.id,newStroke.current.offset);newStroke.current=null;}}
 let seeded=false;for(const [id,offset] of seeds.current)if(scene.seedMember(`card:${id}`,offset)){seeds.current.delete(id);seeded=true;}
 const camera=useCanvasCamera(scene,viewport,onView),mode=useDoodleMode(viewport,ink,undefined,()=>camera.settle(),()=>{void ink.flush().then(()=>camera.flush()).catch(reason=>setError(String(reason)));},parent),drawingMode=editable&&mode.mode!==null;
 const [error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null),pending=useRef(false),local=useRef<{id:string;pick:CanvasPick}|null>(null),cleanup=useRef<(()=>void)|null>(null),wheel=useRef<number|null>(null),wheelInput=useRef<{zoom:number;x:number;y:number}|null>(null);
 useLayoutEffect(()=>{if(seeded)void camera.flush().catch(reason=>setError(String(reason)));});
 const nodes=useMemo(()=>new Map(entries.filter(e=>visibleIds.has(e.id)).map(e=>[e.id,renderCard(e.id)])),[entries,visibleIds,renderCard]);
 const strokeNodes=useMemo(()=>new Map(ink.document.strokes.map(s=>[s.id,<polyline key={s.id} points={s.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke={`var(--palette-${s.color})`} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round"/>])),[ink.document]);
 const reference=(at:Point):Point=>{
  let result={x:0,y:0},distance=Infinity;
  for(const copy of scene.copies()){const b=copy.group.bounds,x=b.x+copy.offset.x,y=b.y+copy.offset.y,d=(at.x-Math.max(x,Math.min(x+b.width,at.x)))**2+(at.y-Math.max(y,Math.min(y+b.height,at.y)))**2;if(d<distance){distance=d;result=copy.offset;}}
  return {...result};
 };
 const point=(x:number,y:number):Point=>{const r=viewport.current!.getBoundingClientRect(),c=scene.camera;return {x:(x-r.left-c.x)/c.zoom,y:(y-r.top-c.y)/c.zoom};};
 const show=(next:Preview|null)=>setPreview(next);
 const calculate=(drag:CanvasDrag):Preview=>{
  const world=point(drag.x,drag.y),pick=local.current?.id===drag.id?local.current.pick:drag.pick;
  const offset=pick?{x:pick.offsetX??pick.tileX*pick.periodWidth,y:pick.offsetY??pick.tileY*pick.periodHeight}:reference(world);
  const target={x:world.x-offset.x-(pick?.grabX??0),y:world.y-offset.y-(pick?.grabY??0)},rebased=rebasePlane(entries,drag.id,target,{width:pick?.width??220,height:pick?.height??120});
  const document={...ink.document,strokes:ink.document.strokes.map(s=>({...s,points:s.points.map(p=>({x:p.x+rebased.shift.x,y:p.y+rebased.shift.y}))}))};
  const view=scene.snapshot();view.camera={...view.camera,x:view.camera.x-rebased.shift.x*view.camera.zoom,y:view.camera.y-rebased.shift.y*view.camera.zoom};
  view.offsets[`card:${drag.id}`]=offset;
  const result=new CanvasPresentation(rebased.entries,document,view),frame={offsets:scene.entityOffsets()};frame.offsets[`card:${drag.id}`]=offset;
  return {scene:result,point:target,id:drag.id,frame};
 };
 const commit=(drag:CanvasDrag)=>{
  if(pending.current)return;const next=calculate(drag),moved=next.scene.groups.flatMap(g=>g.cards).find(e=>e.id===drag.id)!;pending.current=true;show(next);setError('');
  void onCommit(drag.id,next.point.x,next.point.y,moved.w,moved.h,scene.period,next.frame).then(result=>{const id=(result as {createdId?:string}|undefined)?.createdId??drag.id;seeds.current.set(id,next.frame.offsets[`card:${drag.id}`]??{x:0,y:0});scene.setCamera(next.scene.camera);camera.redraw();show(null);local.current=null;void camera.flush().catch(reason=>setError(String(reason)));}).catch(reason=>{show(null);local.current=null;setError(String(reason));}).finally(()=>{pending.current=false;});
 };
 useEffect(()=>{if(!editable&&mode.mode)mode.toggle(mode.mode);},[editable,mode.mode]);
 useEffect(()=>{
  const prepare=(event:Event)=>{if(wheel.current!==null)cancelAnimationFrame(wheel.current);wheel.current=null;wheelInput.current=null;registerEditor(event,ink.flush().then(()=>camera.flush()));};document.addEventListener('kkb:prepare-close',prepare);return()=>document.removeEventListener('kkb:prepare-close',prepare);
 });
 useEffect(()=>{
  const element=viewport.current;if(!element)return;
  const wheelEvent=(event:WheelEvent)=>{
   if((event.target as Element).closest('button,input,select,.ink-tools'))return;event.preventDefault();event.stopPropagation();if(pending.current||local.current||cleanup.current||preview)return;
   const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?element.clientHeight:1);if(!delta)return;const previous=wheelInput.current?.zoom??camera.target().zoom,next=Math.max(.25,Math.min(3,previous*Math.exp(-Math.max(-240,Math.min(240,delta))*.002)));if(next===previous)return;
   wheelInput.current={zoom:next,x:event.clientX,y:event.clientY};if(wheel.current!==null)return;
   wheel.current=requestAnimationFrame(()=>{wheel.current=null;const input=wheelInput.current;wheelInput.current=null;if(!input)return;const at=point(input.x,input.y),rect=element.getBoundingClientRect();camera.move({x:input.x-rect.left-at.x*input.zoom,y:input.y-rect.top-at.y*input.zoom,zoom:input.zoom},true);});
  };
  element.addEventListener('wheel',wheelEvent,{passive:false});return()=>element.removeEventListener('wheel',wheelEvent);
 });
 useEffect(()=>{
  const element=viewport.current;if(!element)return;
  const receive=(event:Event)=>{
   if(!editable)return;event.preventDefault();const drag=(event as CustomEvent<CanvasDrag>).detail;
   if(drag.phase==='cancel'){camera.settle();cleanup.current?.();if(!pending.current){show(null);local.current=null;}return;}
   if(drag.phase==='leave'){if(!local.current&&!pending.current)show(null);return;}
   camera.settle();if(drag.phase==='drop')commit(drag);else if(!local.current&&!pending.current)show(calculate(drag));
  };
  const shifted=(event:Event)=>{const delta=(event as CustomEvent<Point>).detail,to=camera.target();camera.move({...to,x:to.x-delta.x,y:to.y-delta.y},true);};
  element.addEventListener(CANVAS_DRAG_EVENT,receive);document.addEventListener(CANVAS_WINDOW_SHIFT,shifted);return()=>{element.removeEventListener(CANVAS_DRAG_EVENT,receive);document.removeEventListener(CANVAS_WINDOW_SHIFT,shifted);};
 });
 const begin=(event:ReactPointerEvent<HTMLDivElement>):boolean=>{
  const right=event.button===2||!!(event.buttons&2);if(mode.isActive()||!right&&(event.target as Element).closest('[data-drawing-surface]')||pending.current)return false;
  camera.settle();if(wheel.current!==null)cancelAnimationFrame(wheel.current);wheel.current=null;wheelInput.current=null;
  const target=event.target as HTMLElement,card=target.closest<HTMLElement>('.canvas-card');if(target.closest('button'))return false;
  const pan=(!card||event.button!==0)&&dragBindings[canvasGesture(event.button,event.buttons)]==='pan';if(!editable&&!pan)return false;
  if(!pan&&(![0,2].includes(event.button)||!card))return false;
  const pick=canvasPick(target,event.clientX,event.clientY),id=card?.dataset.canvasCard;if(!pan&&(!pick||!id))return false;
  if(pan||!nativeDrag){event.preventDefault();event.stopPropagation();}cleanup.current?.();
  const handle=viewport.current!,pointerId=event.pointerId,start={x:event.clientX,y:event.clientY},origin={...scene.camera};let moved=false,ended=false,last=event.nativeEvent,stop=()=>{};
  if(!pan)local.current={id:id!,pick:pick!};
  const move=(e:PointerEvent)=>{if(e.pointerId!==pointerId)return;last=e;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(!moved&&Math.hypot(dx,dy)<(pan?3:6))return;if(!moved&&(pan||!nativeDrag))handle.setPointerCapture?.(pointerId);moved=true;e.preventDefault();
   if(pan){document.documentElement.classList.add('canvas-panning');camera.move({...origin,x:origin.x+dx,y:origin.y+dy});return;}
   if(!nativeDrag)document.documentElement.classList.add('card-dragging');const rect=handle.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom){show(null);return;}show(calculate({id:id!,x:e.clientX,y:e.clientY,pick:pick!,phase:'move'}));
  };
  const clean=()=>{if(ended)return;ended=true;stop();document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',cancel);document.removeEventListener('keydown',key);if((pan||!nativeDrag)&&handle.hasPointerCapture?.(pointerId))handle.releasePointerCapture(pointerId);document.documentElement.classList.remove('canvas-panning');if(!nativeDrag)document.documentElement.classList.remove('card-dragging');cleanup.current=null;};
  const up=(e:PointerEvent)=>{if(ended||e.pointerId!==pointerId)return;clean();if(!pan&&moved&&!nativeDrag)commit({id:id!,x:e.clientX,y:e.clientY,pick:pick!,phase:'drop'});else if(!pan)local.current=null;
   if(moved&&(pan||!nativeDrag)){const swallow=(click:MouseEvent)=>{click.preventDefault();click.stopPropagation();};document.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>document.removeEventListener('click',swallow,true),0);}
  };
  const cancel=()=>{if(ended)return;clean();if(pan)camera.move(origin);else{local.current=null;show(null);}};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel();};cleanup.current=clean;document.addEventListener('pointermove',move,{passive:false});document.addEventListener('pointerup',up);document.addEventListener('pointercancel',cancel);document.addEventListener('keydown',key);if(pan||!nativeDrag)stop=watchDragRelease(handle,pointerId,event.buttons,()=>up(last));return true;
 };
 useEffect(()=>{const element=viewport.current;if(!element)return;const pan=(event:Event)=>{if(begin((event as CustomEvent<ReactPointerEvent<HTMLDivElement>>).detail))event.preventDefault();};element.addEventListener(CANVAS_PAN_START,pan);return()=>element.removeEventListener(CANVAS_PAN_START,pan);});
 useEffect(()=>()=>{cleanup.current?.();if(wheel.current!==null)cancelAnimationFrame(wheel.current);},[]);
 const shown=preview?.scene??scene,c=shown.camera,period=shown.period,copies=shown.copies();
 return <div ref={viewport} className="canvas-viewport" data-doodle-active={drawingMode} data-drop-parent={editable?parent:undefined} data-drop-index={editable?entries.length:undefined} data-canvas-zoom={c.zoom} data-canvas-pan-x={c.x} data-canvas-pan-y={c.y} data-canvas-period-width={period.width} data-canvas-period-height={period.height}
  onPointerDownCapture={begin} onDragStartCapture={e=>{if(!nativeDrag&&local.current)e.preventDefault();}} onContextMenuCapture={e=>{e.preventDefault();e.stopPropagation();}} onAuxClick={e=>{e.preventDefault();e.stopPropagation();}} onDragOver={e=>{e.preventDefault();e.stopPropagation();}} onDrop={e=>{e.preventDefault();e.stopPropagation();const id=e.dataTransfer.getData('application/x-kkb-card');if(id)commit({id,x:e.clientX,y:e.clientY,phase:'drop'});}}>
  <div className="canvas-surface" style={{transform:`translate3d(${c.x}px,${c.y}px,0) scale(${c.zoom})`}}>
   {copies.map(({group,offset})=><svg key={`ink:${group.key}`} className="canvas-group-ink" width="1" height="1" style={{position:'absolute',left:offset.x,top:offset.y,overflow:'visible',pointerEvents:'none'}} aria-hidden="true">{group.strokes.map(s=>preview?<polyline key={s.id} points={s.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke={`var(--palette-${s.color})`} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round"/>:strokeNodes.get(s.id))}</svg>)}
   {copies.flatMap(({group,offset})=>group.cards.filter(e=>visibleIds.has(e.id)||e.id===preview?.id).map(e=><div className={`canvas-card ${preview?.id===e.id?'canvas-moving-card':''}`} key={e.id} data-canvas-card={e.id} data-tile-x={Math.round(offset.x/period.width)} data-tile-y={Math.round(offset.y/period.height)} data-canvas-source-x={e.x} data-canvas-source-y={e.y} data-canvas-offset-x={offset.x} data-canvas-offset-y={offset.y} style={{left:e.x+offset.x,top:e.y+offset.y,width:Math.max(CARD_MIN_WIDTH,e.w),height:Math.max(CARD_MIN_HEIGHT,e.h),zIndex:e.z}}>{nodes.get(e.id)??renderCard(e.id)}</div>))}
  </div>
  {drawingMode&&<div className="canvas-ink-input" data-drawing-surface="true" {...ink.handlers(event=>{const world=point(event.clientX,event.clientY);worldPointer.current=world;hitOffsets.current=scene.entityOffsets();if(event.type==='pointerdown'){paintOrigin.current=reference(world);newStroke.current={before:new Set(ink.getDocument().strokes.map(s=>s.id)),offset:{...paintOrigin.current}};}return {x:world.x-paintOrigin.current.x,y:world.y-paintOrigin.current.y};},undefined,0,(stroke)=>{const offset=hitOffsets.current[`stroke:${stroke.id}`]??{x:0,y:0};return hitInk(stroke,{x:worldPointer.current.x-offset.x,y:worldPointer.current.y-offset.y},10);})}/>}
  {editable&&<ViewportInkToolbar anchor={viewport}><InkPill mode={mode.mode} toggle={mode.toggle}/></ViewportInkToolbar>}
  {!entries.length&&!ink.document.strokes.length&&!drawingMode&&!preview&&<div className="canvas-empty">{uiText('webview/CanvasViewport.text002')}</div>}
  <button disabled={!editable||drawingMode} className="floating-add-card" aria-label={uiText('webview/CanvasViewport.text003')} title={uiText('webview/CanvasViewport.text003')} onClick={()=>{const world={x:(scene.extent.width/2-c.x)/c.zoom,y:(scene.extent.height/2-c.y)/c.zoom},offset=reference(world);void Promise.resolve(onCreate(world.x-offset.x,world.y-offset.y)).then(result=>{const id=(result as {createdId?:string}|undefined)?.createdId;if(id){seeds.current.set(id,offset);camera.redraw();}}).catch(reason=>setError(String(reason)));}}><AddIcon/></button>
  {(error||ink.error||mode.error||camera.error)&&<div className="canvas-error" role="alert">{error||ink.error||mode.error||camera.error}</div>}
 </div>;
}
