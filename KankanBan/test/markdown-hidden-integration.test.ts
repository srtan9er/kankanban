import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const key=(editor:HTMLElement,name:string,options:KeyboardEventInit={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options}));
async function fixture(initial:string,run:(editor:HTMLDivElement,source:()=>string,changes:string[])=>Promise<void>,scope:'none'|'line'='none'){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:scope,revealCodeFences:true}},createElement(VisualBodyEditor,{ref,value,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());ref.current!.focus();await run(ref.current!,()=>value,changes);}finally{await act(async()=>root.unmount());host.remove();}
}

test('hidden inline and block formatting can be removed from the rendered editor without deleting body text',async()=>{
 for(const [before,at,expected] of [
  ['**内容**',2,'内容'],['*内容*',1,'内容'],['~~内容~~',2,'内容'],['^内容^',1,'内容'],['_内容_',1,'内容'],['`内容`',1,'内容'],['[内容](https://example.test)',1,'内容'],
  ['## 内容',3,'内容'],['> 内容',2,'内容'],['>',1,''],['> ',2,''],['- 内容',2,'内容'],['1. 内容',3,'内容'],['- [ ] 内容',6,'内容'],
  ['##   内容',3,'  内容'],['-   内容',2,'  内容']
 ] as const)await fixture(before,async(editor,source,changes)=>{
  await act(async()=>setVisualEditorSelection(editor,at));assert.equal(editor.querySelector('[data-markdown-syntax]'),null);
  await act(async()=>key(editor,'Backspace'));assert.equal(source(),expected,before);assert.equal(changes.length,1);assert.ok(document.getSelection()!.focusNode?.isConnected);
  await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),before,'one undo restores the complete formatting source');
 });
});
test('hidden empty rules and code frames remain reachable, removable and undoable',async()=>{
 for(const [before,at,expected] of [
  ['before\n---\nafter',10,'before\nafter'],['---',3,''],['___',3,''],['```js\ncode\n```',6,'code'],['```\n```',4,''],['```',3,''],['```\ncode\n```\nafter',4,'code\nafter'],['```\n**a****b**\n```',4,'**a****b**']
 ] as const)await fixture(before,async(editor,source,changes)=>{
  await act(async()=>setVisualEditorSelection(editor,at));assert.equal(editor.querySelector('[data-markdown-syntax]'),null);
  if(before.includes('```')){assert.ok(editor.querySelector('pre'),'a code frame is retained');assert.ok(!editor.querySelector('pre')!.textContent!.includes('```'));}
  await act(async()=>key(editor,'Backspace'));assert.equal(source(),expected,before);assert.equal(changes.length,1);assert.equal(getVisualEditorSelection(editor).inside,true);
  await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),before);
 });
});
test('Backspace outside a closed code frame preserves it while its own content boundary still removes hidden fences',async()=>{
 for(const newline of ['\n','\r\n']){
  const code=['```','code','```'].join(newline),before=code+newline+'after';await fixture(before,async(editor,source,changes)=>{
   await act(async()=>setVisualEditorSelection(editor,code.length+newline.length));await act(async()=>key(editor,'Backspace'));assert.equal(source(),before,'the ordinary paragraph is not a code-unwrapping command');assert.equal(changes.length,0);
   await act(async()=>setVisualEditorSelection(editor,3+newline.length));await act(async()=>key(editor,'Backspace'));assert.equal(source(),'code'+newline+'after','the code content start still unwraps only its hidden fences');assert.equal(changes.length,1);await act(async()=>key(editor,'z',{ctrlKey:true}));assert.equal(source(),before);
  });
 }
});
test('body characters still delete normally while shown source markers remain individually editable',async()=>{
 await fixture('**内容**',async(editor,source)=>{await act(async()=>setVisualEditorSelection(editor,3));await act(async()=>key(editor,'Backspace'));assert.equal(source(),'**容**');});
 await fixture('**内容**',async(editor,source)=>{await act(async()=>setVisualEditorSelection(editor,2));assert.ok(editor.querySelector('[data-markdown-syntax]'));await act(async()=>key(editor,'Backspace'));assert.equal(source(),'*内容**');},'line');
});
