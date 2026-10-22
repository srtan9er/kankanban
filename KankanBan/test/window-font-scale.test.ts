import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {readFileSync} from 'node:fs';
import {wheelFontScale,windowFontScale} from '../src/core/window-font-scale.ts';
import {compileTheme} from '../src/themes/compiler.ts';
import {useWindowFontScale} from '../src/webview/useWindowFontScale.ts';
import {applyWindowScale,clearWindowScale,currentWindowScale} from '../src/webview/window-scale.ts';
import {prepareEditors} from '../src/webview/drafts.ts';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {emptyViewState,readViewState,freshWindow} from '../src/core/view-state.ts';
import {MESSAGE_EVENT,type MessageInput} from '../src/webview/messages.ts';

test('the window scale changes the entire layout, not a second independent font multiplier',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 function Page(){useWindowFontScale('layout',1.5,async()=>{},()=>{});return createElement('div',{style:{fontSize:14,lineHeight:'20px',padding:12,width:240}});}
 await act(async()=>root.render(createElement(Page)));try{
  assert.equal(document.documentElement.style.zoom,'1.5');
  assert.equal(document.documentElement.style.getPropertyValue('--window-font-scale'),'');
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('font wheel accepts both directions and delta modes, clamps and ignores invalid saved values',()=>{
 assert.ok(wheelFontScale(1,-120,0)>1);assert.ok(wheelFontScale(1,120,0)<1);assert.equal(wheelFontScale(.6,120,0),.6);assert.equal(wheelFontScale(2,-120,0),2);
 assert.equal(wheelFontScale(1,-3,1),wheelFontScale(1,-48,0));assert.equal(wheelFontScale(1,NaN,0),1);
 for(const value of [NaN,Infinity,-1,0,3,'1.2',null])assert.equal(windowFontScale(value),1);
});

test('page feedback reports manual resize and zoom but not automatic expand/collapse resize',async()=>{
 const host=document.createElement('div'),root=createRoot(host),messages:MessageInput[]=[];document.body.append(host);
 const receive=(event:Event)=>messages.push((event as CustomEvent<MessageInput>).detail);window.addEventListener(MESSAGE_EVENT,receive);
 function Page(){useWindowFontScale('messages',1,async()=>{},()=>{});return createElement('div');}
 try{
  await act(async()=>root.render(createElement(Page)));assert.equal(messages.length,0);
  await act(async()=>window.dispatchEvent(new window.Event('resize')));assert.equal(messages.length,0,'restoring/expanding native bounds is silent');
  for(let n=0;n<3;n++)await act(async()=>host.firstElementChild!.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-120})));
  assert.ok(messages.length>=1,'wheel scaling reports actual applied scale and viewport dimensions');
  assert.equal(new Set(messages.map(item=>item.id)).size,1);assert.match(messages.at(-1)!.text,/%.*\d+ × \d+/);
  const before=messages.length;
  await act(async()=>window.dispatchEvent(new window.Event('resize')));assert.equal(messages.length,before,'automatic bounds changes do not create or renew feedback');
  document.documentElement.classList.add('resizing-note');
  await act(async()=>window.dispatchEvent(new window.Event('resize')));assert.equal(messages.length,before+1,'manual drag still updates continuously');
  document.documentElement.classList.remove('resizing-note');
  await act(async()=>document.dispatchEvent(new window.CustomEvent('kkb:window-operation',{detail:{operation:'resize'}})));assert.equal(messages.length,before+2,'release reports the final size after native resize completes');
  await act(async()=>document.dispatchEvent(new window.CustomEvent('kkb:window-operation',{detail:{operation:'mode',key:'collapsed',value:false}})));assert.equal(messages.length,before+2);
  assert.equal(messages.at(-1)!.id,messages[0]!.id,'resize updates the same page message');
 }finally{document.documentElement.classList.remove('resizing-note');window.removeEventListener(MESSAGE_EVENT,receive);await act(async()=>root.unmount());host.remove();}
});

test('separate expansions and manager persist font sizes without content or collaboration changes',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),session=openSession('/font-test',{ops:buffer.ops}),id=createCard(session,{parentId:null,title:'Same card'}),c=new WorkspaceController(session,emptyViewState(),buffer,toAsync(disk.ops));
 const before=session.events.length;const operations=()=>disk.ops.exists('/font-test/.kkb/operations.jsonl')?disk.ops.readFile('/font-test/.kkb/operations.jsonl'):'';
 await c.execute({kind:'signature',name:'Test'});const log=operations();
 for(const [windowId,scale] of [[id+'__a',1.3],[id+'__b',.8],['main',1.1],['ext-git__one',1.5]] as const)await c.execute({kind:'window-font-scale',windowId,scale});
 const restored=readViewState(session.root,disk.ops);assert.deepEqual(restored.windowFontScales,{[id+'__a']:1.3,[id+'__b']:.8,main:1.1,'ext-git__one':1.5});assert.equal(session.events.length,before);assert.equal(operations(),log);
 assert.equal(freshWindow(restored,id).view.windowFontScales?.[id+'__a'],1.3);
 for(const scale of [0,NaN,Infinity,10])await assert.rejects(c.execute({kind:'window-font-scale',windowId:'main',scale}));
 const raw=JSON.parse(disk.ops.readFile('/font-test/.kkb/view-state.json'));raw.windowFontScales={...raw.windowFontScales,bad:5,invalid:'1.2'};disk.ops.writeFile('/font-test/.kkb/view-state.json',JSON.stringify(raw));
 assert.equal(readViewState(session.root,disk.ops).windowFontScales?.main,1.1);assert.equal(readViewState(session.root,disk.ops).windowFontScales?.bad,undefined);
});

