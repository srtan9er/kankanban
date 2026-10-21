import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,insertVisualEditorMarkup,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const range=(start:number)=>({offset:start,end:start,backward:false,inside:true});
const key=(editor:HTMLElement,key:string,ctrlKey=false,shiftKey=false)=>editor.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey,shiftKey}));
const input=(editor:HTMLElement,text:string,inputType='insertText')=>editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType,data:text}));
async function fixture(initial:string,at:number,run:(f:{editor:HTMLDivElement;source:()=>string;changes:string[];slot:()=>HTMLElement;select:()=>void})=>Promise<void>,options:{rendererOnly?:boolean;selectFirst?:boolean;scope?:'line'|'none';cardId?:string}={}){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:options.scope??'none'}},createElement(VisualBodyEditor,{ref,value,...(options.cardId?{id:options.cardId}:{}),onChange:next=>{value=next;changes.push(next);render();}})));
 try{
  await act(async()=>render());const editor=ref.current!;editor.focus();
  // This fixture verifies the renderer/editor metadata contract independently.
  // Renderer-specific tests cover when the view-only paragraph is emitted.
  const slot=()=>{
   let element=editor.querySelector<HTMLElement>(`[data-editor-code-exit-at="${at}"]`);if(element){const mapped=element.matches('[data-source-start]')?element:element.querySelector<HTMLElement>('[data-source-start]');if(mapped)return mapped;}
   assert.ok(!options.rendererOnly,'the real renderer must expose the declared code-exit slot');const paragraph=document.createElement('p');paragraph.dataset.mdKind='p';paragraph.className='rich-text-paragraph rich-text-inset';paragraph.dataset.editorCodeExitAt=String(at);element=document.createElement('span');element.dataset.sourceStart=String(at);element.dataset.sourceEnd=String(at);element.dataset.editorCaretHost='true';const br=document.createElement('br');br.dataset.editorCaretTail='true';element.append(br);paragraph.append(element);(editor.querySelector('.rich-image-flow')??editor).append(paragraph);return element;
  };
  const select=()=>{const element=slot(),selection=document.getSelection()!,dom=document.createRange();dom.setStart(element,0);dom.collapse(true);selection.removeAllRanges();selection.addRange(dom);editor.dispatchEvent(new Event('selectionchange',{bubbles:true}));};
  if(options.selectFirst!==false)await act(async()=>select());await run({editor,source:()=>value,changes,slot,select});
 }finally{await act(async()=>root.unmount());host.remove();}
}

test('typing in a declared code-exit slot starts an ordinary paragraph outside the closing fence',async()=>{
 for(const newline of ['\n','\r\n'])for(const suffix of ['',newline+'> next',newline+'```\nsecond\n```']){
  const code=['```','code','```'].join(newline),source=code+suffix;await fixture(source,code.length,async f=>{
   assert.equal(f.source(),source,'the empty view slot never saves filler');assert.equal(f.changes.length,0);await act(async()=>input(f.editor,'x'));assert.equal(f.source(),code+newline+'x'+suffix);assert.deepEqual({...getVisualEditorSelection(f.editor),beforeContent:undefined},{...range(code.length+newline.length+1),beforeContent:undefined});assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);await act(async()=>key(f.editor,'y',true));assert.equal(f.source(),code+newline+'x'+suffix);
  },{rendererOnly:true});
 }
});

test('real renderer code-exit slots materialize typed text as ordinary paragraphs at EOF and between structural blocks',async()=>{
 const image='<image src="../assets/images/'+'b'.repeat(64)+'.png" name="image_0" layout="float" width="20" height="20" x="400" y="400"></image>';
 for(const scope of ['line','none'] as const)for(const newline of ['\n','\r\n'])for(const suffix of ['',newline+'> next',newline+'```'+newline+'second'+newline+'```',newline+image]){
  const code=['```','code','```'].join(newline),source=code+suffix;await fixture(source,code.length,async f=>{
   assert.equal(f.changes.length,0);assert.equal(f.source(),source);assert.equal(f.slot().textContent,'');await act(async()=>input(f.editor,'x'));assert.equal(f.source(),code+newline+'x'+suffix);assert.ok([...f.editor.querySelectorAll('[data-md-kind="p"]')].some(paragraph=>paragraph.textContent==='x'));assert.ok(f.editor.querySelector('pre')!.textContent!.replace(/\r/g,'').includes('code'));assert.equal(getVisualEditorSelection(f.editor).offset,code.length+newline.length+1);
  },{rendererOnly:true,scope});
 }
});

