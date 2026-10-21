import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {VisualBodyEditor,getVisualEditorSelection,setVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {RichImageBody} from '../src/webview/RichImageBody.tsx';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const image=`<image src="../assets/images/${'c'.repeat(64)}.png" layout="float" name="image_0" width="30" height="20" x="400" y="400"></image>`;
const cases=[{name:'empty body',source:'',offset:0},{name:'plain blank paragraph',source:'first\n\nlast',offset:6},{name:'quote',source:'>',offset:1},{name:'code',source:'```\n\n```',offset:4},{name:'list',source:'- ',offset:2},{name:'task',source:'- [ ] ',offset:6},{name:'free gap',source:'first\n\nlast\n'+image,offset:6}] as const;
async function fixture(initial:string,run:(f:{editor:HTMLDivElement;source:()=>string;select:(start:number,end?:number)=>void;input:(text:string)=>void;key:(key:string,ctrl?:boolean)=>void})=>Promise<void>){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),style=document.createElement('style');document.body.append(host);style.textContent=['image-layout.css','markdown-syntax-reveal.css'].map(file=>readFileSync(new URL('../src/webview/'+file,import.meta.url),'utf8')).join('\n');document.head.append(style);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:'none',autoContinueBlocks:false}},createElement(VisualBodyEditor,{ref,value,placeholder:'Body',onChange:next=>{value=next;render();}})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();await run({editor,source:()=>value,select:(start,end=start)=>setVisualEditorSelection(editor,start,end),input:text=>editor.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:text})),key:(key,ctrl=false)=>editor.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:ctrl}))});}finally{await act(async()=>root.unmount());host.remove();style.remove();}
}
function caretHost(editor:HTMLElement,offset:number){const host=editor.querySelector<HTMLElement>(`[data-editor-caret-host][data-source-start="${offset}"][data-source-end="${offset}"]`);assert.ok(host,'empty source has an in-flow native caret host');const br=host.querySelector<HTMLBRElement>(':scope > br[data-editor-caret-tail]');assert.ok(br);assert.equal(br.hasAttribute('data-source-start'),false);assert.equal(br.hasAttribute('data-source-end'),false);assert.notEqual(br.getAttribute('contenteditable'),'false');assert.equal(host.textContent,'');assert.notEqual(host.style.position,'absolute');assert.notEqual(host.style.width,'0px');assert.notEqual(getComputedStyle(host).display,'inline-flex');assert.equal(editor.querySelector('[data-editor-caret-anchor]'),null,'no coordinate-driven or ZWSP anchor is added');const selection=document.getSelection()!;assert.equal(selection.anchorNode,host);assert.equal(selection.anchorOffset,[...host.childNodes].indexOf(br));assert.equal(selection.isCollapsed,true);return host;}

for(const entry of cases)test(`${entry.name}: native selection stays before an in-flow BR and typing/undo preserves source`,()=>fixture(entry.source,async f=>{
 await act(async()=>f.select(entry.offset));caretHost(f.editor,entry.offset);assert.equal(getVisualEditorSelection(f.editor).offset,entry.offset);
 await act(async()=>f.input('字'));assert.equal(f.source(),entry.source.slice(0,entry.offset)+'字'+entry.source.slice(entry.offset));assert.equal(getVisualEditorSelection(f.editor).offset,entry.offset+1);
 await act(async()=>f.key('z',true));assert.equal(f.source(),entry.source);await act(async()=>f.select(entry.offset));caretHost(f.editor,entry.offset);
}));

test('native multiline code uses real LF between rows and only one view-only trailing BR',()=>fixture('```\n\n\n\n```',async f=>{
 await act(async()=>f.select(6));const pre=f.editor.querySelector('pre')!;assert.equal(pre.textContent,'\n\n');assert.equal(pre.querySelectorAll('br[data-editor-caret-tail]').length,1);assert.equal(pre.querySelectorAll('[data-editor-caret-host]').length,1);assert.equal(f.source(),'```\n\n\n\n```');
}));

test('copying across two empty endpoints keeps intervening text and excludes caret tails and hints',()=>fixture('\nMiddle\n',async f=>{
 await act(async()=>f.select(0,f.source().length));const event=new Event('copy',{bubbles:true,cancelable:true}),copied=new Map<string,string>();Object.defineProperty(event,'clipboardData',{value:{setData:(type:string,value:string)=>copied.set(type,value)}});await act(async()=>f.editor.dispatchEvent(event));assert.equal(copied.get('text/plain'),'\nMiddle\n');assert.equal(copied.get('application/x-kankanban-markdown'),'\nMiddle\n');assert.equal(f.source(),'\nMiddle\n');
}));

test('IME on an empty native host adds only composed characters to source',()=>fixture('',async f=>{
 await act(async()=>f.select(0));caretHost(f.editor,0);await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'中文'})));assert.equal(f.source(),'中文');assert.equal(getVisualEditorSelection(f.editor).offset,2);assert.equal(f.editor.querySelector('[data-editor-caret-tail]'),null);
}));

test('a true empty renderer without a placeholder also has an ordinary mapped paragraph and caret tail',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);try{await act(async()=>root.render(createElement(RichImageBody,{text:'',images:[]})));const paragraph=host.querySelector('p.rich-text-paragraph.rich-text-inset[data-md-kind="p"]');assert.ok(paragraph);assert.ok(paragraph.querySelector('[data-editor-caret-host][data-source-start="0"][data-source-end="0"] > br[data-editor-caret-tail]'));assert.equal(paragraph.textContent,'');}finally{await act(async()=>root.unmount());host.remove();}
});