test('themes keep original font, line-height and layout units; page zoom handles all of them together',async()=>{
 const css='.a{font-size:19px;line-height:24px;left:80px;padding:12px;font:600 13px/1.8 var(--family)}';
 const compiled=await compileTheme('custom.css',async path=>path==='custom.css'?{kind:'css',content:css}:null);
 assert.ok(decodeURIComponent(compiled).includes(css));assert.ok(!compiled.includes('window-font-scale'));
 const vite=readFileSync(new URL('../vite.config.ts',import.meta.url),'utf8');assert.ok(!vite.includes('windowFontScaleCss'));
});

test('desktop scale uses serialized native zoom, keeps only the latest pending value and surfaces failure',async()=>{
 const globalRecord=globalThis as unknown as Record<string,unknown>,previous=globalRecord.__TAURI_INTERNALS__,windowRecord=window as unknown as Record<string,unknown>,previousWindow=windowRecord.__TAURI_INTERNALS__;
 const calls:number[]=[];let release:(()=>void)|undefined,fail=false;
 globalRecord.__TAURI_INTERNALS__={invoke:async(command:string,args:{scale:number})=>{assert.equal(command,'set_window_scale');calls.push(args.scale);if(fail)throw new Error('zoom failed');if(args.scale===1.1)await new Promise<void>(resolve=>{release=resolve;});}};
 windowRecord.__TAURI_INTERNALS__=globalRecord.__TAURI_INTERNALS__;
 clearWindowScale();try{
  const first=applyWindowScale(1.1);await new Promise(resolve=>setImmediate(resolve));assert.ok(release);
  const obsolete=applyWindowScale(1.2),last=applyWindowScale(1.5);release!();await Promise.all([first,obsolete,last]);assert.deepEqual(calls,[1.1,1.5]);assert.equal(currentWindowScale(),1.5);assert.equal(document.documentElement.style.zoom,'');
  fail=true;await assert.rejects(applyWindowScale(1.8),/zoom failed/);assert.equal(currentWindowScale(),1.5);
  fail=false;await applyWindowScale(1.8);assert.equal(currentWindowScale(),1.8);
 }finally{clearWindowScale();if(previous===undefined)delete globalRecord.__TAURI_INTERNALS__;else globalRecord.__TAURI_INTERNALS__=previous;if(previousWindow===undefined)delete windowRecord.__TAURI_INTERNALS__;else windowRecord.__TAURI_INTERNALS__=previousWindow;}
});

test('Ctrl wheel is captured before canvas handlers and saved by prepare-close even during a burst',async()=>{
 let canvas=0,saves:number[]=[],errors:string[]=[];const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 function Window(){useWindowFontScale('workspace/a',1,async value=>{saves.push(value);},e=>errors.push(e));return createElement('div',{onWheel:()=>canvas++,className:'canvas-viewport'});}
 await act(async()=>root.render(createElement(Window)));try{
  const pane=host.firstElementChild!;for(let i=0;i<3;i++)await act(async()=>pane.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-120})));
  assert.equal(canvas,0);assert.ok(Number(document.documentElement.style.getPropertyValue('--window-scale'))>1);
  await act(async()=>prepareEditors());assert.equal(saves.length,1);assert.equal(saves[0],Number(document.documentElement.style.getPropertyValue('--window-scale')));
  await act(async()=>pane.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:120})));assert.equal(canvas,1);assert.deepEqual(errors,[]);
 }finally{await act(async()=>root.unmount());host.remove();assert.equal(document.documentElement.style.getPropertyValue('--window-scale'),'');}
});

test('font preference failures are visible and retried on close; another window restores its own scale',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);let fail=true;const saved:{id:string;scale:number}[]=[],errors:string[]=[];
 function View({id,scale}:{id:string;scale:number}){useWindowFontScale(id,scale,async value=>{if(fail)throw new Error('disk failed');saved.push({id,scale:value});},e=>errors.push(e));return createElement('div');}
 await act(async()=>root.render(createElement(View,{id:'a',scale:1.2})));try{
  await act(async()=>host.firstElementChild!.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-120})));
  const scale=Number(document.documentElement.style.getPropertyValue('--window-scale'));
  await act(async()=>assert.rejects(prepareEditors(),/disk failed/));assert.deepEqual(errors,['Error: disk failed']);
  fail=false;await act(async()=>prepareEditors());assert.deepEqual(saved,[{id:'a',scale}]);
  await act(async()=>root.render(createElement(View,{id:'b',scale:.8})));assert.equal(document.documentElement.style.getPropertyValue('--window-scale'),'0.8');
  await act(async()=>root.render(createElement(View,{id:'a',scale})));assert.equal(Number(document.documentElement.style.getPropertyValue('--window-scale')),scale);
 }finally{await act(async()=>root.unmount());host.remove();}
});