test('a real card keeps code collapsed while selecting its exit, typing ordinary prose and undoing back to the slot',async()=>{
 for(const scope of ['none','line'] as const)for(const newline of ['\n','\r\n']){
  const source=['```','first','second','```'].join(newline);await fixture(source,source.length,async f=>{
   const code=()=>f.editor.querySelector<HTMLElement>('[data-block-kind="code"]')!;assert.equal(code().dataset.collapsed,'true','a real card starts with its code frame collapsed');assert.equal(f.slot().textContent,'');assert.equal(f.changes.length,0);
   await act(async()=>f.select());assert.equal(code().dataset.collapsed,'true','the exit offset is outside the code source range');assert.equal(getVisualEditorSelection(f.editor).offset,source.length);
   await act(async()=>input(f.editor,'x'));assert.equal(f.source(),source+newline+'x');assert.equal(code().dataset.collapsed,'true');assert.ok([...f.editor.querySelectorAll('[data-md-kind="p"]')].some(paragraph=>paragraph.textContent==='x'));
   await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);assert.equal(code().dataset.collapsed,'true');assert.equal(f.slot().textContent,'');await act(async()=>f.select());assert.equal(getVisualEditorSelection(f.editor).offset,source.length);assert.equal(code().dataset.collapsed,'true');
  },{rendererOnly:true,selectFirst:false,scope,cardId:'code-exit-card'});
 }
});

test('format and heading shortcuts at a real code exit start ordinary prose and undo as one source transaction',async()=>{
 for(const newline of ['\n','\r\n'])for(const command of ['b','1'])for(const suffix of ['',newline+'> next']){
  const code=['```','code','```'].join(newline),source=code+suffix;await fixture(source,code.length,async f=>{
   await act(async()=>key(f.editor,command,true));assert.equal(f.source(),code+newline+(command==='b'?'****':'# ')+suffix);assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);await act(async()=>key(f.editor,'y',true));await act(async()=>input(f.editor,'x'));assert.equal(f.source(),code+newline+(command==='b'?'**x**':'# x')+suffix);
  },{rendererOnly:true});
 }
});

test('both Enter paths and Shift+Enter materialize the virtual code-exit line in one transaction',async()=>{
 for(const newline of ['\n','\r\n'])for(const native of [false,true])for(const soft of [false,true]){
  const source=['~~~','code','~~~'].join(newline);await fixture(source,source.length,async f=>{await act(async()=>native?input(f.editor,'',soft?'insertLineBreak':'insertParagraph'):key(f.editor,'Enter',false,soft));assert.equal(f.source(),source+newline+newline);assert.equal(getVisualEditorSelection(f.editor).offset,f.source().length);assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);});
 }
});

test('paste, replacement text and explicit markup insertion use the same code-exit boundary',async()=>{
 const source='```\ncode\n```',payload='**one**\ntwo';
 for(const kind of ['paste','replacement','markup'] as const)await fixture(source,source.length,async f=>{
  await act(async()=>{if(kind==='replacement')input(f.editor,payload,'insertReplacementText');else if(kind==='markup')insertVisualEditorMarkup(f.editor,payload);else{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:(type:string)=>type==='text/plain'?payload:''}});f.editor.dispatchEvent(event);}});assert.equal(f.source(),source+'\n'+payload);assert.equal(f.changes.length,1);assert.equal(getVisualEditorSelection(f.editor).offset,f.source().length);
 });
});

test('Backspace and Delete on the view-only exit cannot erase the closing fence or following block',async()=>{
 for(const suffix of ['','\n> next'])for(const name of ['Backspace','Delete']){
  const code='```\ncode\n```',source=code+suffix;await fixture(source,code.length,async f=>{await act(async()=>key(f.editor,name));assert.equal(f.source(),source);assert.equal(f.changes.length,0);assert.equal(getVisualEditorSelection(f.editor).offset,code.length);});
 }
});

test('IME at a code-exit slot inserts only its text into the new ordinary paragraph',()=>{
 const source='```\ncode\n```';return fixture(source,source.length,async f=>{await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));const text=document.createTextNode('中文');f.slot().prepend(text);await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'中文'})));assert.equal(f.source(),source+'\n中文');assert.equal(f.changes.length,1);assert.equal(getVisualEditorSelection(f.editor).offset,f.source().length);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);});
});

test('normal text and explicit selection deletion retain their existing source semantics',async()=>{
 const source='```\ncode\n```\nplain';await fixture(source,source.indexOf('plain'),async f=>{
  await act(async()=>setVisualEditorSelection(f.editor,source.length));await act(async()=>input(f.editor,'x'));assert.equal(f.source(),source+'x');await act(async()=>setVisualEditorSelection(f.editor,source.length,f.source().length));await act(async()=>key(f.editor,'Backspace'));assert.equal(f.source(),source);
 });
});

test('deleting a real terminal exit newline leaves the closing fence intact and allows the virtual exit again',async()=>{
 for(const newline of ['\n','\r\n']){
  const code=['```','code','```'].join(newline);await fixture(code+newline,code.length,async f=>{
   await act(async()=>setVisualEditorSelection(f.editor,f.source().length));await act(async()=>key(f.editor,'Backspace'));assert.equal(f.source(),code);await act(async()=>f.select());await act(async()=>key(f.editor,'Backspace'));assert.equal(f.source(),code);await act(async()=>input(f.editor,'x'));assert.equal(f.source(),code+newline+'x');
  },{rendererOnly:true,selectFirst:false});
 }
});
