import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {readFileSync,existsSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {renderToStaticMarkup} from 'react-dom/server';
import {Icon} from '../src/webview/icons/Icon.tsx';
import {glyphs,type IconName} from '../src/webview/icons/glyphs.tsx';
import {RichImageBody} from '../src/webview/RichImageBody.tsx';
import {PrototypeNote} from '../src/webview/PrototypeNote.tsx';
import {openSession,createCard} from '../src/core/workspace.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {serializeTable,parseTables} from '../src/core/table-markdown.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});
function glyph(button:Element|null,name:string){assert.ok(button);assert.equal(button.querySelector('svg')?.getAttribute('data-icon'),name);assert.equal(button.classList.contains('disclosure-button'),true);assert.ok(button.getAttribute('aria-label')||button.getAttribute('title'));}

test('code, quote, picture and table disclosures share directional glyphs without changing their actions',async()=>{
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0" width="120" height="80"></image>',table=serializeTable(parseTables('| A | B |\n| --- | --- |\n| C | D |')[0]!);
 let text='```\ncode\n```\n> first\n> second\n'+image+'\n'+table;const writes:unknown[]=[],host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const render=()=>root.render(createElement(RichImageBody,{text,images:[],id:'disclosure-card',send:async request=>{writes.push(request);if(request.kind==='edit'){text=request.value;render();}}}));
 try{
  await act(async()=>render());
  for(const kind of ['code','quote']){let block=host.querySelector(`[data-block-kind="${kind}"]`)!;glyph(block.querySelector('.markdown-block-toggle'),'chevronDown');await act(async()=>block.querySelector<HTMLButtonElement>('button')!.click());block=host.querySelector(`[data-block-kind="${kind}"]`)!;glyph(block.querySelector('button'),'chevronUp');}
  await act(async()=>host.querySelector<HTMLElement>('[data-object-type="image"]')!.click());glyph(host.querySelector('.image-collapse'),'chevronUp');await act(async()=>host.querySelector<HTMLButtonElement>('.image-collapse')!.click());glyph(host.querySelector('.image-collapsed-label'),'chevronDown');assert.equal(host.querySelector('.image-collapsed-label')!.textContent,'<image_0>');await act(async()=>host.querySelector<HTMLButtonElement>('.image-collapsed-label')!.click());assert.equal(writes.length,0,'temporary folding never saves Markdown');
  await act(async()=>host.querySelector<HTMLElement>('[data-table-cell="0:0"]')!.click());glyph(host.querySelector('.table-collapse'),'chevronUp');await act(async()=>host.querySelector<HTMLButtonElement>('.table-collapse')!.click());glyph(host.querySelector('.table-collapsed-label'),'chevronDown');assert.equal(writes.length,1,'table folding keeps its existing persisted action');
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('card and extension windows use the same glyph in both collapse states',async()=>{
 for(const extension of [false,true]){
  const session=openSession('/disclosure-icons',{ops:createMemoryFs().ops}),id=createCard(session,{parentId:null}),host=document.createElement('div'),root=createRoot(host);document.body.append(host);
  try{await act(async()=>root.render(createElement(PrototypeNote,{card:session.state.cards.get(id)!,extension,hideBody:true,send:async()=>({}),add:()=>{},children:null,breadcrumb:null})));glyph(host.querySelector('.collapse'),'chevronUp');await act(async()=>host.querySelector<HTMLButtonElement>('.collapse')!.click());glyph(host.querySelector('.collapse'),'chevronDown');await act(async()=>host.querySelector<HTMLButtonElement>('.collapse')!.click());glyph(host.querySelector('.collapse'),'chevronUp');}finally{await act(async()=>root.unmount());host.remove();}
 }
});

test('disclosure controls have transparent normal and hover styles without shrinking their hit area',()=>{
 const iconCss=new URL('../src/webview/icons/icons.css',import.meta.url),css=['prototype.css','image-layout.css','table-object.css','markdown-syntax-reveal.css'].map(file=>readFileSync(new URL('../src/webview/'+file,import.meta.url),'utf8')).join('\n')+(existsSync(iconCss)?readFileSync(iconCss,'utf8'):'');
 const dom=new JSDOM('<style>'+css+'</style><div id="root"><div class="proto-note"><button class="collapse disclosure-button"></button></div><div class="image-edit-controls"><button class="table-collapse disclosure-button"></button></div><button class="markdown-block-toggle disclosure-button"></button><button class="image-collapse disclosure-button"></button></div>');
 try{for(const button of dom.window.document.querySelectorAll('button')){const style=dom.window.getComputedStyle(button);assert.equal(style.backgroundColor,'rgba(0, 0, 0, 0)');assert.ok(parseFloat(style.width)>=20);assert.ok(parseFloat(style.height)>=20);}assert.ok(/disclosure-button[^}]*background:\s*transparent\s*!important/.test(css));}finally{dom.window.close();}
});

test('existing static control glyphs are selected from the shared icon registry',()=>{
 for(const file of ['AddIcon.tsx','BodyTools.tsx','CardBodyEditor.tsx','../extensions/git/GitChrome.tsx','ImageToolbar.tsx','TableObject.tsx','RichImageBody.tsx','WorkspaceApp.tsx'])assert.equal(readFileSync(new URL('../src/webview/'+file,import.meta.url),'utf8').includes('<svg'),false,file+' must select a library glyph');
});

test('the icon catalogue shares theme strokes and never creates a nested focus or hit target',()=>{
 for(const name of Object.keys(glyphs) as IconName[]){
  const dom=new JSDOM(renderToStaticMarkup(createElement(Icon,{name})));try{const icon=dom.window.document.querySelector('svg')!;assert.equal(icon.getAttribute('aria-hidden'),'true');assert.equal(icon.getAttribute('focusable'),'false');assert.equal(icon.getAttribute('stroke'),'currentColor');assert.equal(icon.getAttribute('stroke-width'),'1.5');assert.ok(icon.children.length);assert.equal(icon.getAttribute('viewBox'),glyphs[name].viewBox);}finally{dom.window.close();}
 }
});
