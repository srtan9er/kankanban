import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
async function fixture(initial:string,scope:'line'|'none',run:(editor:HTMLDivElement,value:()=>string,changes:string[])=>Promise<void>){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:scope}},createElement(VisualBodyEditor,{ref,value,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());ref.current!.focus();await run(ref.current!,()=>value,changes);}finally{await act(async()=>root.unmount());host.remove();}
}
const key=(editor:HTMLElement,name:string,options:KeyboardEventInit={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options}));
test('one Backspace at a rendered list body boundary unwraps the prefix in line and none modes, with one undo',async()=>{
 for(const scope of ['line','none'] as const)for(const [before,offset,expected] of [
  ['- 内容',2,'内容'],['12. 内容',4,'内容'],['2) 内容',3,'内容'],['- [ ] 内容',6,'内容'],['+ [x] 内容',6,'内容'],
  ['- ',2,''],['1. ',3,''],['- [ ] ',6,''],['-   内容',2,'  内容'],['before\r\n- 内容\r\nafter',10,'before\r\n内容\r\nafter'],['- **a****b**',2,'**a****b**']
 ] as const)await fixture(before,scope,async(editor,source,changes)=>{
  await act(async()=>setVisualEditorSelection(editor,offset));await act(async()=>key(editor,'Backspace'));assert.equal(source(),expected,`${scope}: ${JSON.stringify(before)}`);assert.equal(changes.length,1);assert.equal(getVisualEditorSelection(editor).inside,true);assert.ok(document.getSelection()!.focusNode?.isConnected);
  await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),before,`${scope}: one undo`);
 });
});
test('Backspace inside a revealed list marker still deletes exactly one original character',async()=>{
 for(const [before,offset] of [['- 内容',1],['12. 内容',2],['- [ ] 内容',4]] as const)await fixture(before,'line',async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,offset));await act(async()=>key(editor,'Backspace'));assert.equal(source(),before.slice(0,offset-1)+before.slice(offset),before);
 });
});
test('a list-like literal in fenced code keeps its prefix as source characters',async()=>{
 for(const scope of ['line','none'] as const)await fixture('```\n- 内容\n```',scope,async(editor,source)=>{
  await act(async()=>setVisualEditorSelection(editor,6));await act(async()=>key(editor,'Backspace'));assert.equal(source(),'```\n-内容\n```');
 });
});
