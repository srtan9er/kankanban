import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {RichImageBody} from '../src/webview/RichImageBody.tsx';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const image=`<image src="../assets/images/${'b'.repeat(64)}.png" layout="float" name="image_0" width="30" height="20" x="400" y="400"></image>`;
async function fixture(source:string,free:boolean,run:(host:HTMLElement)=>void,reveal=false){
 const host=document.createElement('div'),root=createRoot(host),style=document.createElement('style');document.body.append(host);style.textContent=readFileSync(new URL('../src/webview/image-layout.css',import.meta.url),'utf8')+'\n'+readFileSync(new URL('../src/webview/markdown-syntax-reveal.css',import.meta.url),'utf8')+'\n.rich-image-body blockquote{font-size:18px;line-height:32px;padding:7px 11px;border:2px solid rgb(12,34,56);margin:3px 0 5px;background:rgb(210,220,230)}';document.head.append(style);
 try{await act(async()=>root.render(createElement(RichImageBody,{text:source+(free?'\n'+image:''),images:[],...(reveal?{syntaxReveal:{start:0,end:source.length,scope:'all' as const,selection:true,markerStyle:'muted' as const,revealCodeFences:true}}:{})})));run(host);}finally{await act(async()=>root.unmount());host.remove();style.remove();}
}

for(const free of [false,true])test(`${free?'free':'native'}: consecutive explicit quote rows share one themed box and empty rows remain full lines`,()=>fixture('> Alpha\n>\n> **Beta**',free,host=>{
 const quotes=host.querySelectorAll<HTMLElement>('blockquote');assert.equal(quotes.length,1);const quote=quotes[0]!,rows=[...quote.querySelectorAll<HTMLElement>('.rich-quote-line')];assert.equal(rows.length,3);assert.deepEqual(rows.map(row=>row.textContent),['Alpha','','Beta']);assert.equal(quote.style.lineHeight,'32px');assert.ok(parseFloat(free?quote.style.height:quote.style.minHeight)>=96);
 const css=getComputedStyle(quote);assert.equal(css.borderLeftWidth,'2px');assert.equal(css.paddingTop,'7px');assert.equal(css.backgroundColor,'rgb(210, 220, 230)');assert.ok(quote.querySelector('[data-editor-caret-host][data-source-start="9"] > br[data-editor-caret-tail]'));assert.equal(quote.querySelectorAll('[data-editor-caret-tail]').length,1,'only the empty logical row has a view-only tail');
 for(const row of rows)assert.ok(parseFloat(row.style.minHeight||row.style.height)>=32);assert.ok(quote.querySelector('[data-source-start="2"][data-source-end="7"]'));assert.ok(quote.querySelector('[data-source-start="14"][data-source-end="18"]'));
 if(free){assert.equal(quote.style.left,'16px');assert.equal(quote.style.top,'15px','outer border starts after the theme margin; padding remains inside the one quote box');assert.equal(quote.style.width,'262px');assert.equal(quote.style.height,'96px');assert.equal(css.boxSizing,'content-box');for(const row of rows){assert.equal(row.style.height,'32px');assert.equal(row.querySelector<HTMLElement>('.rich-flow-line')!.style.left,'0px');}}
}));

for(const free of [false,true])test(`${free?'free':'native'}: an ordinary blank row, normal text and malformed quote prefix each split quote groups`,()=>fixture('> A\n> B\n\n> C\nplain\n> D\n>not a quote\n> E',free,host=>{
 const quotes=[...host.querySelectorAll<HTMLElement>('blockquote')];assert.equal(quotes.length,4);assert.deepEqual(quotes.map(quote=>quote.querySelectorAll('.rich-quote-line').length),[2,1,1,1]);assert.ok(host.querySelector('.paragraph-gap'));assert.ok(host.querySelector('.rich-image-flow')!.textContent!.includes('>not a quote'));
}));

for(const free of [false,true])test(`${free?'free':'native'}: CRLF and per-row revealed prefixes retain original source mappings inside a shared quote`,()=>fixture('> A\r\n>\r\n> **B**',free,host=>{
 const quotes=host.querySelectorAll('blockquote');assert.equal(quotes.length,1);const rows=[...quotes[0]!.querySelectorAll('.rich-quote-line')];assert.equal(rows.length,3);assert.deepEqual(rows.map(row=>row.textContent),['> A','>','> **B**']);for(const [i,row] of rows.entries()){const prefix=[...row.querySelectorAll<HTMLElement>('[data-markdown-syntax]')].filter(segment=>Number(segment.dataset.sourceEnd)<=[2,6,10][i]!);assert.ok(prefix.length);assert.equal(prefix.map(segment=>segment.textContent).join(''),i===1?'>':'> ');}
 for(const segment of quotes[0]!.querySelectorAll<HTMLElement>('[data-source-start]')){const start=Number(segment.dataset.sourceStart),end=Number(segment.dataset.sourceEnd);assert.equal(segment.textContent,'> A\r\n>\r\n> **B**'.slice(start,end));}
},true));
