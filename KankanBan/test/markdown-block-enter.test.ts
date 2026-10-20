import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {enterMarkdownBlock,type BlockEnterRange} from '../src/webview/markdown-block-enter.ts';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {getMarkdownEditorRange,readMarkdownEditor,renderMarkdownEditor,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

const range=(start:number,end=start,backward=false):BlockEnterRange=>({start,end,backward,inside:true});
test('Enter continues a quote, each bullet, ordered numbering and unchecked tasks from their current line',()=>{
 for(const [source,next] of [['> Quote','> '],['  > Quote','  > '],['- item','- '],['* item','* '],['+ item','+ '],['9. item','10. '],['009) item','010) '],['- [x] done','- [ ] '],['* [X] done','* [ ] '],['- [ ] todo','- [ ] ']] as const){
  const value=source+'\n'+next,result=enterMarkdownBlock(source,range(source.length));assert.equal(result.value,value,source);assert.deepEqual(result.range,range(value.length));
 }
});
test('Enter exits an empty structural line by removing its prefix and retaining the existing line break',()=>{
 for(const prefix of ['>','> ','  >  ','- ','* ','+ ','12. ','9) ','- [ ] ','- [x] ']){
  const source='previous\r\n'+prefix+'\r\nafter',at=source.indexOf(prefix);const result=enterMarkdownBlock(source,range(at+prefix.length));assert.equal(result.value,'previous\r\n\r\nafter',prefix);assert.deepEqual(result.range,range(at));
 }
});
test('middle Enter retains its raw tail, surrounding source and local CRLF convention',()=>{
 const source='outside __raw__  \r\n> Alpha  beta\r\nafter',at=source.indexOf('  beta'),result=enterMarkdownBlock(source,range(at));assert.equal(result.value,'outside __raw__  \r\n> Alpha\r\n>   beta\r\nafter');assert.deepEqual(result.range,range(at+4));
 const eof='before\r\n- item';assert.equal(enterMarkdownBlock(eof,range(eof.length)).value,eof+'\r\n- ');
});
test('soft or disabled continuation and explicit replacement selections insert only an ordinary local newline',()=>{
 assert.deepEqual(enterMarkdownBlock('> quote',range(7),false),{value:'> quote\n',range:range(8)});
 assert.deepEqual(enterMarkdownBlock('- alpha',range(2,7,true)),{value:'- \n',range:range(3)});
 assert.deepEqual(enterMarkdownBlock('plain',range(2)),{value:'pl\nain',range:range(3)});
 assert.deepEqual(enterMarkdownBlock('> quote',range(0)),{value:'\n> quote',range:range(1)});
});
test('literal fenced and indented code, rules and nested prefixes never receive generated block syntax',()=>{
 for(const [source,at] of [['```\n> code\n```',10],['~~~\n- code\n~~~',10],['    - code',10],['\t> code',7],['- - -',5],['>> nested',9]] as const){
  const result=enterMarkdownBlock(source,range(at));assert.equal(result.value,source.slice(0,at)+'\n'+source.slice(at),source);assert.deepEqual(result.range,range(at+1));
 }
});
test('controlled object payloads are protected while a quoted inline object remains byte exact',()=>{
 const table=emptyTableMarkup('').replace('<cell row="0" col="0" rowspan="1" colspan="1"></cell>','<cell row="0" col="0" rowspan="1" colspan="1">\n> private\n</cell>'),inside=table.indexOf('private')+3;
 assert.deepEqual(enterMarkdownBlock(table,range(inside)),{value:table,range:range(inside)});
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0" width="120">raw *caption*</image>',source='> '+image+' tail';assert.equal(enterMarkdownBlock(source,range(source.length)).value,source+'\n> ');
 const outside={...range(2),inside:false};assert.deepEqual(enterMarkdownBlock('> text',outside),{value:'> text',range:outside});
});

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});
async function fixture(mode:'visual'|'source',initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number)=>void;selection:()=>BlockEnterRange;enter:(shift?:boolean,beforeInput?:boolean)=>void})=>Promise<void>,enabled=true,disabled=false){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,autoContinueBlocks:enabled}},createElement(mode==='visual'?VisualBodyEditor:MarkdownEditor,{ref,value,disabled,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();const select=(start:number,end=start)=>mode==='visual'?setVisualEditorSelection(editor,start,end):setMarkdownEditorSelection(editor,start,end),selection=()=>{if(mode==='source')return getMarkdownEditorRange(editor);const current=getVisualEditorSelection(editor);return range(current.offset,current.end,current.backward);};
  const enter=(shift=false,beforeInput=false)=>{const event=beforeInput?new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:shift?'insertLineBreak':'insertParagraph'}):new KeyboardEvent('keydown',{key:'Enter',shiftKey:shift,bubbles:true,cancelable:true});editor.dispatchEvent(event);if(beforeInput&&!event.defaultPrevented&&!disabled&&mode==='source'){const before=readMarkdownEditor(editor),selected=getMarkdownEditorRange(editor);renderMarkdownEditor(editor,before.slice(0,selected.start)+'\n'+before.slice(selected.end));setMarkdownEditorSelection(editor,selected.start+1);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:shift?'insertLineBreak':'insertParagraph'}));}};
  await run({editor,source:()=>value,changes,select,selection,enter});
 }finally{await act(async()=>root.unmount());host.remove();}
}
const shortcut=(editor:HTMLElement,key:string)=>editor.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true,cancelable:true}));
for(const mode of ['visual','source'] as const){
 test(`${mode}: structural Enter and empty-line exit are single undoable transactions`,async()=>{
  for(const source of ['> quote','- item','9. item','- [x] done'])await fixture(mode,source,async f=>{const next=source[0]==='>'?'> ':source[0]==='9'?'10. ':source.includes('[x]')?'- [ ] ':'- ';await act(async()=>f.select(source.length));await act(async()=>f.enter());assert.equal(f.source(),source+'\n'+next);assert.deepEqual(f.selection(),range(f.source().length));assert.equal(f.changes.length,1);await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),source);assert.deepEqual(f.selection(),range(source.length));await act(async()=>shortcut(f.editor,'y'));assert.equal(f.source(),source+'\n'+next);await act(async()=>f.enter());assert.equal(f.source(),source+'\n');assert.deepEqual(f.selection(),range(source.length+1));await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),source+'\n'+next);});
 });
 test(`${mode}: native insertParagraph follows the same continuation while Shift+Enter and insertLineBreak stay plain`,async()=>{
  await fixture(mode,'> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter(false,true));assert.equal(f.source(),'> quote\n> ');assert.equal(f.changes.length,1);});
  for(const beforeInput of [false,true])await fixture(mode,'- item',async f=>{await act(async()=>f.select(6));await act(async()=>f.enter(true,beforeInput));assert.equal(f.source(),'- item\n');assert.deepEqual(f.selection(),range(7));});
 });
 test(`${mode}: disabled continuation, literal code, selections and CRLF preserve their source boundaries`,async()=>{
  await fixture(mode,'> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter());assert.equal(f.source(),'> quote\n');},false);
  await fixture(mode,'```\n> code\n```',async f=>{await act(async()=>f.select(10));await act(async()=>f.enter());assert.equal(f.source(),'```\n> code\n\n```');});
  await fixture(mode,'- alpha',async f=>{await act(async()=>f.select(2,7));await act(async()=>f.enter());assert.equal(f.source(),'- \n');});
  await fixture(mode,'before\r\n- item',async f=>{await act(async()=>f.select(f.source().length));await act(async()=>f.enter());assert.equal(f.source(),'before\r\n- item\r\n- ');});
 });
 test(`${mode}: IME, prevented input and disabled editors never trigger continuation`,async()=>{
  await fixture(mode,'> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));await act(async()=>f.enter());assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);});
  await fixture(mode,'> quote',async f=>{await act(async()=>f.select(7));const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertParagraph',isComposing:true});await act(async()=>f.editor.dispatchEvent(event));assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);});
  await fixture(mode,'> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter());assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);},true,true);
 });
}
