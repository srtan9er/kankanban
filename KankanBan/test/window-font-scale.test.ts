import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {parse} from 'postcss';
import {readFileSync} from 'node:fs';
import {wheelFontScale,windowFontScale} from '../src/core/window-font-scale.ts';
import {scaleFontSizes} from '../src/themes/font-scale-css.ts';
import {compileTheme} from '../src/themes/compiler.ts';
import {useWindowFontScale} from '../src/webview/useWindowFontScale.ts';
import {prepareEditors} from '../src/webview/drafts.ts';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {emptyViewState,readViewState,freshWindow} from '../src/core/view-state.ts';

test('font wheel accepts both directions and delta modes, clamps and ignores invalid saved values',()=>{
 assert.ok(wheelFontScale(1,-120,0)>1);assert.ok(wheelFontScale(1,120,0)<1);assert.equal(wheelFontScale(.6,120,0),.6);assert.equal(wheelFontScale(2,-120,0),2);
 assert.equal(wheelFontScale(1,-3,1),wheelFontScale(1,-48,0));assert.equal(wheelFontScale(1,NaN,0),1);
 for(const value of [NaN,Infinity,-1,0,3,'1.2',null])assert.equal(windowFontScale(value),1);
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

test('font CSS scales font sizes and shorthand, preserves relative inheritance and all object geometry',async()=>{
 const css='.a{font-size:14px;width:240px;height:120px;left:40px;line-height:1.6}.b{font-size:.9em}.c{font:600 13px/1.8 monospace}.d{font-size:var(--md-font-size)}.e{font-size:100%}.f{font-size:0}.g{font:inherit}.h{font-size:var(--relative)}:root{--relative:.8em}';
 const root=parse(css);scaleFontSizes(root);const after=root.toString();
 assert.match(after,/font-size:calc\(\(14px\) \* var\(--window-font-scale, 1\)\)/);assert.match(after,/font:600 calc\(\(13px\) \* var\(--window-font-scale, 1\)\)\/1.8 monospace/);assert.match(after,/width:240px;height:120px;left:40px;line-height:1.6/);
 for(const original of ['font-size:.9em','font-size:100%','font-size:0','font:inherit','font-size:var(--relative)'])assert.ok(after.includes(original));
 scaleFontSizes(root);assert.equal(root.toString(),after,'recompiling must not multiply twice');
 const compiled=await compileTheme('custom.css',async path=>path==='custom.css'?{kind:'css',content:'.a{font-size:19px;left:80px}'}:null);assert.ok(decodeURIComponent(compiled).includes('var(--window-font-scale, 1)'));assert.ok(decodeURIComponent(compiled).includes('left:80px'));
 const vite=readFileSync(new URL('../vite.config.ts',import.meta.url),'utf8');assert.match(vite,/plugins:\[windowFontScaleCss\(\)\]/);
});

test('font shorthand leaves weight and family variables intact while scaling the actual size',()=>{
 const root=parse(':root{--weight:600;--size:14px;--complete:italic 12px serif}.a{font:var(--weight) var(--size)/1.8 var(--family)}.b{font:var(--complete)}');scaleFontSizes(root);
 assert.ok(root.toString().includes('font:var(--weight) calc((var(--size)) * var(--window-font-scale, 1))/1.8 var(--family)'));
 assert.ok(root.toString().includes('--complete:italic calc((12px) * var(--window-font-scale, 1)) serif'));
 assert.ok(root.toString().includes('font:var(--complete)'));
});

test('Ctrl wheel is captured before canvas handlers and saved by prepare-close even during a burst',async()=>{
 let canvas=0,saves:number[]=[],errors:string[]=[];const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 function Window(){useWindowFontScale('workspace/a',1,async value=>{saves.push(value);},e=>errors.push(e));return createElement('div',{onWheel:()=>canvas++,className:'canvas-viewport'});}
 await act(async()=>root.render(createElement(Window)));try{
  const pane=host.firstElementChild!;for(let i=0;i<3;i++)await act(async()=>pane.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-120})));
  assert.equal(canvas,0);assert.ok(Number(document.documentElement.style.getPropertyValue('--window-font-scale'))>1);
  await act(async()=>prepareEditors());assert.equal(saves.length,1);assert.equal(saves[0],Number(document.documentElement.style.getPropertyValue('--window-font-scale')));
  await act(async()=>pane.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:120})));assert.equal(canvas,1);assert.deepEqual(errors,[]);
 }finally{await act(async()=>root.unmount());host.remove();assert.equal(document.documentElement.style.getPropertyValue('--window-font-scale'),'');}
});

test('font preference failures are visible and retried on close; another window restores its own scale',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);let fail=true;const saved:{id:string;scale:number}[]=[],errors:string[]=[];
 function View({id,scale}:{id:string;scale:number}){useWindowFontScale(id,scale,async value=>{if(fail)throw new Error('disk failed');saved.push({id,scale:value});},e=>errors.push(e));return createElement('div');}
 await act(async()=>root.render(createElement(View,{id:'a',scale:1.2})));try{
  await act(async()=>host.firstElementChild!.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-120})));
  const scale=Number(document.documentElement.style.getPropertyValue('--window-font-scale'));
  await act(async()=>assert.rejects(prepareEditors(),/disk failed/));assert.deepEqual(errors,['Error: disk failed']);
  fail=false;await act(async()=>prepareEditors());assert.deepEqual(saved,[{id:'a',scale}]);
  await act(async()=>root.render(createElement(View,{id:'b',scale:.8})));assert.equal(document.documentElement.style.getPropertyValue('--window-font-scale'),'0.8');
  await act(async()=>root.render(createElement(View,{id:'a',scale})));assert.equal(Number(document.documentElement.style.getPropertyValue('--window-font-scale')),scale);
 }finally{await act(async()=>root.unmount());host.remove();}
});
