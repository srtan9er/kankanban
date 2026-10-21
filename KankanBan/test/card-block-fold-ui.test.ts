import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceApp} from '../src/webview/WorkspaceApp.tsx';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {createCard,openSession} from '../src/core/workspace.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {VisualBodyEditor,setVisualEditorSelection,getVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {CardBlockFolding} from '../src/webview/MarkdownBlockFolds.tsx';
import type {CardBlockFolds} from '../src/core/block-folds.ts';
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});

test('a block click shares its saved disclosure across card windows and reopening without changing content',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),session=openSession('/shared-folds',{ops:buffer.ops}),id=createCard(session,{parentId:null,title:'Quote',content:'> First\n> Last'}),c=new WorkspaceController(session,emptyViewState(),buffer,toAsync(disk.ops));
 const hosts=[document.createElement('div'),document.createElement('div')],roots=hosts.map(host=>{document.body.append(host);return createRoot(host);});
 try{
  await act(async()=>{roots.forEach(root=>root.render(createElement(WorkspaceApp,{controller:c,cardId:id})));});
  const count=session.events.length;
  await act(async()=>hosts[0]!.querySelector<HTMLElement>('[data-block-kind="quote"] .rich-image-text')!.click());
  for(const host of hosts)assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'false');
  assert.equal(session.events.length,count);assert.equal(readViewState('/shared-folds',disk.ops).cardBlockFolds?.[id]?.['blockquote:0'],false);
  await act(async()=>hosts[1]!.querySelector<HTMLButtonElement>('.markdown-block-toggle')!.click());
  for(const host of hosts)assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'true');
  await act(async()=>roots[0]!.render(null));await act(async()=>roots[0]!.render(createElement(WorkspaceApp,{controller:c,cardId:id})));
  assert.equal(hosts[0]!.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'true');
 }finally{await act(async()=>roots.forEach(root=>root.unmount()));hosts.forEach(host=>host.remove());}
});

test('IME commits in a later code line keep its expansion and source caret',async()=>{
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>();document.body.append(host);let value='```\nFirst\nLast\n```';
 const render=()=>root.render(createElement(VisualBodyEditor,{ref,id:'code',value,onChange:next=>{value=next;render();}}));
 try{
  await act(async()=>render());await act(async()=>host.querySelector<HTMLElement>('[data-block-kind="code"] .rich-image-text')!.click());
  await act(async()=>setVisualEditorSelection(ref.current!,value.indexOf('Last')+4));
  for(const data of ['字','文']){
   await act(async()=>{ref.current!.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));ref.current!.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data}));});
   assert.equal(host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'false');
  }
  assert.equal(value,'```\nFirst\nLast字文\n```');assert.equal(getVisualEditorSelection(ref.current!).offset,value.indexOf('\n```'));
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('failed fold persistence restores the prior disclosure and shows the save error',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{
  await act(async()=>root.render(createElement(CardBlockFolding.Provider,{value:{cards:{},contentOf:()=>'> First\n> Last',save:async()=>{throw new Error('fold save failed');}}},createElement(VisualBodyEditor,{id:'quote',value:'> First\n> Last',onChange:()=>{}}))));
  await act(async()=>host.querySelector<HTMLElement>('[data-block-kind="quote"] .rich-image-text')!.click());
  assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'true');
  assert.match(host.textContent??'',/fold save failed/);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('an older fold acknowledgement does not replace a newer local collapse',async()=>{
 const host=document.createElement('div'),root=createRoot(host),pending:(()=>void)[]=[];document.body.append(host);let cards:CardBlockFolds={};
 const render=()=>root.render(createElement(CardBlockFolding.Provider,{value:{cards,contentOf:()=>'> First\n> Last',save:async()=>new Promise<void>(resolve=>pending.push(resolve))}},createElement(VisualBodyEditor,{id:'quote',value:'> First\n> Last',onChange:()=>{}})));
 try{
  await act(async()=>render());await act(async()=>host.querySelector<HTMLElement>('[data-block-kind="quote"] .rich-image-text')!.click());
  await act(async()=>host.querySelector<HTMLButtonElement>('.markdown-block-toggle')!.click());assert.equal(pending.length,2);
  await act(async()=>{cards={quote:{'blockquote:0':false}};render();pending[0]!();});
  assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'true');
  await act(async()=>{cards={quote:{'blockquote:0':true}};render();pending[1]!();});
  assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'true');
 }finally{pending.forEach(resolve=>resolve());await act(async()=>root.unmount());host.remove();}
});
