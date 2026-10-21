import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {enterMarkdownBlock,type BlockEnterRange} from '../src/webview/markdown-block-enter.ts';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

const range=(start:number,end=start,backward=false):BlockEnterRange=>({start,end,backward,inside:true});
test('Enter continues a quote, each bullet, ordered numbering and unchecked tasks from their current line',()=>{
 for(const [source,next] of [['> Quote','> '],['  > Quote','  > '],['- item','- '],['* item','* '],['+ item','+ '],['9. item','10. '],['009) item','010) '],['- [x] done','- [ ] '],['* [X] done','* [ ] '],['- [ ] todo','- [ ] ']] as const){
  const value=source+'\n'+next,result=enterMarkdownBlock(source,range(source.length));assert.equal(result.value,value,source);assert.deepEqual(result.range,range(value.length));
 }
});
test('Enter retains empty quotes and continues their marker on the next line',()=>{
 for(const [prefix,next] of [['>','> '],['> ','> '],['  >  ','  > '],['>\t','>\t']] as const)for(const newline of ['\n','\r\n'])for(const tail of ['',newline+'after']){
  const source='previous'+newline+prefix+tail,at=('previous'+newline+prefix).length;const result=enterMarkdownBlock(source,range(at));assert.equal(result.value,source.slice(0,at)+newline+next+tail,prefix);assert.deepEqual(result.range,range(at+newline.length+next.length));
 }
});

test('Enter retains empty list items and continues bullets, ordered numbering and unchecked tasks',()=>{
 for(const [prefix,next] of [['- ','- '],['* ','* '],['+ ','+ '],['12. ','13. '],['009) ','010) '],['- [ ] ','- [ ] '],['- [x] ','- [ ] '],['  -  ','  -  '],[' * [X] ',' * [ ] ']] as const)for(const newline of ['\n','\r\n'])for(const tail of ['',newline+'after']){
  const source='previous'+newline+prefix+tail,at=('previous'+newline+prefix).length,result=enterMarkdownBlock(source,range(at));assert.equal(result.value,source.slice(0,at)+newline+next+tail,prefix);assert.deepEqual(result.range,range(at+newline.length+next.length));
 }
});
test('middle Enter retains its raw tail, surrounding source and local CRLF convention',()=>{
 const source='outside __raw__  \r\n> Alpha  beta\r\nafter',at=source.indexOf('  beta'),result=enterMarkdownBlock(source,range(at));assert.equal(result.value,'outside __raw__  \r\n> Alpha\r\n>   beta\r\nafter');assert.deepEqual(result.range,range(at+4));
 const eof='before\r\n- item';assert.equal(enterMarkdownBlock(eof,range(eof.length)).value,eof+'\r\n- ');
});
test('soft or disabled continuation and explicit replacement selections insert only an ordinary local newline',()=>{
 assert.deepEqual(enterMarkdownBlock('> quote',range(7),false),{value:'> quote\n',range:range(8)});
 for(const source of ['>','> ','- ','9. ','- [x] '])assert.deepEqual(enterMarkdownBlock(source,range(source.length),false),{value:source+'\n',range:range(source.length+1)});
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
async function fixture(initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number)=>void;selection:()=>BlockEnterRange;enter:(shift?:boolean,beforeInput?:boolean)=>void})=>Promise<void>,enabled=true,disabled=false,revealScope:'line'|'none'='line'){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,autoContinueBlocks:enabled,revealScope}},createElement(VisualBodyEditor,{ref,value,disabled,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();const select=(start:number,end=start)=>setVisualEditorSelection(editor,start,end),selection=()=>{const current=getVisualEditorSelection(editor);return range(current.offset,current.end,current.backward);};
  const enter=(shift=false,beforeInput=false)=>{const event=beforeInput?new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:shift?'insertLineBreak':'insertParagraph'}):new KeyboardEvent('keydown',{key:'Enter',shiftKey:shift,bubbles:true,cancelable:true});editor.dispatchEvent(event);};
  await run({editor,source:()=>value,changes,select,selection,enter});
 }finally{await act(async()=>root.unmount());host.remove();}
}
const shortcut=(editor:HTMLElement,key:string)=>editor.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true,cancelable:true}));
// Markdown-aware editor behavior belongs to visual mode; source mode has separate raw-string regressions.
test(`visual: quote continuation on populated and empty lines uses single undoable transactions`,async()=>{
 await fixture('> quote',async f=>{const source=f.source(),next='> ';await act(async()=>f.select(source.length));await act(async()=>f.enter());assert.equal(f.source(),source+'\n'+next);assert.deepEqual(f.selection(),range(f.source().length));assert.equal(f.changes.length,1);await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),source);assert.deepEqual(f.selection(),range(source.length));await act(async()=>shortcut(f.editor,'y'));assert.equal(f.source(),source+'\n'+next);await act(async()=>f.enter());assert.equal(f.source(),source+'\n'+next+'\n'+next);assert.deepEqual(f.selection(),range(f.source().length));await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),source+'\n'+next);});
});

