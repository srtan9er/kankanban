import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {formatShortcutMark} from '../src/webview/markdown-format-shortcut.ts';
import {formatSourceMark,type FormattedRange} from '../src/webview/formatted-editor-model.ts';
import {inlineText} from '../src/core/markdown-syntax.ts';
import {parseBodyObjects} from '../src/core/body-objects.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {getMarkdownEditorRange,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';

const range=(start:number,end=start,backward=false):FormattedRange=>({start,end,backward,inside:true});
const marks=[['strong','**','b',false],['em','*','i',false],['strike','~~','X',true],['sup','^','+',true],['sub','_','=',false],['code','`','`',false]] as const;
test('collapsed shortcuts format a whole logical line and retain its original collapsed text boundary',()=>{
 for(const [mark,delimiter] of marks)for(const at of [0,2,5]){
  const first=formatShortcutMark('Alpha',range(at),mark);assert.equal(first.value,delimiter+'Alpha'+delimiter);assert.deepEqual(first.range,range(at+delimiter.length));assert.deepEqual(formatShortcutMark(first.value,first.range,mark),{value:'Alpha',range:range(at)});
 }
});
test('whole-line shortcuts preserve block prefixes, CRLF and adjacent raw source bytes',()=>{
 for(const prefix of ['##   ','-   ','  12. ','>  ','- [ ] ']){
  const source='untouched  \r\n'+prefix+'Alpha  beta  \r\nafter',at=source.indexOf('Alpha')+2,result=formatShortcutMark(source,range(at),'strong');
  assert.equal(result.value,'untouched  \r\n'+prefix+'**Alpha  beta**  \r\nafter');assert.deepEqual(result.range,range(at+2));assert.deepEqual(formatShortcutMark(result.value,result.range,'strong'),{value:source,range:range(at)});
 }
});
test('fenced and indented code plus object payloads stay literal while ordinary inline code retains its raw contents',()=>{
 for(const source of ['```ts\n*literal*\n```','~~~\ntext\n~~~','```\nunfinished','    code','\tcode']){
  const at=source.indexOf('literal')>=0?source.indexOf('literal')+2:source.length;assert.deepEqual(formatShortcutMark(source,range(at),'strong'),{value:source,range:range(at)});
 }
 const object='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0">caption</image>',inside=object.indexOf('caption')+2;assert.deepEqual(formatShortcutMark(object,range(inside),'strong'),{value:object,range:range(inside)});
 const source='`*literal*` prose',result=formatShortcutMark(source,range(source.length-2),'strong');assert.equal(result.value,'**`*literal*` prose**');assert.equal(inlineText(result.value).find(token=>token.kind==='code')?.text,'*literal*');
});
test('explicit selections keep their original semantics and empty lines retain pending format input',()=>{
 const source='one two',selection=range(4,7,true);assert.deepEqual(formatShortcutMark(source,selection,'strong'),formatSourceMark(source,selection,'strong'));
 assert.deepEqual(formatShortcutMark('',range(0),'strong'),{value:'****',range:range(2)});
 const outside={...range(2),inside:false};assert.deepEqual(formatShortcutMark('one',outside,'strong'),{value:'one',range:outside});
});
test('whole-line object projection toggles uniformly and restores outside caret boundaries and all raw attributes',()=>{
 const object='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0" width="160">caption *literal* \ue000</image>',source='left '+object+' right';
 for(const at of [0,2,source.indexOf(object),source.indexOf(object)+object.length,source.length]){
  const result=formatShortcutMark(source,range(at),'strong');assert.equal(result.value,'**'+source+'**');assert.deepEqual(result.range,range(at+2));assert.deepEqual(formatShortcutMark(result.value,result.range,'strong'),{value:source,range:range(at)});
 }
 const second=object.replace('image_0','image_1'),multiple='one '+object+' two '+second+' three',at=multiple.lastIndexOf('three')+2,result=formatShortcutMark(multiple,range(at),'strong');
 assert.equal(result.value,'**'+multiple+'**');assert.deepEqual(result.range,range(at+2));assert.deepEqual(formatShortcutMark(result.value,result.range,'strong'),{value:multiple,range:range(at)});
 assert.deepEqual(formatShortcutMark(object,range(object.length),'strong'),{value:object,range:range(object.length)});
});

