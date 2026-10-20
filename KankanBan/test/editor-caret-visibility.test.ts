import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEditorCaretFollower,type EditorCaretRect} from '../src/webview/editor-caret-visibility.ts';

const frames=new Map<number,FrameRequestCallback>();let nextFrame=0;
window.requestAnimationFrame=callback=>{const id=++nextFrame;frames.set(id,callback);return id;};
window.cancelAnimationFrame=id=>{frames.delete(id);};
const flushFrame=()=>{const pending=[...frames.values()];frames.clear();for(const callback of pending)callback(0);};
const rect=(left:number,top:number,width:number,height:number)=>new window.DOMRect(left,top,width,height);
function box(element:HTMLElement,bounds:()=>DOMRect,width:number,height:number,scrollWidth=width,scrollHeight=height,left=0,top=0){
 Object.defineProperties(element,{clientWidth:{configurable:true,value:width},clientHeight:{configurable:true,value:height},scrollWidth:{configurable:true,value:scrollWidth},scrollHeight:{configurable:true,value:scrollHeight},clientLeft:{configurable:true,value:left},clientTop:{configurable:true,value:top}});element.getBoundingClientRect=bounds;
}
function fixture(){
 const outside=document.createElement('div'),pane=document.createElement('div'),host=document.createElement('div'),other=document.createElement('input');
 outside.style.overflow='auto';pane.className='card-body-editor';pane.dataset.bodyEditing='true';pane.style.overflow='auto';host.contentEditable='true';host.tabIndex=0;host.textContent='abcdefghij';pane.append(host);outside.append(pane);document.body.append(outside,other);
 box(outside,()=>rect(0,0,500,500),500,500,2000,2000);box(pane,()=>rect(20,30,200,100),200,100,1000,2000);box(host,()=>rect(20-pane.scrollLeft,30-pane.scrollTop,1000,2000),1000,2000);
 let x=240,y=150,reads=0,enabled=true;
 const caret=():EditorCaretRect=>{reads++;return {left:20+x-pane.scrollLeft,top:30+y-pane.scrollTop,width:0,height:20};};
 const follower=createEditorCaretFollower(host,caret,()=>enabled);
 const focus=()=>{host.focus();const range=document.createRange();range.setStart(host.firstChild!,0);range.collapse(true);const selection=document.getSelection()!;selection.removeAllRanges();selection.addRange(range);};focus();
 return {outside,pane,host,other,follower,focus,caret,get reads(){return reads;},setCaret:(left:number,top:number)=>{x=left;y=top;},disable:()=>{enabled=false;},close:()=>{follower.dispose();outside.remove();other.remove();frames.clear();}};
}

test('typing/Enter follow the caret by the minimal local delta on each axis',()=>{
 const f=fixture();try{
  f.follower.request();flushFrame();assert.equal(f.pane.scrollLeft,41);assert.equal(f.pane.scrollTop,70);assert.equal(f.outside.scrollTop,0);assert.equal(document.documentElement.scrollTop,0);
  f.follower.request();flushFrame();assert.equal(f.pane.scrollLeft,41);assert.equal(f.pane.scrollTop,70,'a visible caret must not recenter');
 }finally{f.close();}
});
test('backspace can move the viewport up and left without scrolling its surrounding card',()=>{
 const f=fixture();try{f.pane.scrollLeft=200;f.pane.scrollTop=300;f.setCaret(50,40);f.follower.request();flushFrame();assert.equal(f.pane.scrollLeft,50);assert.equal(f.pane.scrollTop,40);assert.equal(f.outside.scrollLeft,0);assert.equal(f.outside.scrollTop,0);}finally{f.close();}
});
test('requests coalesce and read the restored caret geometry at frame time',()=>{
 const f=fixture();try{f.follower.request();f.follower.request();f.follower.request();assert.equal(f.reads,0);assert.equal(frames.size,1);f.setCaret(30,30);flushFrame();assert.equal(f.reads,1);assert.equal(f.pane.scrollTop,0);assert.equal(f.pane.scrollLeft,0);}finally{f.close();}
});
test('lost focus, disabled callbacks and inactive/readonly editors reject an already queued request',()=>{
 for(const mode of ['focus','disabled','inactive','readonly','selection'] as const){const f=fixture();try{
  f.follower.request();if(mode==='focus')f.other.focus();if(mode==='disabled')f.disable();if(mode==='inactive')f.host.dataset.visualActive='false';if(mode==='readonly')f.host.setAttribute('aria-readonly','true');
  if(mode==='selection'){const text=document.createTextNode('outside');f.other.after(text);const selection=document.getSelection()!,range=document.createRange();range.setStart(text,0);range.collapse(true);selection.removeAllRanges();selection.addRange(range);}
  flushFrame();assert.equal(f.reads,0,mode);assert.equal(f.pane.scrollTop,0,mode);
 }finally{f.close();}}
});

