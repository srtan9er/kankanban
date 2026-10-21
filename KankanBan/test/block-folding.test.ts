import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {RichImageBody} from '../src/webview/RichImageBody.tsx';
import {VisualBodyEditor,setVisualEditorSelection,getVisualEditorSelection} from '../src/webview/VisualBodyEditor.tsx';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {markdownEditorOptions} from '../src/core/markdown-editor-options.ts';
import type {MarkdownSyntaxReveal} from '../src/webview/markdown-syntax-reveal.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const image=`<image src="../assets/images/${'a'.repeat(64)}.png" layout="inline" name="image_0" width="120" height="80"></image>`,freeImage=image.replace('layout="inline"','layout="float" x="400" y="400"');
async function fixture(source:string,run:(f:{host:HTMLElement;render:(syntaxReveal?:MarkdownSyntaxReveal)=>Promise<void>;writes:unknown[];bubbles:()=>number})=>Promise<void>,id:string|undefined='card'){
 const host=document.createElement('div'),root=createRoot(host),writes:unknown[]=[],style=document.createElement('style');let bubbles=0;document.body.append(host);style.textContent=['image-layout.css','markdown-syntax-reveal.css'].map(file=>readFileSync(new URL('../src/webview/'+file,import.meta.url),'utf8')).join('\n');document.head.append(style);const render=async(syntaxReveal?:MarkdownSyntaxReveal)=>act(async()=>root.render(createElement('div',{onPointerDown:()=>bubbles++},createElement(RichImageBody,{text:source,images:[],...(id?{id}:{}),send:async request=>{writes.push(request);},...(syntaxReveal?{syntaxReveal}:{})}))));
 try{await render();await run({host,render,writes,bubbles:()=>bubbles});}finally{await act(async()=>root.unmount());host.remove();style.remove();}
}
for(const free of [false,true])for(const kind of ['code','quote'] as const)test(`${free?'free':'native'} ${kind}: cards open with exactly the first visual line and toggle without saving`,()=>{
 const first='abcdefghij'.repeat(10),body=kind==='code'?'```\n'+first+'\nHIDDEN\n```':'> '+first+'\n> HIDDEN',source=body+'\nAfter'+(free?'\n'+freeImage:'');return fixture(source,async f=>{
  let block=f.host.querySelector<HTMLElement>(`[data-block-kind="${kind}"]`)!;assert.ok(block);assert.equal(block.dataset.collapsed,'true');assert.ok(block.textContent!.length<first.length);assert.equal(block.textContent!.includes('HIDDEN'),false);assert.equal(block.querySelectorAll('.rich-flow-line').length,1,'collapsed content constructs one visual line');assert.equal(block.querySelectorAll('.markdown-block-toggle').length,1);
  const button=block.querySelector<HTMLButtonElement>('.markdown-block-toggle')!;const press=new MouseEvent('pointerdown',{bubbles:true,cancelable:true,button:0});await act(async()=>button.dispatchEvent(press));assert.equal(f.bubbles(),0);assert.equal(press.defaultPrevented,true);await act(async()=>button.click());
  block=f.host.querySelector<HTMLElement>(`[data-block-kind="${kind}"]`)!;assert.equal(block.dataset.collapsed,'false');assert.ok(block.textContent!.includes('HIDDEN'));if(!free)assert.equal(getComputedStyle(block.querySelector<HTMLElement>(kind==='code'?'.markdown-block-content':'.rich-quote-line')!).paddingRight,'24px','expanded native content reserves the control width');else assert.ok(parseFloat(block.querySelector<HTMLElement>('.rich-flow-line')!.style.width)<=parseFloat(block.style.width)-24,'expanded free layout reserves the control width');await act(async()=>block.querySelector<HTMLButtonElement>('.markdown-block-toggle')!.click());assert.equal(f.host.querySelector<HTMLElement>(`[data-block-kind="${kind}"]`)!.dataset.collapsed,'true');assert.equal(f.writes.length,0);
 });
});

test('generic Markdown without a card id keeps full content and has no folding controls',()=>fixture('```\nFirst\nSecond\n```\n> Quote one\n> Quote two',async f=>{assert.ok(f.host.querySelector('pre')!.textContent!.includes('Second'));assert.ok(f.host.querySelector('blockquote')!.textContent!.includes('Quote two'));assert.equal(f.host.querySelector('.markdown-block-toggle'),null);},''));

