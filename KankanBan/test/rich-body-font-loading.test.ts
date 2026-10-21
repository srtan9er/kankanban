import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {clearCache} from '@chenglou/pretext';
import {Markdown} from '../src/webview/Markdown.tsx';

let glyphWidth=4;
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:[...text].length*glyphWidth})};}}});

for(const event of ['loadingdone','kkb:theme-change'])test(`${event} recomputes free-image text and code when loaded glyphs change under the same font family`,async()=>{
 const width=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'clientWidth'),originalFonts=Object.getOwnPropertyDescriptor(document,'fonts');
 Object.defineProperty(HTMLElement.prototype,'clientWidth',{configurable:true,get(){return this.classList.contains('rich-image-body')?180:0;}});
 const fonts=new window.EventTarget();Object.defineProperty(document,'fonts',{configurable:true,value:fonts});
 const style=document.createElement('style');style.textContent='.rich-image-body,.rich-image-body p,.rich-image-body pre,.rich-image-body code{font-family:LoadingMono;font-size:12px;line-height:20px;margin:0}';document.head.append(style);
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const assetId='c'.repeat(64)+'.png',image={id:'loading-image',assetId,name:'test',mime:'image/png' as const,width:24,height:24};
 const words='alpha beta gamma delta epsilon zeta eta theta',picture='<image src="../assets/images/'+assetId+'" layout="float" name="image_0" width="24" height="24" x="120" y="200">test</image>';
 const text=[words,'','```',words,'```','',picture].join('\n');let writes=0;
 const lineCounts=()=>({paragraph:host.querySelectorAll('[data-md-kind=p] .rich-flow-line').length,code:host.querySelectorAll('pre.rich-flow-paragraph .rich-flow-line').length});
 try{
  glyphWidth=4;clearCache();await act(async()=>root.render(createElement(Markdown,{text,images:[image],id:'font-loading',send:async()=>{writes++;}})));
  await act(async()=>host.querySelector<HTMLButtonElement>('pre .markdown-block-toggle')!.click());
  const before=lineCounts(),body=host.querySelector('.rich-image-body')!,frame=host.querySelector<HTMLElement>('.image-placement')!,coordinates=[frame.style.left,frame.style.top,frame.style.width,frame.style.height];
  assert.ok(before.paragraph>0 && before.code>0,'both rich-inline and fenced-code caches must be exercised');
  const family=getComputedStyle(body).fontFamily;glyphWidth=12;
  await act(async()=>{(event==='loadingdone'?fonts:document.documentElement).dispatchEvent(new Event(event));});
  assert.equal(getComputedStyle(body).fontFamily,family,'font availability changes without a CSS family change');
  const after=lineCounts();assert.ok(after.paragraph>before.paragraph,'paragraph must wrap using the loaded glyph widths');assert.ok(after.code>before.code,'fenced code must wrap using the loaded glyph widths');
  assert.deepEqual([frame.style.left,frame.style.top,frame.style.width,frame.style.height],coordinates,'font loading does not rewrite saved object geometry');assert.equal(writes,0);
 }finally{
  await act(async()=>root.unmount());host.remove();style.remove();glyphWidth=4;clearCache();
  if(width)Object.defineProperty(HTMLElement.prototype,'clientWidth',width);else delete (HTMLElement.prototype as {clientWidth?:number}).clientWidth;
  if(originalFonts)Object.defineProperty(document,'fonts',originalFonts);else delete (document as {fonts?:FontFaceSet}).fonts;
 }
});
