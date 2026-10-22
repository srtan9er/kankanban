import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {JSDOM} from 'jsdom';
import ts from 'typescript';
import {PrototypeNote} from '../src/webview/PrototypeNote.tsx';
import {EditMode} from '../src/webview/edit-mode.ts';
import {ImageToolbar} from '../src/webview/ImageToolbar.tsx';
import {InkPill} from '../src/webview/Ink.tsx';
import {BodyInsertPill} from '../src/webview/BodyTools.tsx';
import {openSession,createCard} from '../src/core/workspace.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});

test('window pin, close, mode and sharing use library icons while keeping their actions',async()=>{
 const session=openSession('/character-icons',{ops:createMemoryFs().ops}),id=createCard(session,{parentId:null}),host=document.createElement('div'),root=createRoot(host),requests:unknown[]=[];document.body.append(host);let closes=0,toggles=0;
 try{await act(async()=>root.render(createElement(EditMode.Provider,{value:{editable:true,busy:false,toggle:()=>{toggles++;}}},createElement(PrototypeNote,{card:session.state.cards.get(id)!,send:async request=>{requests.push(request);return {};},close:()=>{closes++;},add:()=>{},children:null,breadcrumb:null,menuButton:createElement('button',{'data-test-menu':true},'Menu')}))));
  const icon=(selector:string)=>host.querySelector(selector+' svg')?.getAttribute('data-icon');assert.equal(icon('.pin'),'pinOff');assert.equal(icon('.close'),'close');assert.equal(icon('.toggle'),'pencil');assert.equal(icon('.share-card-button'),'share');assert.ok(host.querySelector('.window-control-group.toolbar-capsule'));assert.ok(host.querySelector('.card-action-tools.toolbar-capsule'));
  await act(async()=>host.querySelector<HTMLButtonElement>('.pin')!.click());assert.equal(icon('.pin'),'pin');assert.equal(host.querySelector('.pin')!.getAttribute('aria-pressed'),'true');await act(async()=>host.querySelector<HTMLButtonElement>('.toggle')!.click());assert.equal(toggles,1);await act(async()=>host.querySelector<HTMLButtonElement>('.share-card-button')!.click());assert.ok(requests.some(request=>(request as {kind:string}).kind==='share-export'));await act(async()=>host.querySelector<HTMLButtonElement>('.close')!.click());assert.equal(closes,1);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('insertion, drawing and each image-layout row select the same capsule treatment',()=>{
 const markup=renderToStaticMarkup(createElement('div',null,createElement(BodyInsertPill,{onImages:()=>{},onTable:()=>{}}),createElement(InkPill,{mode:null,toggle:()=>{}}),createElement(ImageToolbar,{layout:'inline',busy:false,choose:()=>{}}))),dom=new JSDOM(markup);
 try{for(const group of dom.window.document.querySelectorAll('.ink-pill,.image-tool-row'))assert.equal(group.classList.contains('toolbar-capsule'),true,group.className);}finally{dom.window.close();}
});

test('capsule geometry shares the configured card radius while its inner buttons stay joined',()=>{
 const file=new URL('../src/webview/toolbar-capsules.css',import.meta.url),css=existsSync(file)?readFileSync(file,'utf8'):'';
 const dom=new JSDOM('<style>'+css+'</style><div id="root" style="--card-radius:0px"><div class="toolbar-capsule"><button><svg></svg></button><button aria-pressed="true"><svg></svg></button></div></div>');
 try{const group=dom.window.getComputedStyle(dom.window.document.querySelector('.toolbar-capsule')!);assert.equal(group.borderRadius,'var(--card-radius,10px)');assert.equal(group.display,'inline-flex');for(const button of dom.window.document.querySelectorAll('button')){const style=dom.window.getComputedStyle(button);assert.equal(style.borderRadius,'0px');assert.equal(style.alignItems,'center');assert.equal(style.justifyContent,'center');}}finally{dom.window.close();}
});

test('remaining UI action icons are not font characters; prose punctuation stays separate',()=>{
 const forbidden=/[×✕✖✎◉●↗←＋⌕▱✓▸]/u;
 for(const file of ['PrototypeNote.tsx','WorkspaceApp.tsx','BreadcrumbTrail.tsx','CardWindow.tsx','ContextMenu.tsx','../extensions/git/GitPanel.tsx']){
  const source=readFileSync(new URL('../src/webview/'+file,import.meta.url),'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),found:string[]=[];
  const visit=(node:ts.Node)=>{if(ts.isJsxText(node)&&forbidden.test(node.text))found.push(node.text.trim());if(ts.isStringLiteral(node)&&forbidden.test(node.text)&&node.text.length<=3)found.push(node.text);ts.forEachChild(node,visit);};visit(ast);assert.deepEqual(found,[],file+' retains character artwork');
 }
});
