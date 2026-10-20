import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const key=(element:HTMLElement,name:string)=>element.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));

test('visual editing supplies a caret drawing position at the first text boundary and after joining lines, without changing source',async()=>{
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),frames=new Map<number,FrameRequestCallback>(),changes:string[]=[];document.body.append(host);
 const rangePrototype=window.Range.prototype,request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame,nativeBox=HTMLElement.prototype.getBoundingClientRect,nativeRect=rangePrototype.getBoundingClientRect;let serial=0,value='one\ntwo',active=true;
 window.requestAnimationFrame=callback=>{frames.set(++serial,callback);return serial;};window.cancelAnimationFrame=id=>{frames.delete(id);};
 HTMLElement.prototype.getBoundingClientRect=function(){return this.matches('[data-visual-editor]')?new window.DOMRect(100,20,500,400):nativeBox.call(this);};
 rangePrototype.getBoundingClientRect=function(){return this.collapsed?new window.DOMRect(0,0,0,0):new window.DOMRect(116+this.startOffset*8,30,Math.max(1,this.endOffset-this.startOffset)*8,24);};
 const flush=async()=>{for(let step=0;frames.size&&step<12;step++){const batch=[...frames.values()];frames.clear();await act(async()=>batch.forEach(callback=>callback(step*16)));}assert.equal(frames.size,0);};
 const render=()=>root.render(createElement(VisualBodyEditor,{ref,value,active,onChange:next=>{value=next;changes.push(next);render();}}));
 const select=async(start:number,end=start)=>{await act(async()=>{setVisualEditorSelection(ref.current!,start,end);document.dispatchEvent(new Event('selectionchange'));});await flush();};
 try{
  await act(async()=>render());ref.current!.focus();await select(0);
  assert.equal(ref.current!.dataset.visualCaretVisible,'true');assert.ok(parseFloat(ref.current!.style.getPropertyValue('--visual-caret-height'))>0);assert.deepEqual(changes,[]);
  await select(4);await act(async()=>key(ref.current!,'Backspace'));await flush();
  assert.equal(value,'onetwo');assert.equal(getVisualEditorSelection(ref.current!).offset,3);assert.equal(document.activeElement,ref.current);
  assert.equal(ref.current!.dataset.visualCaretVisible,'true');assert.ok(parseFloat(ref.current!.style.getPropertyValue('--visual-caret-x'))>16,'joined line caret uses the glyph end rather than the paragraph origin');
  await act(async()=>ref.current!.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'X'})));await flush();assert.equal(value,'oneXtwo');assert.equal(getVisualEditorSelection(ref.current!).offset,4);assert.equal(ref.current!.dataset.visualCaretVisible,'true');
  await act(async()=>ref.current!.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true})));await flush();assert.equal(value,'onetwo');assert.equal(getVisualEditorSelection(ref.current!).offset,3);assert.equal(ref.current!.dataset.visualCaretVisible,'true');
  await select(0,3);assert.notEqual(ref.current!.dataset.visualCaretVisible,'true');
  await select(0);const outside=document.createElement('button');document.body.append(outside);outside.focus();await flush();assert.notEqual(ref.current!.dataset.visualCaretVisible,'true');outside.remove();
  ref.current!.focus();await select(0);active=false;await act(async()=>render());await flush();assert.notEqual(ref.current!.dataset.visualCaretVisible,'true');
 }finally{await act(async()=>root.unmount());host.remove();window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;HTMLElement.prototype.getBoundingClientRect=nativeBox;if(nativeRect)rangePrototype.getBoundingClientRect=nativeRect;else delete (rangePrototype as {getBoundingClientRect?:unknown}).getBoundingClientRect;}
});
