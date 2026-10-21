import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {RichImageBody} from '../src/webview/RichImageBody.tsx';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
const picture=`<image src="../assets/images/${'a'.repeat(64)}.png" layout="float" name="image_0" width="40" height="30" x="1000" y="1000"></image>`;
const themes=[{size:18,line:32,quote:36,code:28},{size:11,line:19.5,quote:23,code:21.25}] as const;
async function fixture(text:string,free:boolean,theme:typeof themes[number],run:(host:HTMLElement)=>void){
 const host=document.createElement('div'),root=createRoot(host),style=document.createElement('style');document.body.append(host);style.textContent=`.rich-image-body p{font-family:serif;font-size:${theme.size}px;line-height:${theme.line}px;margin:3px 0 5px}.rich-image-body blockquote{font-size:${theme.size+2}px;line-height:${theme.quote}px;padding:9px 12px;border:2px solid;margin:3px 0 5px}.rich-image-body pre{font-size:${theme.size-1}px;line-height:${theme.code}px;padding:12px;border:1px solid;margin:3px 0 5px}.rich-image-body .paragraph-gap{height:10px}`;document.head.append(style);
 try{await act(async()=>root.render(createElement(RichImageBody,{text:text+(free?'\n'+picture:''),images:[]})));run(host);}finally{await act(async()=>root.unmount());host.remove();style.remove();}
}

for(const free of [false,true])test(`${free?'free':'native'}: blank paragraphs keep the normal theme line height, inset structure and source boundaries`,async()=>{
 for(const theme of themes)await fixture('first\n\n\nlast',free,theme,host=>{
  const blanks=[...host.querySelectorAll<HTMLElement>('.rich-image-flow > [data-source-start]')].filter(element=>['6','7'].includes(element.dataset.sourceStart??''));assert.equal(blanks.length,2);
  for(const [i,blank] of blanks.entries()){
   assert.ok(Math.max(parseFloat(getComputedStyle(blank).height)||0,parseFloat(blank.style.minHeight)||0)>=theme.line,`an empty row must allocate at least ${theme.line}px: ${blank.outerHTML}`);assert.ok(blank.classList.contains('paragraph-gap'));
   assert.equal(blank.dataset.mdKind,'p');assert.equal(blank.dataset.sourceStart,String(6+i));assert.equal(blank.dataset.sourceEnd,String(6+i));assert.equal(blank.style.fontSize,`${theme.size}px`);assert.equal(blank.style.lineHeight,`${theme.line}px`);assert.ok(parseFloat(blank.style.minHeight)>=theme.line);
   const source=blank.querySelector<HTMLElement>('.rich-image-text[data-source-start]')!;assert.ok(source,'empty rows have the same local mapped text span as nonempty paragraphs');assert.equal(source.textContent,'');assert.equal(source.dataset.sourceStart,String(6+i));assert.equal(source.dataset.sourceEnd,String(6+i));
   if(free){const line=blank.querySelector<HTMLElement>('.rich-flow-line')!;assert.ok(line);assert.equal(parseFloat(blank.style.height),theme.line);assert.equal(parseFloat(line.style.height),theme.line);assert.equal(parseFloat(line.style.left),16);assert.equal(line.style.top,'0px');}
   else{assert.equal(blank.tagName,'P');assert.ok(blank.classList.contains('rich-text-paragraph'));assert.ok(blank.classList.contains('rich-text-inset'));}
  }
  if(free)assert.equal(parseFloat(blanks[1]!.style.top)-parseFloat(blanks[0]!.style.top),theme.line+8,'empty rows allocate the same themed before/after spacing as filled paragraphs');
  assert.equal(host.querySelector('.rich-image-flow')!.textContent,'firstlast','layout never inserts source characters or visible fillers');
 });
});

for(const free of [false,true])test(`${free?'free':'native'}: every empty or mixed code row reserves a full code theme line`,async()=>{
 for(const theme of themes)for(const source of ['```\n```','```\n\n\n\n```','```\nx\n\nz\n```'])await fixture(source,free,theme,host=>{
  const pre=host.querySelector<HTMLElement>('pre')!,rows=source==='```\n```'?1:3;assert.ok(pre);assert.equal(pre.style.lineHeight,`${theme.code}px`);assert.ok(parseFloat(free?pre.style.height:pre.style.minHeight)>=rows*theme.code,'a code container reserves its logical line count even when every row is empty');
  if(free){const lines=[...pre.querySelectorAll<HTMLElement>('.rich-flow-line')];assert.equal(lines.length,rows);for(const line of lines)assert.equal(parseFloat(line.style.height),theme.code);}
  assert.equal(pre.textContent,source==='```\n```'?'':source.includes('x')?free?'xz':'x\n\nz':free?'':'\n\n');
 });
});

for(const free of [false,true])test(`${free?'free':'native'}: empty quoted rows retain the nonempty quote theme line and an empty source span`,async()=>{
 for(const theme of themes)await fixture('> First\n>\n> Last',free,theme,host=>{
  const quotes=[...host.querySelectorAll<HTMLElement>('blockquote')];assert.equal(quotes.length,1);const quote=quotes[0]!;assert.equal(quote.style.lineHeight,`${theme.quote}px`);assert.ok(parseFloat(free?quote.style.height:quote.style.minHeight)>=theme.quote*3);const rows=[...quote.querySelectorAll<HTMLElement>('.rich-quote-line')];assert.equal(rows.length,3);
  const empty=rows[1]!,mapped=empty.querySelector<HTMLElement>('[data-source-start="9"][data-source-end="9"]');assert.ok(mapped);assert.equal(mapped.textContent,'');assert.equal(empty.textContent,'');
 });
});
