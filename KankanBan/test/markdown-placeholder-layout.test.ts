import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {parse} from 'postcss';
import {Markdown} from '../src/webview/Markdown.tsx';
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText:(text:string)=>({width:text.length*8})};}}});

test('empty-body hint uses the same semantic paragraph and text inset as the first typed character',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{await act(async()=>root.render(createElement(Markdown,{text:'',placeholder:'Hint'})));const empty=host.querySelector('.rich-image-body > .rich-image-flow > .rich-text-paragraph.rich-text-inset[data-md-kind=p]');assert.ok(empty,'the hint must use the normal paragraph format');assert.equal(empty.textContent,'Hint');await act(async()=>root.render(createElement(Markdown,{text:'x',placeholder:'Hint'})));assert.ok(host.querySelector('.rich-image-body > .rich-image-flow > .rich-text-paragraph.rich-text-inset[data-md-kind=p]'));}finally{await act(async()=>root.unmount());host.remove();}
});

test('real whitespace and empty source lines remain mapped content instead of being replaced by a hint',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{for(const source of ['\n','\n\n',' \n']){await act(async()=>root.render(createElement(Markdown,{text:source,placeholder:'Hint'})));assert.ok(!host.querySelector('.body-placeholder'),'whitespace is source content');assert.ok(host.querySelector('[data-source-start]'));assert.ok(!host.textContent!.includes('Hint'));}}finally{await act(async()=>root.unmount());host.remove();}
});

test('normal paragraph minimum height protects a full content line from padding and borders',()=>{
 const cssText=readFileSync(new URL('../src/webview/image-layout.css',import.meta.url),'utf8'),floor:Record<string,string>={};parse(cssText).walkRules(rule=>{if(rule.selectors.includes('.rich-image-body .rich-text-paragraph'))rule.walkDecls(declaration=>{floor[declaration.prop]=declaration.value;});});assert.equal(floor['min-height'],'1lh','the empty content floor tracks the actual themed line height');
 const style=document.createElement('style');style.textContent='*{box-sizing:border-box}\n'+cssText;document.head.append(style);
 const host=document.createElement('div');host.className='rich-image-body';document.body.append(host);
 try{for(const tag of ['p','pre','blockquote']){const block=document.createElement(tag);block.className='rich-text-paragraph';block.style.cssText='line-height:30px;min-height:30px;padding:12px;border:1px solid';host.append(block);const css=getComputedStyle(block);assert.equal(css.boxSizing,'content-box',`${tag}: decoration cannot consume the minimum content line`);assert.equal(css.minHeight,'30px',`${tag}: renderer minimum applies to content, with chrome outside`);}}finally{host.remove();style.remove();}
});
