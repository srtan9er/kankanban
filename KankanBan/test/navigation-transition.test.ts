import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceApp} from '../src/webview/WorkspaceApp.tsx';
import {WorkspaceController,type Request} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {emptyViewState,windowViewFor} from '../src/core/view-state.ts';
import {registerEditor} from '../src/webview/drafts.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},requestAnimationFrame:(fn:(time:number)=>void)=>setTimeout(()=>fn(0),0),cancelAnimationFrame:(id:ReturnType<typeof setTimeout>)=>clearTimeout(id),OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const deferred=()=>{let resolve!:()=>void,reject!:(error:Error)=>void;const promise=new Promise<void>((done,fail)=>{resolve=done;reject=fail;});return {promise,resolve,reject};};
async function fixture(run:(f:{host:HTMLElement;c:WorkspaceController;parent:string;a:string;b:string;pending:{action:Request;gate:ReturnType<typeof deferred>}[]})=>Promise<void>){
 const buffer=createBufferedFs(),session=openSession('/navigation',{ops:buffer.ops});
 const parent=createCard(session,{parentId:null,title:'Parent',content:'Parent document'}),a=createCard(session,{parentId:parent,title:'Alpha',content:'Alpha document'}),b=createCard(session,{parentId:parent,title:'Beta',content:'Beta document'});
 const view=emptyViewState();view.windows[parent]={...windowViewFor(view,parent),focusId:a};
 const c=new WorkspaceController(session,view,buffer,toAsync(createMemoryFs().ops)),host=document.createElement('div'),root=createRoot(host),pending:{action:Request;gate:ReturnType<typeof deferred>}[]=[];
 document.body.append(host);
 try{
  await act(async()=>root.render(createElement(WorkspaceApp,{controller:c,cardId:parent,request:async action=>{if(action.kind!=='view')return c.execute(action);const gate=deferred();pending.push({action,gate});await gate.promise;return {};}})));
  await run({host,c,parent,a,b,pending});
 }finally{for(const item of pending)item.gate.resolve();await act(async()=>root.unmount());host.remove();}
}
const title=(host:HTMLElement)=>host.querySelector('.proto-note input.title')?.getAttribute('value');
const back=async(host:HTMLElement)=>act(async()=>host.querySelector<HTMLButtonElement>('.breadcrumb-back')!.click());
const enter=async(host:HTMLElement,id:string)=>act(async()=>host.querySelector(`[data-card-id="${id}"]`)!.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})));

test('clicking the current breadcrumb does not flush editors or persist the same focus again',()=>fixture(async f=>{
 let preparations=0;const prepare=()=>{preparations++;};document.addEventListener('kkb:prepare-close',prepare);
 try{
  await act(async()=>f.host.querySelector<HTMLButtonElement>('.breadcrumb-trail [aria-current="page"]')!.click());
  assert.equal(preparations,0);assert.equal(f.pending.length,0);assert.equal(title(f.host),'Alpha');
 }finally{document.removeEventListener('kkb:prepare-close',prepare);}
}));

test('an older navigation acknowledgement cannot flash its card after a newer navigation',()=>fixture(async f=>{
 await back(f.host);assert.equal(title(f.host),'Parent');assert.equal(f.pending.length,1);
 await enter(f.host,f.b);assert.equal(title(f.host),'Beta');assert.equal(f.pending.length,2);
 await act(async()=>{await f.c.execute(f.pending[0]!.action);f.pending[0]!.gate.resolve();});
 assert.equal(title(f.host),'Beta','acknowledging Parent must not replace Beta');
 assert.match(f.host.querySelector('.card-body-editor')!.textContent??'',/Beta document/);
 await act(async()=>{await f.c.execute(f.pending[1]!.action);f.pending[1]!.gate.resolve();});
 assert.equal(title(f.host),'Beta');
}));

test('latest navigation wins when editor preparation for an earlier click finishes late',()=>fixture(async f=>{
 const gate=deferred();let calls=0;
 const prepare=(event:Event)=>{if(++calls===1)registerEditor(event,gate.promise);};document.addEventListener('kkb:prepare-close',prepare);
 try{
  await back(f.host);assert.equal(title(f.host),'Alpha');
  const rootButton=Array.from(f.host.querySelectorAll<HTMLButtonElement>('.breadcrumb-trail button')).find(button=>button.textContent==='Parent')!;
  await act(async()=>rootButton.click());assert.equal(title(f.host),'Parent');
  await enter(f.host,f.b);assert.equal(title(f.host),'Beta');
  await act(async()=>gate.resolve());assert.equal(title(f.host),'Beta','late preparation must not restore the earlier destination');
 }finally{document.removeEventListener('kkb:prepare-close',prepare);gate.resolve();}
}));

test('clicking the currently visible card cancels an earlier navigation still waiting for a save',()=>fixture(async f=>{
 const gate=deferred();let calls=0;
 const prepare=(event:Event)=>{if(++calls===1)registerEditor(event,gate.promise);};document.addEventListener('kkb:prepare-close',prepare);
 try{
  await back(f.host);assert.equal(title(f.host),'Alpha');
  await act(async()=>f.host.querySelector<HTMLButtonElement>('.breadcrumb-trail [aria-current="page"]')!.click());
  await act(async()=>gate.resolve());assert.equal(title(f.host),'Alpha');
  assert.ok(f.pending.every(item=>item.action.kind==='view'&&item.action.focus===f.a));
 }finally{document.removeEventListener('kkb:prepare-close',prepare);gate.resolve();}
}));

test('failed editor preparation preserves the current card and does not request a focus change',()=>fixture(async f=>{
 const prepare=(event:Event)=>registerEditor(event,Promise.reject(new Error('save blocked')));document.addEventListener('kkb:prepare-close',prepare);
 try{
  await back(f.host);assert.equal(title(f.host),'Alpha');assert.equal(f.pending.length,0);
  assert.match(f.host.textContent??'',/save blocked/);
 }finally{document.removeEventListener('kkb:prepare-close',prepare);}
}));

test('failed latest navigation restores the acknowledged focus and reports its error',()=>fixture(async f=>{
 await back(f.host);assert.equal(title(f.host),'Parent');
 await act(async()=>f.pending[0]!.gate.reject(new Error('view write failed')));
 assert.equal(title(f.host),'Alpha');assert.match(f.host.textContent??'',/view write failed/);
}));

test('a pending navigation cannot keep displaying a deleted destination',()=>fixture(async f=>{
 await back(f.host);await enter(f.host,f.b);assert.equal(title(f.host),'Beta');
 await act(async()=>{await f.c.execute({kind:'delete',id:f.b});});
 assert.equal(title(f.host),'Parent');assert.doesNotMatch(f.host.querySelector('.card-body-editor')!.textContent??'',/Beta document/);
}));

test('an obsolete navigation failure does not interrupt or report an error for the newer destination',()=>fixture(async f=>{
 await back(f.host);await enter(f.host,f.b);
 await act(async()=>f.pending[0]!.gate.reject(new Error('obsolete view failure')));
 assert.equal(title(f.host),'Beta');assert.doesNotMatch(f.host.textContent??'',/obsolete view failure/);
 await act(async()=>{await f.c.execute(f.pending[1]!.action);f.pending[1]!.gate.resolve();});
 assert.equal(title(f.host),'Beta');
}));
