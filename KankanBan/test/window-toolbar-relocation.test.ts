import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {PrototypeNote} from '../src/webview/PrototypeNote.tsx';
import {EditMode} from '../src/webview/edit-mode.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {executeAction} from '../src/core/actions.ts';
import {CanvasViewport} from '../src/webview/CanvasViewport.tsx';
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});

async function fixture(editable:boolean,run:(host:HTMLElement,drags:()=>number)=>Promise<void>){
 const session=openSession('/toolbar-relocation',{ops:createMemoryFs().ops}),id=createCard(session,{parentId:null,content:'A body'}),host=document.createElement('div'),root=createRoot(host);host.id='root';document.body.append(host);let drags=0;
 const render=()=>root.render(createElement(EditMode.Provider,{value:{editable,busy:false}},createElement(PrototypeNote,{card:session.state.cards.get(id)!,send:async request=>{if(request.kind==='edit'){executeAction(session,request);render();}return {};},startDrag:()=>{drags++;},children:null,breadcrumb:createElement('nav',{className:'breadcrumb-trail'},'A trail'),menuButton:createElement('button',{'data-test-menu':true},'...'),add:()=>{}})));
 try{await act(async()=>render());await run(host,()=>drags);}finally{await act(async()=>root.unmount());host.remove();}
}

test('card body tools live in the window toolbar before menu and share, preserving three capsule groups',()=>fixture(true,async host=>{
 const toolbar=host.querySelector<HTMLElement>('.note-breadcrumb .note-body-tools')!;assert.ok(toolbar,'the body controls need a window toolbar slot');
 const commands=toolbar.closest('.note-command-tools');assert.ok(commands,'all controls wrap together below the breadcrumb');assert.ok(commands.contains(host.querySelector('.share-card-button')));assert.ok(!commands.contains(host.querySelector('.breadcrumb-trail')));
 const stack=toolbar.querySelector<HTMLElement>('.body-tool-stack')!;assert.equal(stack.style.flexDirection,'row');assert.equal(stack.children.length,3);assert.ok(stack.children[0]!.querySelector('.body-mode-toggle'));assert.ok(stack.children[1]!.querySelector('.body-insert-pill'));assert.ok(stack.children[2]!.querySelector('.ink-pill'));
 assert.ok(toolbar.compareDocumentPosition(host.querySelector('[data-test-menu]')!)&Node.DOCUMENT_POSITION_FOLLOWING);assert.ok(toolbar.compareDocumentPosition(host.querySelector('.share-card-button')!)&Node.DOCUMENT_POSITION_FOLLOWING);
 assert.ok(!host.querySelector('.card-body-editor .body-tool-stack'));assert.equal(document.querySelectorAll('.viewport-ink-toolbar[style*="fixed"]').length,0,'card tools must not leave another floating copy in the document');
}));

test('relocated source, insert and drawing buttons keep their commands and never start a left window drag',()=>fixture(true,async(host,drags)=>{
 const toolbar=host.querySelector<HTMLElement>('.note-body-tools')!;assert.ok(toolbar);const source=toolbar.querySelector<HTMLButtonElement>('.body-mode-toggle')!;
 const press=(target:HTMLElement)=>target.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true,cancelable:true,button:0,buttons:1}));
 await act(async()=>{press(source);source.click();});assert.equal(drags(),0);assert.equal(host.querySelector('.card-body-editor')?.getAttribute('data-editor-mode'),'source');assert.equal(host.querySelector('.card-body-editor')?.getAttribute('data-body-editing'),'true');
 const table=toolbar.querySelector<HTMLButtonElement>('.table-create-button')!;await act(async()=>{press(table);table.click();});assert.ok(host.querySelector('[data-markdown-editor]')!.textContent!.includes('<table_0>'));assert.equal(drags(),0);
 const pen=toolbar.querySelector<HTMLButtonElement>('.ink-pill:not(.body-insert-pill) > button')!;await act(async()=>{press(pen);pen.click();});assert.equal(pen.getAttribute('aria-pressed'),'true');assert.equal(host.querySelector('.doodle-layer')?.getAttribute('data-active'),'true');assert.equal(drags(),0);
 const eraser=pen.nextElementSibling as HTMLButtonElement;await act(async()=>{press(eraser);eraser.click();});assert.equal(eraser.getAttribute('aria-pressed'),'true');assert.equal(pen.getAttribute('aria-pressed'),'false');assert.equal(drags(),0);
}));

test('browse mode has no editing, insertion or drawing entrance in either toolbar or body',()=>fixture(false,async host=>{
 assert.equal(host.querySelector('.body-mode-toggle,.body-insert-pill,.body-tool-stack'),null);assert.equal(document.querySelector('.viewport-ink-toolbar'),null);
}));

test('collapsing the card removes its body toolbar together with the body',()=>fixture(true,async host=>{
 assert.ok(host.querySelector('.note-body-tools .body-tool-stack'));await act(async()=>host.querySelector<HTMLButtonElement>('.note-title-row .collapse')!.click());assert.equal(host.querySelector('.note-body-tools'),null);assert.equal(document.querySelector('.viewport-ink-toolbar'),null);
}));

test('each card window owns only its own source toolbar and editor state',async()=>{
 const session=openSession('/toolbar-windows',{ops:createMemoryFs().ops}),ids=[createCard(session,{parentId:null,content:'First'}),createCard(session,{parentId:null,content:'Second'})],host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{await act(async()=>root.render(createElement('div',{},ids.map(id=>createElement(PrototypeNote,{key:id,card:session.state.cards.get(id)!,send:async()=>({}),children:null,breadcrumb:null,add:()=>{}})))));const notes=host.querySelectorAll('.proto-note');assert.equal(notes.length,2);for(const note of notes)assert.equal(note.querySelectorAll('.note-body-tools .body-tool-stack').length,1);await act(async()=>notes[0]!.querySelector<HTMLButtonElement>('.body-mode-toggle')!.click());assert.equal(notes[0]!.querySelector('.card-body-editor')?.getAttribute('data-editor-mode'),'source');assert.equal(notes[1]!.querySelector('.card-body-editor')?.getAttribute('data-editor-mode'),'visual');}finally{await act(async()=>root.unmount());host.remove();}
});

test('canvas drawing capsule follows the same window toolbar slot without a body floating copy',async()=>{
 const session=openSession('/toolbar-canvas',{ops:createMemoryFs().ops}),id=createCard(session,{parentId:null}),host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const canvas=createElement(CanvasViewport,{parent:id,entries:[],visibleIds:new Set<string>(),renderCard:()=>null,onCommit:async()=>{},onCreate:()=>{},onRebase:async()=>{},nativeDrag:false,dragBindings:{left:'pan' as const,right:'window-desktop' as const,combined:'window-fixed' as const},drawing:{version:1 as const,id:'ink',width:300,height:200,strokes:[]},onDrawing:async()=>{}});
 try{await act(async()=>root.render(createElement(PrototypeNote,{card:session.state.cards.get(id)!,canvas:true,hideBody:true,ordinary:false,send:async()=>({}),children:canvas,breadcrumb:null,add:()=>{}})));assert.equal(host.querySelectorAll('.note-body-tools .ink-pill > button').length,2);assert.equal(document.querySelectorAll('.viewport-ink-toolbar[style*="fixed"]').length,0);assert.ok(!host.querySelector('.canvas-viewport .ink-pill'));}finally{await act(async()=>root.unmount());host.remove();}
});
