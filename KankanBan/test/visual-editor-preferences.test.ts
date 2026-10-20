import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS,type MarkdownEditorOptions} from '../src/core/markdown-editor-options.ts';
import {MarkdownEditor} from '../src/webview/MarkdownEditor.tsx';
import {readMarkdownEditor,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const nativeStyle=getComputedStyle,bodyStyle=document.createElement('div').style;bodyStyle.fontSize='13px';bodyStyle.lineHeight='20.8px';bodyStyle.fontFamily='sans-serif';Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.closest('.rich-image-body')?bodyStyle:nativeStyle(element)});

async function fixture(source:string,run:(editor:HTMLDivElement,changes:string[],options:(next:Partial<MarkdownEditorOptions>)=>void)=>Promise<void>,initialOptions:Partial<MarkdownEditorOptions>={}){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=source,options={...DEFAULT_MARKDOWN_EDITOR_OPTIONS,...initialOptions};
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:options},createElement(VisualBodyEditor,{ref,value,initialSourceOffset:source.indexOf('one')>=0?source.indexOf('one'):0,onChange:next=>{value=next;changes.push(next);render();}})));
 try{await act(async()=>render());ref.current!.focus();await run(ref.current!,changes,next=>{options={...options,...next};render();});}finally{await act(async()=>root.unmount());host.remove();}
}
const selection=async(editor:HTMLDivElement,start:number,end=start)=>{await act(async()=>{setVisualEditorSelection(editor,start,end);document.dispatchEvent(new Event('selectionchange'));});};
const markers=(editor:Element)=>[...editor.querySelectorAll<HTMLElement>('[data-markdown-syntax]')].map(node=>Number(node.dataset.sourceStart));
const key=(editor:Element,key:string,options:KeyboardEventInit={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));

test('local preferences disable formatting shortcuts and spellcheck without changing source',()=>fixture('one',async(editor,changes)=>{
 assert.equal(editor.getAttribute('spellcheck'),'false');await selection(editor,0,3);await act(async()=>key(editor,'b',{ctrlKey:true}));assert.deepEqual(changes,[]);assert.equal(editor.textContent,'one');
},{formatShortcuts:false,spellcheck:false}));

test('default reveal follows current source line and does not remount the presentation within that line',()=>fixture('**one**\n*two*',async(editor,changes)=>{
 assert.deepEqual(markers(editor),[0,5]);const original=editor.querySelector('[data-markdown-syntax]');
 await selection(editor,3);assert.equal(editor.querySelector('[data-markdown-syntax]'),original);assert.equal(getVisualEditorSelection(editor).offset,3);
 await selection(editor,10);assert.deepEqual(markers(editor),[8,12]);assert.equal(getVisualEditorSelection(editor).offset,10);assert.deepEqual(changes,[]);
 await act(async()=>key(editor,'z',{ctrlKey:true}));assert.deepEqual(changes,[]);
}));

test('selection and presentation options preserve the source selection and never emit a save',()=>fixture('**one**\n\n*two*',async(editor,changes,options)=>{
 await selection(editor,3,12);assert.equal(markers(editor).length,4);
 await act(async()=>options({revealSelection:false,markerStyle:'accent'}));assert.deepEqual(markers(editor),[9,13]);assert.deepEqual({...getVisualEditorSelection(editor),beforeContent:undefined},{beforeContent:undefined,offset:3,end:12,backward:false,inside:true});
 await act(async()=>options({revealScope:'none'}));assert.deepEqual(markers(editor),[]);assert.equal(getVisualEditorSelection(editor).offset,3);assert.equal(getVisualEditorSelection(editor).end,12);assert.deepEqual(changes,[]);
}));

test('pointer selections and Chinese IME freeze reveal DOM until their transaction ends',()=>fixture('**one**\n*two*',async(editor,changes,options)=>{
 const first=editor.querySelector('[data-markdown-syntax]');await act(async()=>editor.dispatchEvent(new Event('pointerdown',{bubbles:true})));
 await selection(editor,10);assert.equal(editor.querySelector('[data-markdown-syntax]'),first);
 await act(async()=>document.dispatchEvent(new Event('pointerup',{bubbles:true})));assert.deepEqual(markers(editor),[8,12]);
 const beforeComposition=editor.querySelector('[data-markdown-syntax]');await act(async()=>editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));
 await selection(editor,3);await act(async()=>options({markerStyle:'accent'}));assert.equal(editor.querySelector('[data-markdown-syntax]'),beforeComposition);
 await act(async()=>editor.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true})));assert.deepEqual(markers(editor),[0,5]);assert.deepEqual(changes,[]);
}));

test('plain copy omits revealed markers while the internal MIME still carries balanced Markdown',()=>fixture('**one**\n*two*',async(editor,changes)=>{
 await selection(editor,0,13);const data=new Map<string,string>(),event=new Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});
 await act(async()=>editor.dispatchEvent(event));assert.equal(data.get('text/plain'),'one\ntwo');assert.equal(data.get('application/x-kankanban-markdown'),'**one**\n*two*');assert.deepEqual(changes,[]);
},{copyFormat:'plain',revealScope:'all'}));

test('plain copy names protected image and table atoms without leaking object controls or attributes',async()=>{
 const {emptyTableMarkup}=await import('../src/core/table-markdown.ts'),image='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" width="160" name="image_3">caption</image>',table=emptyTableMarkup(''),source=image+'\n'+table;
 await fixture(source,async(editor)=>{
  await selection(editor,0,source.length);const data=new Map<string,string>(),event=new Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});
  await act(async()=>editor.dispatchEvent(event));assert.equal(data.get('text/plain'),'<image_3>\n<table_0>');assert.ok(data.get('application/x-kankanban-markdown')?.includes(image));assert.ok(data.get('application/x-kankanban-markdown')?.includes(table));
 },{copyFormat:'plain'});
});