test('window blur cancels a queued frame even when the editor remains the active element',()=>{
 const f=fixture();try{
  assert.equal(document.hasFocus(),true,'host.focus works without a preceding window focus event');
  f.follower.request();assert.equal(frames.size,1);window.dispatchEvent(new Event('blur'));
  assert.equal(document.activeElement,f.host);assert.equal(frames.size,0,'window blur cancels the queued request');
  flushFrame();assert.equal(f.reads,0);assert.equal(f.pane.scrollTop,0);
  f.follower.request();flushFrame();assert.equal(f.pane.scrollTop,70,'a focused document can request again');
 }finally{f.close();}
});

test('document focus is checked again at frame time and before scheduling',()=>{
 const f=fixture(),original=Object.getOwnPropertyDescriptor(document,'hasFocus');try{
  assert.equal(document.hasFocus(),true);f.follower.request();
  Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false});flushFrame();
  assert.equal(document.activeElement,f.host);assert.equal(f.reads,0);assert.equal(f.pane.scrollTop,0);
  f.follower.request();assert.equal(frames.size,0);
 }finally{if(original)Object.defineProperty(document,'hasFocus',original);else Reflect.deleteProperty(document,'hasFocus');f.close();}
});
test('dispose cancels a pending frame, and detached hosts cannot schedule work',()=>{
 const f=fixture();try{f.follower.request();assert.equal(frames.size,1);f.follower.dispose();assert.equal(frames.size,0);f.follower.request();flushFrame();assert.equal(f.reads,0);const detached=createEditorCaretFollower(f.host,f.caret);f.host.remove();detached.request();flushFrame();assert.equal(f.reads,0);detached.dispose();}finally{f.close();}
});
test('nested scroll panes consume their own delta and stop at the card body boundary',()=>{
 const f=fixture(),inner=document.createElement('pre');try{
  inner.style.overflow='auto';f.host.before(inner);inner.append(f.host);box(inner,()=>rect(20,40-f.pane.scrollTop,180,80),180,80,180,600);f.focus();
  f.follower.dispose();const follower=createEditorCaretFollower(f.host,()=>({left:40,top:140-inner.scrollTop-f.pane.scrollTop,width:0,height:20}));
  follower.request();flushFrame();assert.equal(inner.scrollTop,40);assert.equal(f.pane.scrollTop,0);assert.equal(f.outside.scrollTop,0);follower.dispose();
 }finally{f.close();}
});

