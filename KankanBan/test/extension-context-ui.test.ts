import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {counterDefinition} from './fixtures/counter-extension.ts';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {emptyViewState} from '../src/core/view-state.ts';
import {ExtensionWindow} from '../src/webview/ExtensionWindow.tsx';
import {ExtensionManager} from '../src/webview/ExtensionManager.tsx';
import {createExtensionContext} from '../src/webview/extension-context.ts';
import {prepareEditors} from '../src/webview/drafts.ts';
import {gitExtension} from '../src/extensions/git/definition.ts';

function fixture(){const buffer=createBufferedFs();return new WorkspaceController(openSession('/test-extension',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops),[counterDefinition]);}

test('a third definition appears in the manager and renders shared state in two independent window shells',async()=>{
 const c=fixture();await c.attachExtensions();const host=document.createElement('div'),root=createRoot(host);let opened='';
 const render=()=>createElement('div',null,createElement(ExtensionManager,{controller:c,send:r=>c.execute(r),open:id=>{opened=id;}}),...['a','b'].map(key=>createElement(ExtensionWindow,{key,controller:c,windowId:`ext-counter__${key}`,send:r=>c.execute(r),close:()=>{},startDrag:undefined})));
 try{
  await act(async()=>root.render(render()));
  assert.ok(host.querySelector('.extension-list article')?.textContent?.includes('Counter'));
  await act(async()=>host.querySelector('.extension-list article')!.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})));assert.equal(opened,'ext-counter');
  assert.equal(host.querySelectorAll('.extension-note').length,2);
  const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('.note-children>button')];
  assert.equal(buttons().length,2);await act(async()=>buttons()[0]!.click());assert.deepEqual(buttons().map(button=>button.textContent),['1','1']);
  // A parent re-render with fresh callbacks must not dispose the extension's context or restart its view.
  await act(async()=>root.render(render()));await act(async()=>buttons()[1]!.click());assert.deepEqual(buttons().map(button=>button.textContent),['2','2']);
 }finally{await act(async()=>root.unmount());}
});

test('window close preparation, notifications and subscriptions are scoped and released on unmount',async()=>{
 const c=fixture();await c.attachExtensions();let flushes=0,changes=0,cleaned=0;const notices:{id:string;text:string}[]=[];
 const adapter=createExtensionContext({controller:c,definition:counterDefinition,send:r=>c.execute(r),windowId:'scope',close:()=>{},notify:message=>notices.push(message)});
 adapter.context.onBeforeClose(()=>{flushes++;});adapter.context.subscribe(()=>{changes++;});adapter.context.onDispose(()=>{cleaned++;});
 await prepareEditors();assert.equal(flushes,1);adapter.context.notify({id:'progress',text:'one'});adapter.context.notify({id:'progress',text:'two'});assert.equal(notices[0]!.id,notices[1]!.id);
 adapter.dispose();adapter.dispose();const before=changes;
 await prepareEditors();await c.execute({kind:'extension-invoke',id:'counter',method:'increment',args:{}});
 assert.equal(flushes,1);assert.equal(changes,before);assert.equal(cleaned,1);await assert.rejects(adapter.context.invoke('increment'),/关闭/);
});

test('closing a view cancels only its background waiter; the authoritative job still completes',async()=>{
 const buffer=createBufferedFs(),c=new WorkspaceController(openSession('/cancel-wait',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops));let polled!:()=>void;const firstPoll=new Promise<void>(resolve=>{polled=resolve;});
 await c.attachExtensions(async(channel)=>channel==='start'?{jobId:1}:channel==='job'?(polled(),{id:'git',state:'running'}):{});
 const adapter=createExtensionContext({controller:c,definition:gitExtension,send:r=>c.execute(r),windowId:'waiter',close:()=>{}}),request=adapter.context.invoke('fetch');
 await firstPoll;adapter.dispose();await assert.rejects(request,/关闭/);assert.equal(c.hasExtensionJobs,true);
 await c.completeExtension(1,{state:'done',id:'git'});assert.equal(c.hasExtensionJobs,false);assert.equal(c.journal.operations.filter(entry=>entry.operation==='extension-result').length,1);
});
