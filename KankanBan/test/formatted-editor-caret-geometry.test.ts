import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {formattedCaretRect,formattedDOMRange,setFormattedDOMRange,type FormattedRange} from '../src/webview/formatted-editor-model.ts';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const at=(offset:number):FormattedRange=>({start:offset,end:offset,backward:false,inside:true});
const rect=(x:number,y=30,width=0,height=24)=>new window.DOMRect(x,y,width,height);
function geometry(measure:(range:Range)=>DOMRect){
 const prototype=window.Range.prototype,bounding=Object.getOwnPropertyDescriptor(prototype,'getBoundingClientRect'),clients=Object.getOwnPropertyDescriptor(prototype,'getClientRects');
 Object.defineProperty(prototype,'getBoundingClientRect',{configurable:true,value:function(this:Range){return measure(this);}});
 Object.defineProperty(prototype,'getClientRects',{configurable:true,value:()=>[]});
 return ()=>{if(bounding)Object.defineProperty(prototype,'getBoundingClientRect',bounding);else Reflect.deleteProperty(prototype,'getBoundingClientRect');if(clients)Object.defineProperty(prototype,'getClientRects',clients);else Reflect.deleteProperty(prototype,'getClientRects');};
}
function mapped(text:string,start=0){const root=document.createElement('div');root.contentEditable='true';root.tabIndex=0;const block=document.createElement('p'),span=document.createElement('span');block.dataset.mdKind='p';span.dataset.sourceStart=String(start);span.dataset.sourceEnd=String(start+text.length);span.textContent=text;span.getBoundingClientRect=()=>rect(999,999,500,100);block.append(span);root.append(block);document.body.append(root);root.focus();return {root,span,close:()=>root.remove()};}

test('valid native collapsed geometry is preferred over glyph measurement',()=>{
 const f=mapped('Alpha'),restore=geometry(range=>range.collapsed?rect(57):rect(400,0,10));
 try{assert.equal(formattedCaretRect(f.root,'Alpha',3)?.left,57);}finally{restore();f.close();}
});
test('invalid collapsed geometry falls back to actual whole glyph edges at start, middle and end',()=>{
 const f=mapped('AlphaB'),measured:string[]=[],restore=geometry(range=>{
  if(range.collapsed)return rect(0,0,0,0);measured.push(range.toString());return rect(20+range.startOffset*10,30,(range.endOffset-range.startOffset)*10);
 });
 try{
  for(const offset of [0,3,6]){setFormattedDOMRange(f.root,'AlphaB',at(offset));const snapshot=document.getSelection()!.getRangeAt(0).cloneRange();const box=formattedCaretRect(f.root,'AlphaB',offset);assert.equal(box?.left,20+offset*10,`caret ${offset}`);assert.equal(box?.width,0);assert.equal(box?.height,24);assert.deepEqual(formattedDOMRange(f.root,at(offset)),at(offset));assert.equal(document.getSelection()!.anchorNode,snapshot.startContainer);assert.equal(document.getSelection()!.anchorOffset,snapshot.startOffset);}
  assert.deepEqual(measured,['A','h','B']);
 }finally{restore();f.close();}
});
test('glyph fallback measures a complete emoji grapheme rather than splitting UTF16 or ZWJ',()=>{
 const emoji='👩🏽‍💻',text=`A${emoji}B`,f=mapped(text),measured:string[]=[],restore=geometry(range=>{
  if(range.collapsed)return rect(0,0,0,0);measured.push(range.toString());return rect(40,30,18);
 });
 try{assert.equal(formattedCaretRect(f.root,text,1)?.left,40);assert.equal(formattedCaretRect(f.root,text,1+emoji.length)?.left,40);assert.deepEqual(measured,[emoji,'B']);}finally{restore();f.close();}
});
test('a fragment boundary uses the adjacent real glyph and never a populated element box',()=>{
 const f=mapped('Alpha'),other=document.createElement('span');other.dataset.sourceStart='5';other.dataset.sourceEnd='9';other.textContent='Beta';f.span.after(other);
 const restore=geometry(range=>range.collapsed||range.startContainer===other.firstChild?rect(0,0,0,0):rect(20+range.startOffset*10,30,(range.endOffset-range.startOffset)*10));
 try{assert.equal(formattedCaretRect(f.root,'AlphaBeta',5)?.left,70);}finally{restore();f.close();}
});

test('Backspace line merge restores a connected focused selection with glyph-edge geometry',async()=>{
 for(const [before,offset,expected,expectedOffset] of [['Alpha\nBeta',6,'AlphaBeta',5],['**Alpha**\nBeta',10,'**Alpha**Beta',9]] as const){
  const host=document.createElement('div'),reactRoot=createRoot(host),ref=createRef<HTMLDivElement>();document.body.append(host);let value=before as string;
  const render=()=>reactRoot.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:'none'}},createElement(VisualBodyEditor,{ref,value,onChange:(next:string)=>{value=next;render();}})));
  const restore=geometry(range=>{
   if(range.collapsed)return rect(0,0,0,0);const editor=ref.current;if(!editor||!editor.contains(range.startContainer))return rect(0,0,0,0);
   const prefix=document.createRange();prefix.selectNodeContents(editor);prefix.setEnd(range.startContainer,range.startOffset);return rect(20+prefix.toString().length*10,30,range.toString().length*10);
  });
  try{
   await act(async()=>render());const editor=ref.current!;editor.focus();await act(async()=>setVisualEditorSelection(editor,offset));
   await act(async()=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true})));
   assert.equal(value,expected);assert.deepEqual(formattedDOMRange(editor,at(expectedOffset)),at(expectedOffset));assert.equal(getVisualEditorSelection(editor).offset,expectedOffset);const selection=document.getSelection()!;assert.ok(selection.anchorNode?.isConnected);assert.ok(editor.contains(selection.anchorNode));assert.equal(document.activeElement,editor);
   const box=formattedCaretRect(editor,value,expectedOffset);assert.equal(box?.left,70,`${before} line-join edge`);assert.equal(box?.width,0);assert.deepEqual(formattedDOMRange(editor,at(expectedOffset)),at(expectedOffset));assert.equal(document.activeElement,editor);
  }finally{restore();await act(async()=>reactRoot.unmount());host.remove();}
 }
});