test('the backward selection head scrolls its descendant pre before the outer body viewport',()=>{
 const f=fixture(),inner=document.createElement('pre');let follower:ReturnType<typeof createEditorCaretFollower>|undefined;try{
  const text=f.host.firstChild!;inner.style.overflow='auto';inner.append(text);f.host.append(inner);
  box(inner,()=>rect(20-f.pane.scrollLeft,40-f.pane.scrollTop,180,80),180,80,800,600);
  document.getSelection()!.setBaseAndExtent(text,8,text,2);f.follower.dispose();
  follower=createEditorCaretFollower(f.host,()=>({left:260-inner.scrollLeft-f.pane.scrollLeft,top:140-inner.scrollTop-f.pane.scrollTop,width:0,height:20}));
  follower.request();flushFrame();assert.equal(inner.scrollLeft,61);assert.equal(inner.scrollTop,40);
  assert.equal(f.pane.scrollLeft,0);assert.equal(f.pane.scrollTop,0);assert.equal(f.outside.scrollTop,0);
  assert.equal(document.getSelection()!.focusOffset,2);assert.equal(document.getSelection()!.anchorOffset,8);
 }finally{follower?.dispose();f.close();}
});

test('an initially offscreen descendant pane reveals its head internally before its parent scrolls',()=>{
 const f=fixture(),inner=document.createElement('pre');let follower:ReturnType<typeof createEditorCaretFollower>|undefined;try{
  const text=f.host.firstChild!;inner.style.overflow='auto';inner.append(text);f.host.append(inner);
  box(inner,()=>rect(20,240-f.pane.scrollTop,180,80),180,80,180,600);
  document.getSelection()!.setBaseAndExtent(text,3,text,3);f.follower.dispose();
  follower=createEditorCaretFollower(f.host,()=>({left:40,top:340-inner.scrollTop-f.pane.scrollTop,height:20}));
  follower.request();flushFrame();assert.equal(inner.scrollTop,40);assert.equal(f.pane.scrollTop,190);
  assert.equal(360-inner.scrollTop-f.pane.scrollTop,inner.getBoundingClientRect().bottom);
  assert.equal(f.outside.scrollTop,0);
 }finally{follower?.dispose();f.close();}
});
test('client boxes exclude borders/scrollbars and intersect clipping ancestors',()=>{
 const f=fixture();try{
  f.outside.style.overflow='hidden';box(f.outside,()=>rect(0,0,200,90),200,90);box(f.pane,()=>rect(20,30,220,120),200,100,1000,2000,2,3);
  f.follower.dispose();const follower=createEditorCaretFollower(f.host,()=>({left:210-f.pane.scrollLeft,top:110-f.pane.scrollTop,width:0,height:20}));
  follower.request();flushFrame();assert.equal(f.pane.scrollLeft,11);assert.equal(f.pane.scrollTop,40);assert.equal(f.outside.scrollTop,0);follower.dispose();
 }finally{f.close();}
});
test('native fallback uses the selection focus for a backward range and a glyph if the collapsed rect is empty',()=>{
 const f=fixture(),prototype=window.Range.prototype,old=Object.getOwnPropertyDescriptor(prototype,'getBoundingClientRect');try{
  f.follower.dispose();Object.defineProperty(prototype,'getBoundingClientRect',{configurable:true,value:function(this:Range){return this.collapsed?rect(0,0,0,0):rect(20+this.startOffset*100-f.pane.scrollLeft,30+this.startOffset*50-f.pane.scrollTop,8,20);}});
  document.getSelection()!.setBaseAndExtent(f.host.firstChild!,8,f.host.firstChild!,2);const follower=createEditorCaretFollower(f.host,()=>null);
  follower.request();flushFrame();assert.equal(f.pane.scrollLeft,1);assert.equal(f.pane.scrollTop,20);assert.equal(document.getSelection()!.focusOffset,2,'measurement never changes the selection');follower.dispose();
 }finally{if(old)Object.defineProperty(prototype,'getBoundingClientRect',old);else Reflect.deleteProperty(prototype,'getBoundingClientRect');f.close();}
});
test('a missing content extent is clamped locally instead of scrolling the document',()=>{
 const f=fixture();try{box(f.pane,()=>rect(20,30,200,100),200,100);f.follower.request();flushFrame();assert.equal(f.pane.scrollTop,0);assert.equal(f.outside.scrollTop,0);assert.equal(document.documentElement.scrollTop,0);}finally{f.close();}
});
