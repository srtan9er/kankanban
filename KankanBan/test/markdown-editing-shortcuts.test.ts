import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {getMarkdownEditorRange,readMarkdownEditor,renderMarkdownEditor,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS,type MarkdownEditorOptions} from '../src/core/markdown-editor-options.ts';
import {installTabFocusGuard} from '../src/webview/tab-focus-guard.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
type Mode='visual'|'source';
async function fixture(mode:Mode,initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number,backward?:boolean)=>void;range:()=>{start:number;end:number;backward:boolean};type:(data:string)=>void})=>Promise<void>,options:Partial<MarkdownEditorOptions>={}){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[],dispose=installTabFocusGuard(document);document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,...options}},createElement(mode==='visual'?VisualBodyEditor:MarkdownEditor,{ref,value,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{
  await act(async()=>render());const editor=ref.current!;editor.focus();
  const select=(start:number,end=start,backward=false)=>mode==='visual'?setVisualEditorSelection(editor,start,end,backward):setMarkdownEditorSelection(editor,start,end,backward);
  const range=()=>{if(mode==='source'){const current=getMarkdownEditorRange(editor);return {start:current.start,end:current.end,backward:current.backward};}const current=getVisualEditorSelection(editor);return {start:current.offset,end:current.end,backward:current.backward};};
  const type=(data:string)=>{const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data});editor.dispatchEvent(event);if(!event.defaultPrevented&&mode==='source'){const before=readMarkdownEditor(editor),selection=range();renderMarkdownEditor(editor,before.slice(0,selection.start)+data+before.slice(selection.end));setMarkdownEditorSelection(editor,selection.start+data.length);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'insertText',data}));}};
  await run({editor,source:()=>value,changes,select,range,type});
 }finally{await act(async()=>root.unmount());host.remove();dispose();}
}
const key=(editor:HTMLElement,name:string,options:KeyboardEventInit={})=>{const event=new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options});editor.dispatchEvent(event);return event;};

for(const mode of ['visual','source'] as const){
 test(`${mode}: Ctrl+1/2/3 toggle the active line heading as one undoable source edit`,()=>fixture(mode,'before\r\n目标  文字\r\nafter',async f=>{
  await act(async()=>f.select(10));
  for(const level of [1,2,3] as const){
   await act(async()=>key(f.editor,String(level),{ctrlKey:true}));assert.equal(f.source(),`before\r\n${'#'.repeat(level)} 目标  文字\r\nafter`);
   await act(async()=>key(f.editor,String(level),{ctrlKey:true}));assert.equal(f.source(),'before\r\n目标  文字\r\nafter');
  }
  await act(async()=>key(f.editor,'2',{ctrlKey:true}));await act(async()=>key(f.editor,'z',{ctrlKey:true}));assert.equal(f.source(),'before\r\n目标  文字\r\nafter');
  await act(async()=>key(f.editor,'y',{ctrlKey:true}));assert.equal(f.source(),'before\r\n## 目标  文字\r\nafter');
 }));
 test(`${mode}: heading shortcuts respect the format shortcut preference and do not convert code`,async()=>{
  await fixture(mode,'text',async f=>{await act(async()=>f.select(2));await act(async()=>key(f.editor,'1',{ctrlKey:true}));assert.equal(f.source(),'text');assert.equal(f.changes.length,0);},{formatShortcuts:false});
  await fixture(mode,'```\ntext\n```',async f=>{await act(async()=>f.select(6));await act(async()=>key(f.editor,'3',{ctrlKey:true}));assert.equal(f.source(),'```\ntext\n```');assert.equal(f.changes.length,0);});
 });
 test(`${mode}: completed neighbouring strong runs merge during typing and undo restores the pre-input source`,()=>fixture(mode,'untouched **甲****乙**\n**阿斯****蒂****芬啊*',async f=>{
  const before=f.source();await act(async()=>f.select(before.length));await act(async()=>f.type('*'));assert.equal(f.source(),'untouched **甲****乙**\n**阿斯蒂芬啊**');
  assert.equal(f.range().start,f.source().length);assert.equal(f.changes.length,1);
  await act(async()=>key(f.editor,'z',{ctrlKey:true}));assert.equal(f.source(),before);await act(async()=>key(f.editor,'y',{ctrlKey:true}));assert.equal(f.source(),'untouched **甲****乙**\n**阿斯蒂芬啊**');
 }));
 test(`${mode}: formatting a neighbour joins the existing strong run and retains selected text`,()=>fixture(mode,'**阿斯**蒂',async f=>{
  await act(async()=>f.select(6,7));await act(async()=>key(f.editor,'b',{ctrlKey:true}));assert.equal(f.source(),'**阿斯蒂**');assert.deepEqual(f.range(),{start:4,end:5,backward:false});
 }));
 test(`${mode}: the merge preference preserves literal adjacent source when disabled`,()=>fixture(mode,'**阿斯****蒂*',async f=>{
  await act(async()=>f.select(f.source().length));await act(async()=>f.type('*'));assert.equal(f.source(),'**阿斯****蒂**');
 },{mergeAdjacentFormatting:false}));
}
