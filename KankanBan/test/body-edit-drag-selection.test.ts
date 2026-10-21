import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {PrototypeNote} from '../src/webview/PrototypeNote.tsx';
import {openSession,createCard} from '../src/core/workspace.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
function pointer(target:EventTarget,type:string,button=0,x=20){const event=new MouseEvent(type,{bubbles:true,cancelable:true,button,buttons:type==='pointerup'?0:button===2?2:1,clientX:x,clientY:30});Object.defineProperty(event,'pointerId',{value:23});target.dispatchEvent(event);return event;}
async function fixture(mode:'visual'|'source',run:(f:{host:HTMLElement;drags:string[];pane:HTMLElement;editor:HTMLElement})=>Promise<void>,content='Alpha\n\nBeta'){
 const session=openSession('/body-edit-drag',{ops:createMemoryFs().ops}),id=createCard(session,{parentId:null,title:'Title',content}),host=document.createElement('div'),root=createRoot(host),drags:string[]=[];document.body.append(host);
 try{
  await act(async()=>root.render(createElement(PrototypeNote,{card:session.state.cards.get(id)!,send:async()=>({}),children:null,breadcrumb:null,add:()=>{},startDrag:(_id,_event,gesture)=>{drags.push(gesture??'reparent');}})));
  if(mode==='source')await act(async()=>document.querySelector<HTMLButtonElement>('.body-mode-toggle')!.click());
  else await act(async()=>host.querySelector<HTMLElement>('.card-body-editor')!.click());
  const pane=host.querySelector<HTMLElement>('.card-body-editor')!,editor=host.querySelector<HTMLElement>('[data-markdown-editor]')!;assert.equal(pane.dataset.bodyEditing,'true');drags.length=0;
  await run({host,drags,pane,editor});
 }finally{await act(async()=>root.unmount());host.remove();}
}

for(const mode of ['visual','source'] as const)for(const blank of ['.card-body-editor','.drawing-body'] as const)test(`${mode}: a left drag on active ${blank} whitespace keeps editing and native selection`,()=>fixture(mode,async f=>{
 const target=f.host.querySelector<HTMLElement>(blank)!;let press!:MouseEvent,mouse!:MouseEvent;
 await act(async()=>{press=pointer(target,'pointerdown');mouse=pointer(target,'mousedown');pointer(document,'pointermove',0,70);pointer(target,'pointerup',0,70);});
 assert.deepEqual(f.drags,[],'active body whitespace must not arm the window mover');assert.equal(f.pane.dataset.bodyEditing,'true','selection presses must not finish body editing');assert.equal(f.editor.getAttribute('contenteditable'),'true');assert.equal(press.defaultPrevented,false);assert.equal(mouse.defaultPrevented,false);
 const text=f.editor.querySelector('[data-source-start]')?.firstChild??f.editor.firstChild;assert.ok(text?.nodeType===Node.TEXT_NODE);const range=document.createRange();range.setStart(text,0);range.setEnd(text,2);document.getSelection()!.removeAllRanges();document.getSelection()!.addRange(range);assert.equal(document.getSelection()!.toString(),text.textContent!.slice(0,2));
}));

for(const mode of ['visual','source'] as const)test(`${mode}: an empty active editor leaves its drag to native selection`,()=>fixture(mode,async f=>{
 let press!:MouseEvent;await act(async()=>{press=pointer(f.editor,'pointerdown');pointer(document,'pointermove',0,70);pointer(f.editor,'pointerup',0,70);});assert.deepEqual(f.drags,[]);assert.equal(press.defaultPrevented,false);assert.equal(f.pane.dataset.bodyEditing,'true');
},''));

test('active title selection remains native while card chrome keeps the window gesture',()=>fixture('visual',async f=>{
 const title=f.host.querySelector<HTMLInputElement>('.title')!;await act(async()=>title.click());f.drags.length=0;let press!:MouseEvent;await act(async()=>{press=pointer(title,'pointerdown');pointer(document,'pointermove',0,70);pointer(title,'pointerup',0,70);});assert.equal(title.readOnly,false);assert.equal(press.defaultPrevented,false);assert.deepEqual(f.drags,[]);
 await act(async()=>pointer(f.host.querySelector('.note-title-row')!,'pointerdown'));assert.deepEqual(f.drags,['window-desktop']);
}));
