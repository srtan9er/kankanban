import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {getMarkdownEditorRange,readMarkdownEditor,renderMarkdownEditor,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {autoCloseCodeFence} from '../src/webview/markdown-code-fence.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';
Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});

type Mode='visual'|'source';
async function fixture(mode:Mode,initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number)=>void;range:()=>{start:number;end:number};type:(data:string,inputType?:string)=>void})=>Promise<void>,enabled=true){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,autoCloseCodeFences:enabled}},createElement(mode==='visual'?VisualBodyEditor:MarkdownEditor,{ref,value,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{
  await act(async()=>render());const editor=ref.current!;editor.focus();
  const select=(start:number,end=start)=>{if(mode==='visual')setVisualEditorSelection(editor,start,end);else setMarkdownEditorSelection(editor,start,end);};
  const range=()=>{if(mode==='source'){const current=getMarkdownEditorRange(editor);return {start:current.start,end:current.end};}const current=getVisualEditorSelection(editor);return {start:current.offset,end:current.end};};
  const type=(data:string,inputType='insertText')=>{
   const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType,data});editor.dispatchEvent(event);
   if(!event.defaultPrevented&&mode==='source'){
    // JSDOM has no native editing; supply the browser's ordinary text insertion after an uncancelled beforeinput.
    const before=readMarkdownEditor(editor),selection=getMarkdownEditorRange(editor);renderMarkdownEditor(editor,before.slice(0,selection.start)+data+before.slice(selection.end));setMarkdownEditorSelection(editor,selection.start+data.length);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType,data}));
   }
  };
  await run({editor,source:()=>value,changes,select,range,type});
 }finally{await act(async()=>root.unmount());host.remove();}
}
const shortcut=(editor:HTMLElement,key:string)=>editor.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true,cancelable:true}));

for(const mode of ['visual','source'] as const){
 test(`${mode}: typing the third backtick creates one fenced block transaction with the caret inside`,()=>fixture(mode,'',async f=>{
  await act(async()=>f.select(0));for(let count=0;count<3;count++)await act(async()=>f.type('`'));
  assert.equal(f.source(),'```\n\n```');assert.deepEqual(f.range(),{start:4,end:4});assert.equal(f.changes.length,3);assert.equal(document.activeElement,f.editor);assert.ok(document.getSelection()?.anchorNode?.isConnected);
  await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),'``');assert.deepEqual(f.range(),{start:2,end:2});
  await act(async()=>shortcut(f.editor,'y'));assert.equal(f.source(),'```\n\n```');assert.deepEqual(f.range(),{start:4,end:4});
  await act(async()=>f.type('let x = 1'));assert.equal(f.source(),'```\nlet x = 1\n```');await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),'```\n\n```');assert.deepEqual(f.range(),{start:4,end:4});
 }));
 test(`${mode}: fence completion preserves CRLF, indentation and surrounding Markdown bytes`,()=>{
  const before='## Heading  \r\n  ``  \r\nTail __word__  ',offset=before.indexOf('``')+2;
  return fixture(mode,before,async f=>{await act(async()=>f.select(offset));await act(async()=>f.type('`'));assert.equal(f.source(),'## Heading  \r\n  ```  \r\n\r\n  ```\r\nTail __word__  ');assert.deepEqual(f.range(),{start:before.indexOf('``')+7,end:before.indexOf('``')+7});});
 });
 test(`${mode}: existing fences and a following closing fence never receive a duplicate close`,async()=>{
  for(const [before,offset] of [['```js\n``\n```',8],['~~~\n``\n~~~',6],['``\ncode\n```',2],['text ``',7],['```',3]] as const){
   await fixture(mode,before,async f=>{await act(async()=>f.select(offset));await act(async()=>f.type('`'));assert.equal(f.source(),before.slice(0,offset)+'`'+before.slice(offset));assert.deepEqual(f.range(),{start:offset+1,end:offset+1});});
  }
 });
 test(`${mode}: disabled completion, replacement selections and paste keep literal input`,async()=>{
  await fixture(mode,'``',async f=>{await act(async()=>f.select(2));await act(async()=>f.type('`'));assert.equal(f.source(),'```');},false);
  await fixture(mode,'``x',async f=>{await act(async()=>f.select(2,3));await act(async()=>f.type('`'));assert.equal(f.source(),'```');});
  await fixture(mode,'``',async f=>{await act(async()=>f.select(2));const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:(mime:string)=>mime==='text/plain'?'`':'',files:[]}});await act(async()=>f.editor.dispatchEvent(event));assert.equal(f.source(),'```');});
 });
 test(`${mode}: composition and non-typing insertions do not trigger fence completion`,async()=>{
  await fixture(mode,'``',async f=>{
   await act(async()=>f.select(2));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));
   if(mode==='source'){renderMarkdownEditor(f.editor,'```');setMarkdownEditorSelection(f.editor,3);}
   await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'`'})));assert.equal(f.source(),'```');
  });
  await fixture(mode,'``',async f=>{await act(async()=>f.select(2));await act(async()=>f.type('`','insertReplacementText'));assert.equal(f.source(),'```');});
 });
}
test('fence detection ignores protected table payload lines and never completes inside an object',()=>{
 const table=emptyTableMarkup('').replace('<cell row="0" col="0" rowspan="1" colspan="1"></cell>','<cell row="0" col="0" rowspan="1" colspan="1">\n```\n</cell>');
 const before=table+'\n``',after='``\n'+table;
 assert.equal(autoCloseCodeFence(before,before.length,before.length,'`')?.value,table+'\n```\n\n```');
 assert.equal(autoCloseCodeFence(after,2,2,'`')?.value,'```\n\n```\n'+table);
 const insideTable=table.replace('\n```\n','\n``\n'),inside=insideTable.indexOf('\n``\n')+3;assert.equal(autoCloseCodeFence(insideTable,inside,inside,'`'),null);
});
test('closed earlier fences permit completion while a longer still-open fence and four-space indent do not',()=>{
 const closed='```ts\nold\n```\n``';assert.equal(autoCloseCodeFence(closed,closed.length,closed.length,'`')?.value,closed+'`\n\n```');
 for(const source of ['````\nold\n```\n``','    ``'])assert.equal(autoCloseCodeFence(source,source.length,source.length,'`'),null);
 assert.equal(autoCloseCodeFence('``',2,2,'```'),null);
});
