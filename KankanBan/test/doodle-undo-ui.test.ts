import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceApp} from '../src/webview/WorkspaceApp.tsx';
import {WorkspaceController} from '../src/webview/controller.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {emptyViewState} from '../src/core/view-state.ts';

Object.assign(globalThis,{CustomEvent:window.CustomEvent,MutationObserver:window.MutationObserver,ResizeObserver:class{observe(){}unobserve(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(s:string)=>({width:s.length*8})};}},DOMPoint:class{x:number;y:number;constructor(x:number,y:number){this.x=x;this.y=y;}matrixTransform(){return this;}},requestAnimationFrame:(f:FrameRequestCallback)=>setTimeout(()=>f(0),0),cancelAnimationFrame:clearTimeout});
const captures=new WeakMap<Element,number>();Object.assign(Element.prototype,{setPointerCapture(this:Element,id:number){captures.set(this,id);},hasPointerCapture(this:Element,id:number){return captures.get(this)===id;},releasePointerCapture(this:Element){captures.delete(this);}});Object.assign(window.SVGElement.prototype,{getScreenCTM(){return {inverse(){return this;}};}});
function pointer(target:EventTarget,type:string,x=30,y=30){const event=new MouseEvent(type,{bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'?0:1,clientX:x,clientY:y});Object.defineProperty(event,'pointerId',{value:7});target.dispatchEvent(event);}
const key=(target:EventTarget=document)=>target.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}));
async function fixture(){const b=createBufferedFs(),disk=createMemoryFs(),session=openSession('/undo-ui',{ops:b.ops}),id=createCard(session,{parentId:null,title:'Drawing card',content:'Keep text'}),controller=new WorkspaceController(session,emptyViewState(),b,toAsync(disk.ops)),host=document.createElement('div'),root=createRoot(host);document.body.append(host);await act(async()=>{root.render(createElement(WorkspaceApp,{controller,cardId:id}));});await act(async()=>window.dispatchEvent(new Event('focus')));return {host,controller,id,close:async()=>{await act(async()=>root.unmount());host.remove();}};}
const tool=(f:Awaited<ReturnType<typeof fixture>>,index=0)=>f.host.querySelectorAll<HTMLButtonElement>('.ink-pill button[aria-pressed]')[index]!;
async function stroke(f:Awaited<ReturnType<typeof fixture>>,finish=true){const surface=f.host.querySelector('.doodle-layer')!;await act(async()=>{pointer(surface,'pointerdown');pointer(surface,'pointermove',60,50);if(finish)pointer(surface,'pointerup',60,50);});return surface;}

test('drawing mode uses the shared undo transaction instead of appending an inverse drawing save',async()=>{
 const f=await fixture();try{await act(async()=>tool(f).click());const before=f.controller.session.events.length;await stroke(f);assert.equal(f.controller.session.state.cards.get(f.id)!.doodle!.strokes.length,1);await act(async()=>key(tool(f)));assert.equal(f.host.querySelectorAll('.doodle-layer polyline').length,0);assert.equal(f.controller.session.events.length,before,'undo must remove the original transaction');assert.match(f.host.querySelector('.undo-feedback')?.textContent??'',/绘制|涂鸦/);assert.match(f.host.querySelector('.undo-feedback')?.textContent??'',/Drawing card/);}finally{await f.close();}
});
test('Ctrl+Z can undo the current held stroke and the same eraser gesture restores every removed stroke',async()=>{
 const f=await fixture();try{await act(async()=>tool(f).click());await stroke(f,false);await act(async()=>key());assert.equal(f.host.querySelectorAll('.doodle-layer polyline').length,0,'held stroke must not block undo');await stroke(f);await act(async()=>tool(f,1).click());const surface=f.host.querySelector('.doodle-layer')!;await act(async()=>{pointer(surface,'pointerdown');pointer(surface,'pointerup');});assert.equal(f.host.querySelectorAll('.doodle-layer polyline').length,0);assert.match(f.host.querySelector('.undo-description')?.textContent??'',/擦除.*Drawing card.*1/);await act(async()=>key());assert.equal(f.host.querySelectorAll('.doodle-layer polyline').length,1);assert.equal(tool(f,1).getAttribute('aria-pressed'),'true');}finally{await f.close();}
});
test('manager and mirrored focused card show the same next undo and completed undo feedback',async()=>{
 const f=await fixture();const host=document.createElement('div'),root=createRoot(host);document.body.append(host);try{
  await act(async()=>tool(f).click());await stroke(f);const mirror=new WorkspaceController(openSession('/mirror',{ops:createMemoryFs().ops}),emptyViewState(),createBufferedFs(),toAsync(createMemoryFs().ops));mirror.accept(f.controller.snapshot());
  await act(async()=>root.render(createElement(WorkspaceApp,{controller:mirror})));assert.match(host.querySelector('.undo-description')?.textContent??'',/绘制.*Drawing card.*1/);
  await act(async()=>f.host.querySelector<HTMLButtonElement>('.undo-control button')!.click());await act(async()=>mirror.accept(f.controller.snapshot()));assert.match(host.querySelector('.undo-feedback')?.textContent??'',/已撤销.*绘制/);
  await act(async()=>window.dispatchEvent(new Event('blur')));assert.equal(f.host.querySelector('.undo-control'),null,'unfocused card does not display another window status');assert.ok(host.querySelector('.undo-control'),'manager always displays undo status');
 }finally{await act(async()=>root.unmount());host.remove();await f.close();}
});


test('drawing undo and redo remain durable, and an eraser miss creates no history entry',async()=>{
 const f=await fixture();try{await act(async()=>tool(f).click());await stroke(f);const events=f.controller.session.events.length;await act(async()=>key());assert.equal(f.controller.session.events.length,events-1);await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'y',ctrlKey:true,bubbles:true,cancelable:true})));assert.equal(f.controller.session.state.cards.get(f.id)!.doodle!.strokes.length,1);await act(async()=>tool(f,1).click());const n=f.controller.session.events.length,surface=f.host.querySelector('.doodle-layer')!;await act(async()=>{pointer(surface,'pointerdown',500,500);pointer(surface,'pointerup',500,500);});assert.equal(f.controller.session.events.length,n);await act(async()=>key());assert.equal(f.host.querySelectorAll('.doodle-layer polyline').length,0);}finally{await f.close();}
});

test('a focused extension shell also displays the shared card undo description',async()=>{
 const f=await fixture();const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{await act(async()=>{root.render(createElement(WorkspaceApp,{controller:f.controller,cardId:'ext-git'}));});await act(async()=>window.dispatchEvent(new Event('focus')));assert.match(host.querySelector('.extension-note .undo-description')?.textContent??'',/新建.*Drawing card/);}finally{await act(async()=>root.unmount());host.remove();await f.close();}
});