test('active editing can reveal an untouched block, but explicit collapse survives mode changes until clicked',()=>fixture('```\nfirst\nsecond\n```',async f=>{
 const reveal=(start:number):MarkdownSyntaxReveal=>({start,end:start,scope:'line',selection:true,markerStyle:'muted',revealCodeFences:true});await f.render(reveal(0));assert.equal(f.host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'true');await f.render(reveal(6));assert.equal(f.host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'false');await act(async()=>f.host.querySelector<HTMLButtonElement>('.markdown-block-toggle')!.click());assert.equal(f.host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'true');await f.render();await f.render(reveal(6));assert.equal(f.host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'true');await act(async()=>f.host.querySelector<HTMLElement>('[data-block-kind="code"] .rich-image-text')!.click());assert.equal(f.host.querySelector<HTMLElement>('[data-block-kind="code"]')!.dataset.collapsed,'false');
}));

test('pictures start expanded, collapse to their image token and restore without Markdown edits',()=>fixture(image,async f=>{
 let frame=f.host.querySelector<HTMLElement>('.image-placement')!;assert.equal(frame.dataset.imageCollapsed,'false');assert.ok(frame.querySelector('.image-gallery'));assert.equal(frame.querySelector('.image-collapse')===null,true,'editable image controls stay hidden until the image is selected');await act(async()=>frame.click());await act(async()=>frame.querySelector<HTMLButtonElement>('.image-collapse')!.click());frame=f.host.querySelector<HTMLElement>('.image-placement')!;assert.equal(frame.dataset.imageCollapsed,'true');assert.equal(frame.querySelector('.image-gallery'),null);assert.equal(frame.querySelector('.image-collapsed-label')!.textContent,'<image_0>');assert.ok(parseFloat(frame.style.width)<120);await act(async()=>frame.querySelector<HTMLButtonElement>('.image-collapsed-label')!.click());assert.equal(f.host.querySelector<HTMLElement>('.image-placement')!.dataset.imageCollapsed,'false');assert.equal(f.writes.length,0);
}));

test('a collapsed code preview retains the first line indentation and literal tab',()=>fixture('```\n  \tconst x = 1\nsecret\n```',async f=>{
 assert.equal(f.host.querySelector('[data-block-kind="code"]')!.textContent,'  \tconst x = 1');
}));

for(const kind of ['quote','code'] as const)test(`clicking ${kind} content directly expands it without saving body content`,()=>fixture(kind==='quote'?'> First\n> Later':'```\nFirst\nLater\n```',async f=>{
 const block=f.host.querySelector<HTMLElement>(`[data-block-kind="${kind}"]`)!;
 assert.equal(block.dataset.collapsed,'true');await act(async()=>block.querySelector<HTMLElement>('.rich-image-text')!.click());
 assert.equal(f.host.querySelector<HTMLElement>(`[data-block-kind="${kind}"]`)!.dataset.collapsed,'false');
 assert.match(f.host.querySelector(`[data-block-kind="${kind}"]`)!.textContent??'',/Later/);
 assert.equal(f.writes.length,0);
}));

for(const scope of ['line','block','all','none'] as const)for(const composition of [false,true])test(`${scope}: editing a later quote line ${composition?'with IME':'by typing'} keeps the quote expanded and the caret in that line`,async()=>{
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>();document.body.append(host);let value='> First\n> Second\n> Third';
 const render=()=>root.render(createElement(MarkdownEditorPreferences.Provider,{value:markdownEditorOptions({revealScope:scope})},createElement(VisualBodyEditor,{ref,id:'quote-card',value,onChange:next=>{value=next;render();}})));
 try{
  await act(async()=>render());await act(async()=>host.querySelector<HTMLButtonElement>('.markdown-block-toggle')!.click());
  await act(async()=>setVisualEditorSelection(ref.current!,value.length));
  assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'false');
  await act(async()=>{
   if(composition){ref.current!.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));ref.current!.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'字'}));}
   else ref.current!.dispatchEvent(new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'字'}));
  });
  assert.equal(value,'> First\n> Second\n> Third字');
  assert.equal(host.querySelector<HTMLElement>('[data-block-kind="quote"]')!.dataset.collapsed,'false');
  assert.match(host.querySelector('[data-block-kind="quote"]')!.textContent??'',/Third字/);
  assert.equal(getVisualEditorSelection(ref.current!).offset,value.length);
 }finally{await act(async()=>root.unmount());host.remove();}
});