test('collapsed inline-code formatting preserves atomic image and table lines without changing source or caret',()=>{
 const image='<image src="../assets/images/'+'c'.repeat(64)+'.png" name="image_0" width="160">caption `literal`</image>';
 for(const object of [image,emptyTableMarkup('')]){
  const source='before\r\nleft '+object+' right\r\nafter',start=source.indexOf(object),end=start+object.length;
  assert.equal(parseBodyObjects(source).length,1);
  for(const at of [start-2,start,end,end+3]){
   const result=formatShortcutMark(source,range(at),'code');assert.equal(parseBodyObjects(result.value).length,1);assert.deepEqual(result,{value:source,range:range(at)});
  }
 }
});

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});
async function fixture(mode:'visual'|'source',initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number,backward?:boolean)=>void;selection:()=>FormattedRange})=>Promise<void>,enabled=true){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,formatShortcuts:enabled}},createElement(mode==='visual'?VisualBodyEditor:MarkdownEditor,{ref,value,onChange:(next:string)=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();const select=(start:number,end=start,backward=false)=>{if(mode==='visual')setVisualEditorSelection(editor,start,end,backward);else setMarkdownEditorSelection(editor,start,end,backward);};const selection=()=>{if(mode==='source')return getMarkdownEditorRange(editor);const current=getVisualEditorSelection(editor);return range(current.offset,current.end,current.backward);};await run({editor,source:()=>value,changes,select,selection});}finally{await act(async()=>root.unmount());host.remove();}
}
const key=(editor:HTMLElement,name:string,shiftKey=false)=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:name,code:name==='+'?'Equal':'',ctrlKey:true,shiftKey,bubbles:true,cancelable:true}));
for(const mode of ['visual','source'] as const){
 test(`${mode}: no-selection format shortcuts affect the current line, retain caret and undo in one step`,async()=>{
  for(const [_mark,delimiter,name,shift] of marks)await fixture(mode,'before\r\nAlpha  beta\r\nafter',async f=>{
   const before=f.source(),at=before.indexOf('Alpha')+2;await act(async()=>f.select(at));await act(async()=>key(f.editor,name,shift));assert.equal(f.source(),'before\r\n'+delimiter+'Alpha  beta'+delimiter+'\r\nafter');assert.deepEqual(f.selection(),range(at+delimiter.length));assert.equal(document.getSelection()?.isCollapsed,true);assert.equal(f.changes.length,1);
   await act(async()=>key(f.editor,'z'));assert.equal(f.source(),before);assert.deepEqual(f.selection(),range(at));await act(async()=>key(f.editor,'y'));assert.deepEqual(f.selection(),range(at+delimiter.length));
   await act(async()=>key(f.editor,name,shift));assert.equal(f.source(),before);assert.deepEqual(f.selection(),range(at));
  });
 });
 test(`${mode}: disabled shortcuts and collapsed code literals do not emit changes`,async()=>{
  await fixture(mode,'Alpha',async f=>{await act(async()=>f.select(2));await act(async()=>key(f.editor,'b'));assert.equal(f.source(),'Alpha');assert.equal(f.changes.length,0);},false);
  await fixture(mode,'```\n*literal*\n```',async f=>{await act(async()=>f.select(7));await act(async()=>key(f.editor,'b'));assert.equal(f.source(),'```\n*literal*\n```');assert.equal(f.changes.length,0);});
 });
 test(`${mode}: whole-line formatting across an inline object preserves its source and outside caret`,()=>{
  const object='<image src="../assets/images/'+'b'.repeat(64)+'.png" name="image_0" layout="inline" width="80">caption</image>',source='left '+object+' right';
  return fixture(mode,source,async f=>{const at=source.lastIndexOf('right')+2;await act(async()=>f.select(at));await act(async()=>key(f.editor,'b'));assert.equal(f.source(),'**'+source+'**');assert.deepEqual(f.selection(),range(at+2));await act(async()=>key(f.editor,'b'));assert.equal(f.source(),source);assert.deepEqual(f.selection(),range(at));});
 });
 test(`${mode}: collapsed inline-code shortcut keeps objects atomic and creates no change or history entry`,()=>{
  const object='<image src="../assets/images/'+'d'.repeat(64)+'.png" name="image_0" layout="inline" width="80">caption</image>',source='left '+object+' right';
  return fixture(mode,source,async f=>{const at=source.length;await act(async()=>f.select(at));await act(async()=>key(f.editor,'`'));assert.equal(parseBodyObjects(f.source()).length,1);assert.equal(f.source(),source);assert.deepEqual(f.selection(),range(at));assert.equal(f.changes.length,0);await act(async()=>key(f.editor,'b'));assert.equal(f.source(),'**'+source+'**');await act(async()=>key(f.editor,'z'));assert.equal(f.source(),source);assert.deepEqual(f.selection(),range(at));});
 });
}
