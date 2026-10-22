import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CanvasViewport} from '../src/webview/CanvasViewport.tsx';
import {emptyInk,projectInkCanvas} from '../src/core/drawing.ts';
import {prepareEditors} from '../src/webview/drafts.ts';
Object.assign(globalThis,{CustomEvent:window.CustomEvent,ResizeObserver:class{observe(){}disconnect(){}},requestAnimationFrame:(f:FrameRequestCallback)=>setTimeout(()=>f(performance.now()),5),cancelAnimationFrame:clearTimeout,DOMMatrixReadOnly:class{a:number;m41:number;m42:number;constructor(s=''){this.a=Number(s.match(/scale\(([^)]+)\)/)?.[1]??1);const t=s.match(/translate3d\(([^p]+)px,\s*([^p]+)px/);this.m41=Number(t?.[1]??0);this.m42=Number(t?.[2]??0);}inverse(){return this;}}});
Object.defineProperty(HTMLElement.prototype,'clientWidth',{configurable:true,get(){return this.classList.contains('canvas-viewport')?800:1;}});Object.defineProperty(HTMLElement.prototype,'clientHeight',{configurable:true,get(){return this.classList.contains('canvas-viewport')?400:1;}});
const captures=new WeakMap<Element,number>();Object.assign(Element.prototype,{setPointerCapture(this:Element,id:number){captures.set(this,id);},hasPointerCapture(this:Element,id:number){return captures.get(this)===id;},releasePointerCapture(this:Element){captures.delete(this);}});
async function fixture(nativeDrag=false,right:'pan'|'window-desktop'='pan'){const host=document.createElement('div');document.body.append(host);const root=createRoot(host),writes:unknown[]=[],views:unknown[]=[];
 function Harness(){const [entries,setEntries]=useState([{id:'a',x:100,y:100,w:140,h:70,z:0}]),[drawing,setDrawing]=useState(emptyInk('ink',940,470));return createElement(CanvasViewport,{parent:'parent',entries,visibleIds:new Set(['a','new']),renderCard:()=>null,onCommit:async(...args:unknown[])=>{writes.push(args);},onCreate:async(x,y)=>{setEntries(previous=>[...previous,{id:'new',x,y,w:140,h:70,z:1}]);return {createdId:'new'};},onRebase:async(offset,period,viewport)=>{writes.push({offset,period,viewport});const next=projectInkCanvas(entries,drawing,offset,period,viewport);setEntries(next.entries);setDrawing(next.document);},nativeDrag,dragBindings:{left:'window-desktop',right,combined:'window-fixed'},drawing,onDrawing:async(next,before,frame)=>{writes.push({next,before,frame});setDrawing(next);},onView:async(value:unknown)=>{views.push(value);}} as Parameters<typeof CanvasViewport>[0]);}
 await act(async()=>root.render(createElement(Harness)));const viewport=host.querySelector<HTMLElement>('.canvas-viewport')!;viewport.getBoundingClientRect=()=>new window.DOMRect(0,0,800,400);
 const pointer=(type:string,x:number,y:number)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,button:2,buttons:type==='pointerup'?0:2,clientX:x,clientY:y});Object.defineProperty(e,'pointerId',{value:7});(type==='pointerdown'?viewport:document).dispatchEvent(e);};
 const visible=()=>[...host.querySelectorAll<HTMLElement>('.canvas-card')].map(e=>{const z=+viewport.dataset.canvasZoom!,offsetX=e.dataset.canvasOffsetX===undefined?parseFloat(e.parentElement!.style.left):+e.dataset.canvasOffsetX,offsetY=e.dataset.canvasOffsetY===undefined?parseFloat(e.parentElement!.style.top):+e.dataset.canvasOffsetY;return {id:e.dataset.canvasCard,x:+viewport.dataset.canvasPanX!+(offsetX+Number(e.dataset.canvasSourceX??parseFloat(e.style.left)))*z,y:+viewport.dataset.canvasPanY!+(offsetY+Number(e.dataset.canvasSourceY??parseFloat(e.style.top)))*z,w:parseFloat(e.style.width)*z,h:parseFloat(e.style.height)*z};}).filter(e=>e.x+e.w>0&&e.x<800&&e.y+e.h>0&&e.y<400);
 const pan=async()=>{const period=+viewport.dataset.canvasPeriodWidth!;await act(async()=>{pointer('pointerdown',30,30);pointer('pointermove',30+period+70,70);pointer('pointerup',30+period+70,70);await new Promise(r=>setTimeout(r,12));});};
 return {host,viewport,writes,views,visible,pan,close:async()=>{await act(async()=>root.unmount());host.remove();}};
}
test('panning and zooming a wrapped copy keep the cursor anchor and do not write card coordinates',async()=>{
 const f=await fixture();try{await f.pan();const before=f.visible();assert.equal(before.length,1);const anchor={x:before[0]!.x+before[0]!.w/2,y:before[0]!.y+before[0]!.h/2};
 await act(async()=>{f.viewport.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:120,clientX:anchor.x,clientY:anchor.y}));await new Promise(r=>setTimeout(r,250));});const next=f.visible();assert.equal(next.length,1);assert.ok(Math.abs(next[0]!.x+next[0]!.w/2-anchor.x)<.01,JSON.stringify({anchor,next}));assert.ok(Math.abs(next[0]!.y+next[0]!.h/2-anchor.y)<.01);await act(async()=>{await prepareEditors();});assert.equal(f.writes.length,0);assert.ok(f.views.length>0,'the camera saves through its private view path');
 }finally{await f.close();}
});

