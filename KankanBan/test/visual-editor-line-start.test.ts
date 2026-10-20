import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;
bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';
Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});

async function fixture(initial:string,run:(editor:HTMLDivElement,source:()=>string)=>Promise<void>){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>();document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(VisualBodyEditor,{ref,value,onChange:next=>{value=next;render();}}));
 try{await act(async()=>render());ref.current!.focus();await run(ref.current!,()=>value);}finally{await act(async()=>root.unmount());host.remove();}
}
const key=(editor:HTMLElement,name:string,options:KeyboardEventInit={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options}));

test('Enter in the middle restores a connected caret at the new line start, then typing and undo retain source positions',()=>fixture('BeforeAfter',async(editor,source)=>{
 await act(async()=>setVisualEditorSelection(editor,6));
 await act(async()=>key(editor,'Enter'));
 assert.equal(source(),'Before\nAfter');
 let selection=document.getSelection()!;
 assert.equal(selection.isCollapsed,true);assert.equal(selection.anchorNode!.textContent,'After');assert.equal(selection.anchorOffset,0);
 assert.equal(selection.anchorNode!.isConnected,true);assert.equal(document.activeElement,editor);assert.equal(getVisualEditorSelection(editor).offset,7);
 await act(async()=>editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'新'})));
 assert.equal(source(),'Before\n新After');assert.equal(getVisualEditorSelection(editor).offset,8);
 await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),'Before\nAfter');assert.equal(getVisualEditorSelection(editor).offset,7);
 await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),'BeforeAfter');assert.equal(getVisualEditorSelection(editor).offset,6);
 selection=document.getSelection()!;assert.equal(selection.anchorNode!.isConnected,true);assert.equal(document.activeElement,editor);
}));

test('a Pretext wrapped line start resolves downstream instead of restoring the previous visual line end',()=>{
 const image='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" layout="float" name="image_0" width="80" height="50" x="200" y="0"></image>';
 return fixture('文字'.repeat(120)+'\n'+image,async(editor,source)=>{
  const lines=[...editor.querySelectorAll<HTMLElement>('.rich-flow-line')];assert.ok(lines.length>2);
  const previous=lines[0]!.querySelectorAll<HTMLElement>('[data-source-end]'),next=lines[1]!.querySelector<HTMLElement>('[data-source-start]')!;
  const offset=Number(next.dataset.sourceStart);assert.equal(Number(previous[previous.length-1]!.dataset.sourceEnd),offset);
  await act(async()=>setVisualEditorSelection(editor,offset));
  const selection=document.getSelection()!,parent=selection.anchorNode!.parentElement!;
  assert.equal(parent.closest('.rich-flow-line'),lines[1]);assert.equal(selection.anchorOffset,0);assert.equal(getVisualEditorSelection(editor).offset,offset);
  const before=source();await act(async()=>editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'新'})));
  assert.equal(source(),before.slice(0,offset)+'新'+before.slice(offset));
 });
});
