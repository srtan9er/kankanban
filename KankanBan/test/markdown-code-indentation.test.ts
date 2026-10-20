import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {indentFencedCode,type CodeIndentRange} from '../src/webview/markdown-code-indentation.ts';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {getMarkdownEditorRange,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {installTabFocusGuard,wasTabFocusGuarded} from '../src/webview/tab-focus-guard.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

const range=(start:number,end=start,backward=false):CodeIndentRange=>({start,end,backward,inside:true});
test('collapsed code Tab advances to the next configured space stop and retains Unicode source offsets',()=>{
 for(const size of [2,4,8] as const){const source='before\n```ts\na😀bc\n```\nafter',at=source.indexOf('a😀')+1,result=indentFencedCode(source,range(at),size);assert.equal(result.value,source.slice(0,at)+' '.repeat(size-1)+source.slice(at));assert.deepEqual(result.range,range(at+size-1));}
 const source='```\n\tX\n```',at=source.indexOf('X'),result=indentFencedCode(source,range(at),4);assert.equal(result.value,'```\n\t    X\n```');assert.deepEqual(result.range,range(at+4));
});
test('Shift+Tab removes up to one leading indent and keeps a caret outside the removed prefix',()=>{
 for(const prefix of [' ','  ','    ','        ','\t','\t  ']){const source='~~~\n'+prefix+'code\n~~~',start=source.indexOf(prefix+'code'),at=start+prefix.length+2,removed=prefix[0]==='\t'?1:Math.min(4,prefix.length),result=indentFencedCode(source,range(at),4,true);assert.equal(result.value,source.slice(0,start)+source.slice(start+removed));assert.deepEqual(result.range,range(at-removed));}
 const source='```\n    code\n```';assert.deepEqual(indentFencedCode(source,range(6),4,true),{value:'```\ncode\n```',range:range(4)});
});
test('noncollapsed selections indent at line starts, retain direction and exclude an untouched end line',()=>{
 const source='```\nalpha\nbeta\ngamma\n```',alpha=source.indexOf('alpha'),beta=source.indexOf('beta'),gamma=source.indexOf('gamma');
 for(const backward of [false,true]){
  const single=indentFencedCode(source,range(alpha+1,alpha+3,backward),4);assert.equal(single.value,source.slice(0,alpha)+'    '+source.slice(alpha));assert.deepEqual(single.range,range(alpha+5,alpha+7,backward));assert.equal(single.value.slice(single.range.start,single.range.end),'lp');
  const multi=indentFencedCode(source,range(alpha+1,gamma,backward),4);assert.equal(multi.value,'```\n    alpha\n    beta\ngamma\n```');assert.deepEqual(multi.range,range(alpha+5,gamma+8,backward));
  const restored=indentFencedCode(multi.value,multi.range,4,true);assert.equal(restored.value,source);assert.deepEqual(restored.range,range(alpha+1,gamma,backward));
 }
 assert.equal(indentFencedCode(source,range(alpha,beta),2).value,'```\n  alpha\nbeta\ngamma\n```');
});
test('cross-fence CRLF selections edit only code content and retain every other byte',()=>{
 const source='before  \r\n```ts\r\n  first\r\nsecond\r\n```\r\n**after**',result=indentFencedCode(source,range(0,source.length,true),4);
 assert.equal(result.value,'before  \r\n```ts\r\n      first\r\n    second\r\n```\r\n**after**');assert.deepEqual(result.range,range(0,source.length+8,true));
 assert.equal(indentFencedCode(result.value,result.range,4,true).value,source);
 const code='```\r\nx\r\n```',insidePair=code.indexOf('\r\n',5)+1;assert.equal(indentFencedCode(code,range(insidePair),4).value,code,'a source caret inside CRLF never splits the line ending');
});
test('fences, prose and protected object payloads are never indented; unfinished content lines remain editable',()=>{
 const table=emptyTableMarkup('').replace('></cell>','>\n```\nunclosed</cell>'),source=table+'\nprose';assert.deepEqual(indentFencedCode(source,range(0,source.length),4),{value:source,range:range(0,source.length)});
 const followed=table+'\n```js\nbody\n```';assert.equal(indentFencedCode(followed,range(0,followed.length),4).value,table+'\n```js\n    body\n```');
 const code='```ts\nbody\n```';for(const at of [0,2,code.lastIndexOf('```'),code.length])assert.equal(indentFencedCode(code,range(at),4).value,code);
 const unfinished='```ts\n';assert.deepEqual(indentFencedCode(unfinished,range(unfinished.length),4),{value:unfinished+'    ',range:range(unfinished.length+4)});
 assert.equal(indentFencedCode('outside',range(2),4).value,'outside');
});

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});
type Mode='visual'|'source';
async function fixture(mode:Mode,initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number,backward?:boolean)=>void;selection:()=>CodeIndentRange})=>Promise<void>,size:2|4|8=4,disabled=false){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,indentSize:size,revealScope:'none',revealCodeFences:false}},createElement(mode==='visual'?VisualBodyEditor:MarkdownEditor,{ref,value,disabled,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();const select=(start:number,end=start,backward=false)=>{if(mode==='visual')setVisualEditorSelection(editor,start,end,backward);else setMarkdownEditorSelection(editor,start,end,backward);};const selection=()=>{if(mode==='source')return getMarkdownEditorRange(editor);const current=getVisualEditorSelection(editor);return range(current.offset,current.end,current.backward);};await run({editor,source:()=>value,changes,select,selection});}finally{await act(async()=>root.unmount());host.remove();}
}
const key=(editor:HTMLElement,name:string,options:KeyboardEventInit={})=>{const event=new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...options});editor.dispatchEvent(event);return event;};
for(const mode of ['visual','source'] as const){
 test(`${mode}: code Tab and Shift+Tab keep source selections and form one undo transaction`,()=>fixture(mode,'```ts\nalpha\nbeta\n```',async f=>{
  const before=f.source(),at=before.indexOf('alpha')+2;await act(async()=>f.select(at));await act(async()=>key(f.editor,'Tab'));assert.equal(f.source(),'```ts\nal  pha\nbeta\n```');assert.deepEqual(f.selection(),range(at+2));assert.equal(f.changes.length,1);assert.equal(document.activeElement,f.editor);
  await act(async()=>key(f.editor,'z',{ctrlKey:true}));assert.equal(f.source(),before);assert.deepEqual(f.selection(),range(at));
  const start=before.indexOf('alpha'),end=before.indexOf('beta')+4;await act(async()=>f.select(start,end,true));await act(async()=>key(f.editor,'Tab'));assert.equal(f.source(),'```ts\n    alpha\n    beta\n```');assert.deepEqual(f.selection(),range(start+4,end+8,true));
  await act(async()=>key(f.editor,'Tab',{shiftKey:true}));assert.equal(f.source(),before);assert.deepEqual(f.selection(),range(start,end,true));
  await act(async()=>key(f.editor,'z',{ctrlKey:true}));assert.equal(f.source(),'```ts\n    alpha\n    beta\n```');assert.deepEqual(f.selection(),range(start+4,end+8,true));
 }));
 test(`${mode}: configured indentation applies even while the global guard has cancelled Tab traversal`,async()=>{
  const release=installTabFocusGuard(document);try{for(const size of [2,8] as const)await fixture(mode,'```\nx\n```',async f=>{await act(async()=>f.select(4));let event!:KeyboardEvent;await act(async()=>{event=key(f.editor,'Tab');});assert.ok(wasTabFocusGuarded(event));assert.equal(event.defaultPrevented,true);assert.equal(f.source(),'```\n'+' '.repeat(size)+'x\n```');assert.deepEqual(f.selection(),range(4+size));},size);}finally{release();}
 });
 test(`${mode}: prose, modified Tabs, unrelated cancellation, IME and disabled editors never change source`,async()=>{
  const release=installTabFocusGuard(document);try{await fixture(mode,'prose',async f=>{await act(async()=>f.select(2));for(const shiftKey of [false,true]){let event!:KeyboardEvent;await act(async()=>{event=key(f.editor,'Tab',{shiftKey});});assert.equal(event.defaultPrevented,true);assert.equal(wasTabFocusGuarded(event),true);}assert.equal(f.source(),'prose');assert.equal(f.changes.length,0);assert.deepEqual(f.selection(),range(2));assert.equal(document.activeElement,f.editor);});}finally{release();}
  await fixture(mode,'```\nx\n```',async f=>{
   await act(async()=>f.select(4));for(const options of [{ctrlKey:true},{metaKey:true},{altKey:true},{isComposing:true}])await act(async()=>key(f.editor,'Tab',options));
   const prevent=(event:Event)=>event.preventDefault();f.editor.addEventListener('keydown',prevent,true);await act(async()=>key(f.editor,'Tab'));f.editor.removeEventListener('keydown',prevent,true);assert.equal(f.source(),'```\nx\n```');assert.equal(f.changes.length,0);
  });
  await fixture(mode,'```\nx\n```',async f=>{await act(async()=>f.select(4));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));await act(async()=>key(f.editor,'Tab'));assert.equal(f.source(),'```\nx\n```');assert.equal(f.changes.length,0);});
  await fixture(mode,'```\nx\n```',async f=>{await act(async()=>f.select(4));await act(async()=>key(f.editor,'Tab'));assert.equal(f.source(),'```\nx\n```');},4,true);
 });
}