for(const native of [false,true])test(`right drag never previews an unsavable child position (native=${native})`,async()=>{
 const f=await fixture(native,'window-desktop');try{
  const card=f.host.querySelector<HTMLElement>('.canvas-card')!;card.getBoundingClientRect=()=>new window.DOMRect(100,100,140,70);
  const pointer=(target:EventTarget,type:string,x:number,y:number)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,button:2,buttons:type==='pointerup'?0:2,clientX:x,clientY:y});Object.defineProperty(e,'pointerId',{value:8});target.dispatchEvent(e);};
  await act(async()=>pointer(card,'pointerdown',120,120));await act(async()=>pointer(document,'pointermove',180,150));
  assert.ok(!f.host.querySelector('.canvas-moving-card'),'right input must never move a child preview');
  await act(async()=>pointer(document,'pointerup',180,150));assert.equal(f.writes.length,0);
 }finally{await f.close();}
});


test('pen and eraser hit the same wrapped display frame after panning',async()=>{
 const f=await fixture();
 try{
  await f.pan();const card=f.visible()[0]!,x=card.x+card.w/2,y=card.y+card.h/2;
  const tools=[...document.querySelectorAll<HTMLButtonElement>('.viewport-ink-toolbar .ink-pill button')];
  await act(async()=>tools[0]!.click());
  const draw=(type:string,px:number,py:number)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'?0:1,clientX:px,clientY:py});Object.defineProperty(e,'pointerId',{value:9});f.host.querySelector('.canvas-ink-input')!.dispatchEvent(e);};
  await act(async()=>{draw('pointerdown',x,y);draw('pointermove',x+30,y+10);draw('pointerup',x+30,y+10);await new Promise(r=>setTimeout(r,5));});
  const pen=f.writes.at(-1) as {next:{strokes:{id:string;points:{x:number;y:number}[]}[]};frame:{offsets:Record<string,{x:number;y:number}>}};
  assert.equal(pen.next.strokes.length,1);const stroke=pen.next.strokes[0]!,offset=pen.frame.offsets['stroke:'+stroke.id]!;
  assert.ok(Math.abs(stroke.points[0]!.x+offset.x+Number(f.viewport.dataset.canvasPanX)-x)<.1);
  assert.ok(Math.abs(stroke.points[0]!.y+offset.y+Number(f.viewport.dataset.canvasPanY)-y)<.1);
  await act(async()=>tools[1]!.click());
  await act(async()=>{draw('pointerdown',x+15,y+5);draw('pointerup',x+15,y+5);await new Promise(r=>setTimeout(r,5));});
  assert.equal((f.writes.at(-1) as typeof pen).next.strokes.length,0);
 }finally{await f.close();}
});


test('creating after a wrap places the new card at the displayed viewport center and saves its frame',async()=>{
 const f=await fixture();try{
  await f.pan();await act(async()=>{f.host.querySelector<HTMLButtonElement>('.floating-add-card')!.click();await new Promise(r=>setTimeout(r,5));});
  const card=f.visible().find(c=>c.id==='new');assert.ok(card);assert.ok(Math.abs(card.x-400)<.01,JSON.stringify(card));assert.ok(Math.abs(card.y-200)<.01);
  await act(async()=>{await prepareEditors();});assert.ok(f.views.length);
 }finally{await f.close();}
});
