import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,setVisualEditorSelection,getVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {formattedOffsetAtPoint} from '../src/webview/formatted-editor-model.ts';
import {setMarkdownEditorSelection,markdownEditorOffsetAtPoint} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const box=(x:number,y:number,width:number,height:number)=>new window.DOMRect(x,y,width,height);
const key=(editor:HTMLElement,name:string)=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));

async function fixture(kind:'visual'|'source',followCaret:boolean,run:(editor:HTMLElement,pane:HTMLElement,flush:()=>Promise<void>,changes:string[])=>Promise<void>){
 const pane=document.createElement('div');pane.className='preview card-body-editor';pane.style.overflow='auto';document.body.append(pane);
 Object.defineProperties(pane,{clientWidth:{value:300},clientHeight:{value:80},scrollWidth:{value:1000},scrollHeight:{value:2000}});
 pane.getBoundingClientRect=()=>box(10,20,300,80);
 const root=createRoot(pane),changes:string[]=[],frames=new Map<number,FrameRequestCallback>();let serial=0;
 const oldRequest=window.requestAnimationFrame,oldCancel=window.cancelAnimationFrame,prototype=window.Range.prototype;
 const oldRect=prototype.getBoundingClientRect;
 window.requestAnimationFrame=callback=>{frames.set(++serial,callback);return serial;};window.cancelAnimationFrame=id=>{frames.delete(id);};
 prototype.getBoundingClientRect=function(this:Range){
  const parent=this.startContainer.nodeType===1?this.startContainer as Element:this.startContainer.parentElement,editor=parent?.closest<HTMLElement>('[data-markdown-editor]');
  if(!editor)return box(0,0,0,0);
  const at=kind==='visual'?formattedOffsetAtPoint(editor,this.startContainer,this.startOffset)??0:markdownEditorOffsetAtPoint(editor,this.startContainer,this.startOffset);
  return box(26,20+Math.floor(at/10)*20-pane.scrollTop,0,20);
 };
 const flush=async()=>{for(let round=0;frames.size&&round<8;round++){const current=[...frames.values()];frames.clear();await act(async()=>current.forEach(callback=>callback(round*16)));}assert.equal(frames.size,0);};
 function Harness(){const [value,setValue]=useState('abcdefghij'.repeat(20));return createElement(MarkdownEditorPreferences.Provider,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,followCaret}},createElement(kind==='visual'?VisualBodyEditor:MarkdownEditor,{value,onChange:(next:string)=>{changes.push(next);setValue(next);}}));}
 try{await act(async()=>root.render(createElement(Harness)));const editor=pane.querySelector<HTMLElement>('[data-markdown-editor]')!;editor.focus();await run(editor,pane,flush,changes);}
 finally{await act(async()=>root.unmount());pane.remove();window.requestAnimationFrame=oldRequest;window.cancelAnimationFrame=oldCancel;if(oldRect)prototype.getBoundingClientRect=oldRect;else delete (prototype as {getBoundingClientRect?:unknown}).getBoundingClientRect;}
}
const select=(kind:'visual'|'source',editor:HTMLElement,at:number)=>kind==='visual'?setVisualEditorSelection(editor,at):setMarkdownEditorSelection(editor,at);

for(const kind of ['visual','source'] as const){
 test(`${kind}: Enter at the bottom and subsequent deletion keep the caret visible`,()=>fixture(kind,true,async(editor,pane,flush,changes)=>{
  await act(async()=>select(kind,editor,40));await flush();assert.equal(pane.scrollTop,0,'moving selection alone does not scroll');
  await act(async()=>key(editor,'Enter'));await flush();
  assert.ok(pane.scrollTop>0,'the new line is inside the local viewport');assert.equal(changes.length,1);
  assert.ok(document.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom<=100);
  const node=document.getSelection()!.focusNode;assert.ok(node&&editor.contains(node));
  pane.scrollTop=0;await act(async()=>select(kind,editor,110));
  if(kind==='visual')await act(async()=>key(editor,'Backspace'));
  else await act(async()=>{const selection=document.getSelection()!,text=selection.focusNode as Text;editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,inputType:'deleteContentBackward'}));text.deleteData(selection.focusOffset-1,1);setMarkdownEditorSelection(editor,109);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));});
  await flush();assert.ok(document.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom<=100,'deletion follows the actual caret after the edit');assert.equal(changes.length,2);
  if(kind==='visual')assert.equal(getVisualEditorSelection(editor).offset,109);
  pane.scrollTop=0;await act(async()=>select(kind,editor,80));
  await act(async()=>{
   const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'新'});editor.dispatchEvent(event);
   if(!event.defaultPrevented){const selection=document.getSelection()!,text=selection.focusNode as Text;text.insertData(selection.focusOffset,'新');setMarkdownEditorSelection(editor,81);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'insertText',data:'新'}));}
  });
  await flush();assert.ok(document.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom<=100,'ordinary typing follows the actual caret');assert.equal(changes.length,3);
 }));
 test(`${kind}: caret following can be disabled and does not steal focus`,()=>fixture(kind,false,async(editor,pane,flush)=>{
  await act(async()=>select(kind,editor,30));await act(async()=>key(editor,'Enter'));await flush();assert.equal(pane.scrollTop,0);
 }));
 test(`${kind}: leaving the editor before a queued scroll cancels the jump`,()=>fixture(kind,true,async(editor,pane,flush)=>{
  await act(async()=>select(kind,editor,30));await act(async()=>key(editor,'Enter'));
  const outside=document.createElement('button');document.body.append(outside);outside.focus();await flush();assert.equal(pane.scrollTop,0);assert.equal(document.activeElement,outside);outside.remove();
 }));
}