test('visual: repeated empty-quote Enter retains native source selection and following text for both Enter paths',async()=>{
 for(const revealScope of ['line','none'] as const)for(const beforeInput of [false,true])for(const prefix of ['>','> '] as const)await fixture('before\r\n'+prefix+'\r\nafter',async f=>{
  const initial=f.source(),at=('before\r\n'+prefix).length;await act(async()=>f.select(at));await act(async()=>f.enter(false,beforeInput));const once='before\r\n'+prefix+'\r\n> \r\nafter';assert.equal(f.source(),once);assert.deepEqual(f.selection(),range(at+4));
  await act(async()=>f.enter(false,beforeInput));const twice='before\r\n'+prefix+'\r\n> \r\n> \r\nafter';assert.equal(f.source(),twice);assert.deepEqual(f.selection(),range(at+8));assert.equal(f.changes.length,2);
  await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),once);assert.deepEqual(f.selection(),range(at+4));await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),initial);assert.deepEqual(f.selection(),range(at));await act(async()=>shortcut(f.editor,'y'));await act(async()=>shortcut(f.editor,'y'));assert.equal(f.source(),twice);assert.deepEqual(f.selection(),range(at+8));
  await act(async()=>f.editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'x'})));assert.equal(f.source(),twice.slice(0,at+8)+'x'+twice.slice(at+8));assert.deepEqual(f.selection(),range(at+9));
 },true,false,revealScope);
});

test('visual: repeated empty-list Enter keeps native selection on each new item, supports undo and subsequent typing',async()=>{
 for(const revealScope of ['line','none'] as const)for(const beforeInput of [false,true])for(const [prefix,next,third] of [['- ','- ','- '],['9. ','10. ','11. '],['- [x] ','- [ ] ','- [ ] ']] as const)await fixture('before\r\n'+prefix+'\r\nafter',async f=>{
  const initial=f.source(),at=('before\r\n'+prefix).length;await act(async()=>f.select(at));await act(async()=>f.enter(false,beforeInput));const once='before\r\n'+prefix+'\r\n'+next+'\r\nafter';assert.equal(f.source(),once);assert.deepEqual(f.selection(),range(at+2+next.length));assert.equal(f.changes.length,1);
  await act(async()=>f.enter(false,beforeInput));const twice='before\r\n'+prefix+'\r\n'+next+'\r\n'+third+'\r\nafter',end=at+2+next.length+2+third.length;assert.equal(f.source(),twice);assert.deepEqual(f.selection(),range(end));assert.equal(f.changes.length,2);assert.ok(f.editor.contains(document.getSelection()!.focusNode));
  await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),once);assert.deepEqual(f.selection(),range(at+2+next.length));await act(async()=>shortcut(f.editor,'z'));assert.equal(f.source(),initial);assert.deepEqual(f.selection(),range(at));await act(async()=>shortcut(f.editor,'y'));await act(async()=>shortcut(f.editor,'y'));assert.equal(f.source(),twice);assert.deepEqual(f.selection(),range(end));
  await act(async()=>f.editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'x'})));assert.equal(f.source(),twice.slice(0,end)+'x'+twice.slice(end));assert.deepEqual(f.selection(),range(end+1));
 },true,false,revealScope);
});
test(`visual: native insertParagraph follows the same continuation while Shift+Enter and insertLineBreak stay plain`,async()=>{
 await fixture('> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter(false,true));assert.equal(f.source(),'> quote\n> ');assert.equal(f.changes.length,1);});
 for(const beforeInput of [false,true])for(const source of ['>','> ','- item','- '])await fixture(source,async f=>{await act(async()=>f.select(source.length));await act(async()=>f.enter(true,beforeInput));assert.equal(f.source(),source+'\n');assert.deepEqual(f.selection(),range(source.length+1));});
});
test(`visual: disabled continuation, literal code, selections and CRLF preserve their source boundaries`,async()=>{
 await fixture('> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter());assert.equal(f.source(),'> quote\n');},false);
 await fixture('- ',async f=>{await act(async()=>f.select(2));await act(async()=>f.enter());assert.equal(f.source(),'- \n');assert.deepEqual(f.selection(),range(3));},false);
 await fixture('```\n> code\n```',async f=>{await act(async()=>f.select(10));await act(async()=>f.enter());assert.equal(f.source(),'```\n> code\n\n```');});
 await fixture('- alpha',async f=>{await act(async()=>f.select(2,7));await act(async()=>f.enter());assert.equal(f.source(),'- \n');});
 await fixture('before\r\n- item',async f=>{await act(async()=>f.select(f.source().length));await act(async()=>f.enter());assert.equal(f.source(),'before\r\n- item\r\n- ');});
});
test(`visual: IME, prevented input and disabled editors never trigger continuation`,async()=>{
 await fixture('> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));await act(async()=>f.enter());assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);});
 await fixture('> quote',async f=>{await act(async()=>f.select(7));const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertParagraph',isComposing:true});await act(async()=>f.editor.dispatchEvent(event));assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);});
 await fixture('> quote',async f=>{await act(async()=>f.select(7));await act(async()=>f.enter());assert.equal(f.source(),'> quote');assert.equal(f.changes.length,0);},true,true);
});
