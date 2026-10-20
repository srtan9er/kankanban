import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {formattedCaretRect,formattedDOMRange} from '../src/webview/formatted-editor-model.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const picture='<image src="../assets/images/'+'e'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="400" y="400">secret</image>';
const input=(editor:HTMLElement,data:string|null,inputType='insertText')=>editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,data,inputType}));
async function fixture(scope:'line'|'none',initial:string,run:(editor:HTMLDivElement,source:()=>string)=>Promise<void>){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>();document.body.append(host);let value=initial;
 const nativeBox=HTMLElement.prototype.getBoundingClientRect,prototype=window.Range.prototype,nativeRange=Object.getOwnPropertyDescriptor(prototype,'getBoundingClientRect'),nativeClients=Object.getOwnPropertyDescriptor(prototype,'getClientRects');
 const blocks=(editor:HTMLElement)=>[...editor.querySelectorAll<HTMLElement>('[data-md-kind],.paragraph-gap')];
 const blockOf=(element:Element)=>element.closest<HTMLElement>('[data-md-kind],.paragraph-gap');
 HTMLElement.prototype.getBoundingClientRect=function(){
  const editor=this.closest<HTMLElement>('[data-visual-editor]');if(!editor)return nativeBox.call(this);
  if(this.hasAttribute('data-editor-caret-anchor'))return new window.DOMRect(100+parseFloat(this.style.left),20+parseFloat(this.style.top),0,parseFloat(this.style.height));
  if(this===editor||this.classList.contains('rich-image-body'))return new window.DOMRect(100,20,500,500);
  const block=blockOf(this);if(block){const index=blocks(editor).indexOf(block);return new window.DOMRect(this===block?116:this.hasAttribute('data-source-start')&&block.matches('.md-list,.md-task')?140:116,60+index*80,this===block?460:(this.textContent?.length??0)*8,24);}
  return nativeBox.call(this);
 };
 Object.defineProperty(prototype,'getClientRects',{configurable:true,value:()=>[]});
 Object.defineProperty(prototype,'getBoundingClientRect',{configurable:true,value:function(this:Range){
  if(this.collapsed)return new window.DOMRect(0,0,0,0);const element=this.startContainer.parentElement,box=element?.getBoundingClientRect();return box?new window.DOMRect(box.left+this.startOffset*8,box.top,Math.max(1,this.toString().length)*8,24):new window.DOMRect();
 }});
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:scope,autoContinueBlocks:false}},createElement(VisualBodyEditor,{ref,value,onChange:(next:string)=>{value=next;render();}})));
 try{await act(async()=>render());ref.current!.focus();await run(ref.current!,()=>value);}finally{await act(async()=>root.unmount());host.remove();HTMLElement.prototype.getBoundingClientRect=nativeBox;if(nativeRange)Object.defineProperty(prototype,'getBoundingClientRect',nativeRange);else Reflect.deleteProperty(prototype,'getBoundingClientRect');if(nativeClients)Object.defineProperty(prototype,'getClientRects',nativeClients);else Reflect.deleteProperty(prototype,'getClientRects');}
}
function caretOnMiddleItem(editor:HTMLElement,source:string,offset:number,label:string,index=1){
 const expected={start:offset,end:offset,backward:false,inside:true};assert.deepEqual(formattedDOMRange(editor,expected),expected,`${label}: DOM source range`);assert.equal(getVisualEditorSelection(editor).offset,offset,`${label}: adapter source range`);
 const block=document.getSelection()!.anchorNode?.parentElement?.closest<HTMLElement>('[data-md-kind]');assert.equal(block,[...editor.querySelectorAll('[data-md-kind]')][index],`${label}: caret remains inside its paragraph`);assert.ok(document.getSelection()!.anchorNode?.isConnected);assert.equal(document.activeElement,editor);
 const range=document.getSelection()!.getRangeAt(0);assert.equal(range.collapsed,true);assert.equal(range.startContainer,document.getSelection()!.focusNode);assert.equal(range.startOffset,document.getSelection()!.focusOffset);
 assert.equal(formattedCaretRect(editor,source,offset)?.top,60+index*80,`${label}: local glyph/anchor geometry rather than body origin`);
}
test('typing the first empty list prefix does not place the caret above its own paragraph',async()=>{
 for(const scope of ['none','line'] as const)await fixture(scope,'',async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,0));for(const [data,expected] of [['-','-'],[' ','- '],['x','- x']] as const){await act(async()=>input(editor,data));assert.equal(source(),expected);caretOnMiddleItem(editor,source(),expected.length,`${scope}: first ${JSON.stringify(expected)}`,0);}
 });
});
test('typing an empty list prefix character by character preserves the middle item source and geometry',async()=>{
 for(const scope of ['none','line'] as const)for(const suffix of ['',`\n${picture}`])await fixture(scope,`first\n\nlast${suffix}`,async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,6));
  await act(async()=>input(editor,'-'));assert.equal(source(),`first\n-\nlast${suffix}`);caretOnMiddleItem(editor,source(),7,`${scope}: hyphen`);
  await act(async()=>input(editor,' '));assert.equal(source(),`first\n- \nlast${suffix}`);caretOnMiddleItem(editor,source(),8,`${scope}: empty list`);
  await act(async()=>input(editor,'x'));assert.equal(source(),`first\n- x\nlast${suffix}`);caretOnMiddleItem(editor,source(),9,`${scope}: list body`);
 });
});
test('deleting the last body glyph of a middle list item leaves the caret on that empty item',async()=>{
 for(const scope of ['none','line'] as const)for(const suffix of ['',`\n${picture}`])await fixture(scope,`first\n- x\nlast${suffix}`,async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,9));await act(async()=>input(editor,null,'deleteContentBackward'));assert.equal(source(),`first\n- \nlast${suffix}`);caretOnMiddleItem(editor,source(),8,`${scope}: body deleted`);
  await act(async()=>input(editor,'y'));assert.equal(source(),`first\n- y\nlast${suffix}`);caretOnMiddleItem(editor,source(),9,`${scope}: next input`);
 });
});
test('empty task and heading body boundaries remain mapped in their own native and free-flow blocks',async()=>{
 for(const prefix of ['- [ ] ','# ','> '])for(const scope of ['none','line'] as const)for(const suffix of ['',`\n${picture}`])await fixture(scope,`first\n${prefix}\nlast${suffix}`,async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,6+prefix.length));caretOnMiddleItem(editor,source(),6+prefix.length,`${scope}: ${prefix}`);
 });
});
test('a middle nonempty list deletion keeps the source and its remaining glyph on the same line',async()=>{
 for(const scope of ['none','line'] as const)await fixture(scope,'first\n- xy\nlast',async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,10));await act(async()=>input(editor,null,'deleteContentBackward'));assert.equal(source(),'first\n- x\nlast');caretOnMiddleItem(editor,source(),9,`${scope}: remaining body`);
 });
});
test('EOF newline has an exact local source host for the final empty line',async()=>{
 for(const initial of ['first\n','first\n\n'])for(const scope of ['none','line'] as const)await fixture(scope,initial,async(editor,source)=>{
  const offset=initial.length;await act(async()=>setVisualEditorSelection(editor,offset));const mapped=[...editor.querySelectorAll<HTMLElement>('[data-source-start]')].find(element=>!element.hasAttribute('data-editor-caret-anchor')&&element.dataset.sourceStart===String(offset)&&element.dataset.sourceEnd===String(offset));assert.ok(mapped,'EOF empty line is part of renderer source mapping');assert.ok(mapped.contains(document.getSelection()!.anchorNode));assert.equal(formattedDOMRange(editor,{start:offset,end:offset,backward:false,inside:true}).start,offset);
  await act(async()=>input(editor,'x'));assert.equal(source(),initial+'x');
 });
});