test('deleting a visible syntax character edits precisely that source character, including triple and empty stars',async()=>{
 for(const [source,start,end,keyName,expected] of [['***both***',9,9,'Backspace','***both**'],['***both***',8,9,'Backspace','***both**'],['****',2,2,'Backspace','***']] as const)await fixture(source,async(editor,changes)=>{
  await selection(editor,start,end);await act(async()=>key(editor,keyName));assert.equal(changes.at(-1),expected);
 },{revealScope:'all'});
});

test('native window blur releases pointer reveal freeze and preference changes do not steal an outside selection',()=>fixture('**one**\n*two*',async(editor,changes,options)=>{
 await act(async()=>editor.dispatchEvent(new Event('pointerdown',{bubbles:true})));await selection(editor,10);await act(async()=>window.dispatchEvent(new Event('blur')));assert.deepEqual(markers(editor),[8,12]);
 const outside=document.createElement('input');document.body.append(outside);try{outside.focus();document.getSelection()!.removeAllRanges();await act(async()=>options({revealScope:'all'}));assert.equal(document.activeElement,outside);assert.equal(document.getSelection()!.rangeCount,0);assert.deepEqual(changes,[]);}finally{outside.remove();}
}));

test('Windows Ctrl+Shift+Equal uses the real plus key to insert superscript source',()=>fixture('one',async(editor,changes)=>{
 await selection(editor,0,3);await act(async()=>key(editor,'+',{code:'Equal',ctrlKey:true,shiftKey:true}));assert.equal(changes.at(-1),'^one^');
}));

test('visual plain copy pasted into source mode preserves Markdown and full protected objects internally',()=>fixture('**one**\n<image src="../assets/images/'+ 'a'.repeat(64)+'.png" name="image_3">caption</image>',async(editor)=>{
 const source=getVisualEditorSelection(editor).beforeContent;await selection(editor,0,source.length);const data=new Map<string,string>(),copyEvent=new Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(copyEvent,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});await act(async()=>editor.dispatchEvent(copyEvent));assert.equal(data.get('text/plain'),'one\n<image_3>');
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);let value='';const render=()=>root.render(createElement(MarkdownEditor,{value,onChange:next=>{value=next;render();}}));
 try{await act(async()=>render());const target=host.querySelector<HTMLDivElement>('[data-markdown-editor]')!;target.focus();setMarkdownEditorSelection(target,0);const pasteEvent=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(pasteEvent,'clipboardData',{value:{getData:(mime:string)=>data.get(mime)??'',files:[]}});await act(async()=>target.dispatchEvent(pasteEvent));assert.equal(readMarkdownEditor(target),source);}finally{await act(async()=>root.unmount());host.remove();}
},{copyFormat:'plain'}));

test('copy and cut of visible source markers retain raw syntax instead of an empty semantic slice',async()=>{
 for(const [start,end] of [[0,1],[5,7]] as const)await fixture('**one**',async(editor,changes)=>{
  await selection(editor,start,end);const data=new Map<string,string>();const clipboard=(type:string)=>{const event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});return event;};
  await act(async()=>editor.dispatchEvent(clipboard('copy')));assert.equal(data.get('application/x-kankanban-markdown'),'**one**'.slice(start,end));assert.equal(data.get('text/plain'),'**one**'.slice(start,end));
  await act(async()=>editor.dispatchEvent(clipboard('cut')));assert.equal(changes.at(-1),'**one**'.slice(0,start)+'**one**'.slice(end));
 },{revealScope:'all'});
});

test('copying fully revealed source retains exact CRLF, tail spaces and delimiter spelling internally',()=>fixture('#   one  \r\n\r\n***two***  \r\n',async(editor)=>{
 const source=getVisualEditorSelection(editor).beforeContent;await selection(editor,0,source.length);const data=new Map<string,string>(),event=new Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});await act(async()=>editor.dispatchEvent(event));assert.equal(data.get('application/x-kankanban-markdown'),source);assert.equal(data.get('text/plain'),source);
},{revealScope:'all'}));

test('source ranges including leading and trailing empty lines remain noncollapsed in both directions and Ctrl+A',async()=>{
 for(const source of ['\none\n','\none\n\n'])await fixture(source,async(editor)=>{
  for(const backward of [false,true]){await act(async()=>{setVisualEditorSelection(editor,0,source.length,backward);document.dispatchEvent(new Event('selectionchange'));});const range=getVisualEditorSelection(editor);assert.equal(range.offset,0);assert.equal(range.end,source.length);assert.equal(range.backward,backward);assert.ok(document.getSelection()!.toString().includes('one'));}
  await selection(editor,2);await act(async()=>key(editor,'a',{ctrlKey:true}));document.dispatchEvent(new Event('selectionchange'));assert.equal(getVisualEditorSelection(editor).offset,0);assert.equal(getVisualEditorSelection(editor).end,source.length);assert.ok(document.getSelection()!.toString().includes('one'));
 });
});

test('plain copy includes selected leading and trailing newlines and selections containing only empty lines',async()=>{
 for(const [source,start,end,expected] of [['one\ntwo',0,4,'one\n'],['\none\n\n',0,6,'\none\n\n'],['\n\none',0,2,'\n\n']] as const)await fixture(source,async(editor)=>{
  await selection(editor,start,end);const data=new Map<string,string>(),event=new Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{setData:(mime:string,value:string)=>data.set(mime,value)}});await act(async()=>editor.dispatchEvent(event));assert.equal(data.get('text/plain'),expected);
 },{copyFormat:'plain'});
});
