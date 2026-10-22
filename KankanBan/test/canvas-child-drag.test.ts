import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CanvasViewport} from '../src/webview/CanvasViewport.tsx';
import {useFixedCanvasDrag} from '../src/webview/useFixedCanvasDrag.ts';
import {connectDesktopDrag} from '../src/webview/desktop-drag.ts';
import {dispatchCanvasDrag} from '../src/webview/canvas-events.ts';
import {canvasBindings,type CanvasDragAction} from '../src/core/canvas-drag.ts';
import {emptyInk} from '../src/core/drawing.ts';
import {createCard,openSession} from '../src/core/workspace.ts';
import {executeAction} from '../src/core/actions.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import type {PlaneEntry} from '../src/core/types.ts';

const flush=async()=>{for(let i=0;i<16;i++)await Promise.resolve();await new Promise<void>(resolve=>setImmediate(resolve));};
async function fixture(run:(f:{press:(button?:number,buttons?:number)=>void;move:(x:number,y:number)=>void;release:(x:number,y:number)=>void;settle:()=>Promise<void>;commits:unknown[];commands:string[];gestures:{child:boolean;mode?:CanvasDragAction}[];entry:()=>PlaneEntry;reopen:()=>PlaneEntry;errors:string[]})=>Promise<void>,bindings=canvasBindings({})){
 const record=window as unknown as Record<string,unknown>,globals=globalThis as unknown as Record<string,unknown>;
 const keys=['CustomEvent','ResizeObserver','requestAnimationFrame','cancelAnimationFrame'] as const,previous=keys.map(k=>globals[k]);
 const oldNative=record.__TAURI_INTERNALS__,oldEvents=record.__TAURI_EVENT_PLUGIN_INTERNALS__,oldHit=document.elementFromPoint;
 const fs=createMemoryFs(),session=openSession('/canvas-child',{ops:fs.ops}),parent=createCard(session,{parentId:null,title:'Canvas',layout:'plane'}),child=createCard(session,{parentId:parent,title:'Child',plane:{x:100,y:100,w:140,h:70,z:0}}),label=`card-${parent}`;
 const callbacks=new Map<number,(event:{payload:any})=>void>(),listeners=new Map<string,Set<number>>(),commands:string[]=[],errors:string[]=[],commits:unknown[]=[],frames=new Map<number,FrameRequestCallback>();let serial=0,cursor={x:120,y:120};
 const native={metadata:{currentWindow:{label}},transformCallback:(callback:(event:{payload:any})=>void)=>{callbacks.set(++serial,callback);return serial;},invoke:async(command:string,args:Record<string,any>={})=>{
  commands.push(command);
  if(command==='plugin:event|listen'){const group=listeners.get(args.event)??new Set();group.add(args.handler);listeners.set(args.event,group);return args.handler;}
  if(command==='plugin:event|emit'){for(const id of listeners.get(args.event)??[])callbacks.get(id)?.({payload:args.payload});return;}
  if(command==='plugin:window|cursor_position')return {...cursor};
  if(command==='window_at_point')return {label,x:args.x,y:args.y};
  if(command==='drag_mouse_buttons')return null;
  if(command==='plugin:event|unlisten')return;
  throw new Error(`Unexpected command: ${command}`);
 }};
 record.__TAURI_INTERNALS__=native;record.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(name:string,id:number)=>listeners.get(name)?.delete(id)};
 globals.CustomEvent=window.CustomEvent;globals.ResizeObserver=class{observe(){}disconnect(){}};
 globals.requestAnimationFrame=(callback:FrameRequestCallback)=>{frames.set(++serial,callback);return serial;};globals.cancelAnimationFrame=(id:number)=>frames.delete(id);
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);let redraw=()=>{};
 const clearCanvasDrag=(phase:'cancel'|'leave')=>{for(const canvas of host.querySelectorAll<HTMLElement>('.canvas-viewport'))dispatchCanvasDrag(canvas,{id:'',x:0,y:0,phase});};
 const connection=await connectDesktopDrag({controller:{session,view:{canvasDragBindings:bindings}} as never,label,window:{innerPosition:async()=>({x:0,y:0}),innerSize:async()=>({width:800,height:400})} as never,windows:{} as never,request:async()=>({}),positionSync:{} as never,dragState:{fixed:false},clearCanvasDrag,errorHandler:error=>errors.push(error)});
 const gestures:{child:boolean;mode?:CanvasDragAction}[]=[];
 function Harness(){const [,render]=useState(0);redraw=()=>render(n=>n+1);const fixed=useFixedCanvasDrag(true,bindings,(event,mode)=>{gestures.push({child:false,mode});connection.startDrag(parent,event,mode);});
  return createElement('div',{className:'canvas-note',...fixed},createElement(CanvasViewport,{parent,entries:session.state.children.get(parent) as PlaneEntry[],visibleIds:new Set([child]),nativeDrag:true,dragBindings:bindings,drawing:emptyInk('ink'),onDrawing:async()=>{},onCreate:async()=>{},onCommit:async(id,x,y,w,h,period,frame)=>{commits.push({id,x,y});const result=executeAction(session,{kind:'canvas-drop',id,parent,x,y,w,h,period,...(frame?{frame}:{})});redraw();return result;},renderCard:id=>createElement('article',{'data-card-id':id,onPointerDown:(event:any)=>{gestures.push({child:true});connection.startDrag(id,event);}},'Child')}));
 }
 const capture=new WeakMap<Element,number>(),originals=['setPointerCapture','hasPointerCapture','releasePointerCapture'].map(key=>(Element.prototype as any)[key]);
 Object.assign(Element.prototype,{setPointerCapture(this:Element,id:number){capture.set(this,id);},hasPointerCapture(this:Element,id:number){return capture.get(this)===id;},releasePointerCapture(this:Element){capture.delete(this);}});
 const pointer=(target:EventTarget,type:string,x:number,y:number,button=0,buttons=type==='pointerup'?0:1)=>{cursor={x,y};const e=new MouseEvent(type,{bubbles:true,cancelable:true,button,buttons,clientX:x,clientY:y});Object.defineProperty(e,'pointerId',{value:1});target.dispatchEvent(e);};
 const settle=()=>act(async()=>{await flush();const current=[...frames.values()];frames.clear();for(const frame of current)frame(performance.now());await flush();});
 try{
  await act(async()=>root.render(createElement(Harness)));const viewport=host.querySelector<HTMLElement>('.canvas-viewport')!;
  Object.defineProperties(viewport,{clientWidth:{value:800},clientHeight:{value:400}});viewport.getBoundingClientRect=()=>new window.DOMRect(0,0,800,400);await act(async()=>window.dispatchEvent(new Event('resize')));await settle();
  document.elementFromPoint=()=>host.querySelector<HTMLElement>('[data-card-id]')!;
  const card=()=>host.querySelector<HTMLElement>('[data-card-id]')!;
  host.querySelector<HTMLElement>('.canvas-card')!.getBoundingClientRect=()=>new window.DOMRect(100,100,140,70);
  const entry=()=>session.state.children.get(parent)![0] as PlaneEntry;
  await run({press:(button=0,buttons=button===2?2:1)=>pointer(card(),'pointerdown',120,120,button,buttons),move:(x,y)=>pointer(document,'pointermove',x,y),release:(x,y)=>pointer(document,'pointerup',x,y),settle,commits,commands,gestures,entry,reopen:()=>openSession('/canvas-child',{ops:fs.ops}).state.children.get(parent)![0] as PlaneEntry,errors});
 }finally{
  connection.dispose();await act(async()=>root.unmount());host.remove();await flush();record.__TAURI_INTERNALS__=oldNative;record.__TAURI_EVENT_PLUGIN_INTERNALS__=oldEvents;document.elementFromPoint=oldHit;
  for(let i=0;i<keys.length;i++)if(previous[i]===undefined)delete globals[keys[i]!];else globals[keys[i]!]=previous[i];
  ['setPointerCapture','hasPointerCapture','releasePointerCapture'].forEach((key,i)=>{if(originals[i]===undefined)delete (Element.prototype as any)[key];else (Element.prototype as any)[key]=originals[i];});
 }
}

test('releasing a canvas child saves its final position without another click or key',()=>fixture(async f=>{
 await act(async()=>f.press());await act(async()=>f.move(180,150));await f.settle();assert.equal(f.commits.length,0);
 await act(async()=>f.release(200,160));await f.settle();
 assert.equal(f.commits.length,1);assert.equal(f.entry().x,180);assert.equal(f.entry().y,140);assert.equal(f.reopen().x,180);assert.equal(f.reopen().y,140);assert.deepEqual(f.errors,[]);
}));

test('right press over a child uses the canvas window gesture instead of starting a child drag',()=>fixture(async f=>{
 await act(async()=>f.press(2));await f.settle();
 assert.deepEqual(f.gestures,[{child:false,mode:'window-desktop'}]);assert.deepEqual(f.errors,[]);
}));

test('a child drop keeps the release position while an earlier native probe is still finishing',()=>fixture(async f=>{
 await act(async()=>{f.press();f.move(180,150);f.release(200,160);f.move(260,220);});await f.settle();
 assert.equal(f.commits.length,1);assert.equal(f.reopen().x,180);assert.equal(f.reopen().y,140);assert.deepEqual(f.errors,[]);
}));
