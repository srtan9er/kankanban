import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createVisualCaret} from '../src/webview/visual-caret.ts';

function fixture(){
 const host=document.createElement('div');host.contentEditable='true';host.setAttribute('contenteditable','true');host.className='visual-body-editor';host.textContent='abc';document.body.append(host);host.focus();
 let enabled=true,rect:DOMRect|null=new window.DOMRect(116,30,0,24),serial=0;const frames=new Map<number,FrameRequestCallback>(),request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame;
 window.requestAnimationFrame=callback=>{frames.set(++serial,callback);return serial;};window.cancelAnimationFrame=id=>{frames.delete(id);};host.getBoundingClientRect=()=>new window.DOMRect(100,20,400,300);
 const select=(start:number,end=start)=>{const range=document.createRange();range.setStart(host.firstChild!,start);range.setEnd(host.firstChild!,end);document.getSelection()!.removeAllRanges();document.getSelection()!.addRange(range);};select(0);
 const caret=createVisualCaret(host,()=>rect,()=>enabled),flush=()=>{for(let step=0;frames.size&&step<8;step++){const batch=[...frames.values()];frames.clear();batch.forEach(callback=>callback(step*16));}assert.equal(frames.size,0);};
 return {host,caret,select,flush,setRect(value:DOMRect|null){rect=value;},setEnabled(value:boolean){enabled=value;},close(){caret.dispose();host.remove();window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;}};
}
test('painting uses local CSS coordinates and adds no source, DOM atom or selection change',()=>{
 const f=fixture();try{
  const node=document.getSelection()!.focusNode;f.caret.update();assert.equal(f.host.dataset.visualCaretVisible,'true');assert.equal(f.host.style.getPropertyValue('--visual-caret-x'),'16px');assert.equal(f.host.style.getPropertyValue('--visual-caret-y'),'10px');assert.equal(f.host.style.getPropertyValue('--visual-caret-height'),'24px');assert.equal(f.host.childNodes.length,1);assert.equal(f.host.textContent,'abc');assert.equal(document.getSelection()!.focusNode,node);assert.equal(document.getSelection()!.focusOffset,0);
  const pulse=f.host.dataset.visualCaretPulse;f.caret.update();assert.notEqual(f.host.dataset.visualCaretPulse,pulse,'moving the caret restarts its visible blink phase');f.caret.request();f.flush();assert.equal(f.host.dataset.visualCaretPulse,pulse=== 'a'?'b':'a','geometry-only refresh does not restart blinking');
  Object.defineProperties(f.host,{offsetWidth:{value:200},offsetHeight:{value:150}});f.caret.update();assert.equal(f.host.style.getPropertyValue('--visual-caret-x'),'8px');assert.equal(f.host.style.getPropertyValue('--visual-caret-height'),'12px');
 }finally{f.close();}
});
test('noncollapsed ranges, focus loss, inactive editing and invalid geometry hide the painted caret',()=>{
 const f=fixture();try{
  f.caret.update();f.select(0,2);document.dispatchEvent(new Event('selectionchange'));assert.notEqual(f.host.dataset.visualCaretVisible,'true');
  f.select(1);f.caret.update();f.setEnabled(false);f.caret.update();assert.notEqual(f.host.dataset.visualCaretVisible,'true');f.setEnabled(true);f.setRect(null);f.caret.update();assert.notEqual(f.host.dataset.visualCaretVisible,'true');f.setRect(new window.DOMRect(116,30,0,24));f.caret.update();
  const button=document.createElement('button');document.body.append(button);button.focus();f.flush();assert.notEqual(f.host.dataset.visualCaretVisible,'true');button.remove();f.host.focus();f.caret.update();window.dispatchEvent(new Event('blur'));assert.notEqual(f.host.dataset.visualCaretVisible,'true');window.dispatchEvent(new Event('focus'));f.flush();assert.equal(f.host.dataset.visualCaretVisible,'true');
 }finally{f.close();}
});
test('IME retains the native selection and nested cell editing does not get a body caret',()=>{
 const f=fixture();try{
  f.caret.update();const selection=document.getSelection()!,node=selection.focusNode;
  f.host.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));assert.notEqual(f.host.dataset.visualCaretVisible,'true');assert.equal(selection.focusNode,node);
  f.host.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true}));f.flush();assert.equal(f.host.dataset.visualCaretVisible,'true');
  const cell=document.createElement('textarea');f.host.append(cell);cell.focus();f.flush();assert.notEqual(f.host.dataset.visualCaretVisible,'true');
 }finally{f.close();}
});
test('the caret intersects an internal code viewport instead of painting across its edges',()=>{
 const f=fixture();try{
  const code=document.createElement('pre');code.style.overflowX='auto';code.style.overflowY='auto';code.textContent='abc';f.host.replaceChildren(code);code.getBoundingClientRect=()=>new window.DOMRect(110,25,100,10);
  const range=document.createRange();range.setStart(code.firstChild!,0);range.collapse(true);document.getSelection()!.removeAllRanges();document.getSelection()!.addRange(range);
  f.setRect(new window.DOMRect(116,20,0,24));f.caret.update();assert.equal(f.host.dataset.visualCaretVisible,'true');assert.equal(f.host.style.getPropertyValue('--visual-caret-y'),'5px');assert.equal(f.host.style.getPropertyValue('--visual-caret-height'),'10px');
  f.setRect(new window.DOMRect(116,40,0,24));f.caret.update();assert.notEqual(f.host.dataset.visualCaretVisible,'true');
 }finally{f.close();}
});
test('dark code uses the actual focused text color with an optional theme caret override',()=>{
 const f=fixture();try{
  const code=document.createElement('code');code.style.color='rgb(200, 207, 217)';code.textContent='abc';f.host.replaceChildren(code);const range=document.createRange();range.setStart(code.firstChild!,0);range.collapse(true);document.getSelection()!.removeAllRanges();document.getSelection()!.addRange(range);f.caret.update();
  assert.equal(f.host.style.getPropertyValue('--visual-caret-color'),'rgb(200, 207, 217)');
 }finally{f.close();}
});
test('scrolling and text replacement refresh the caret, while disposal removes paint and listeners',async()=>{
 const f=fixture();try{
  f.caret.update();f.setRect(new window.DOMRect(140,50,0,24));document.dispatchEvent(new Event('scroll'));f.flush();assert.equal(f.host.style.getPropertyValue('--visual-caret-x'),'40px');
  f.host.firstChild!.textContent='abcd';f.caret.update();f.flush();assert.equal(f.host.textContent,'abcd');f.caret.request();f.caret.dispose();f.flush();assert.equal(f.host.style.getPropertyValue('--visual-caret-x'),'');assert.equal(f.host.dataset.visualCaretPulse,undefined);assert.equal(f.host.dataset.visualCaretVisible,undefined);document.dispatchEvent(new Event('selectionchange'));assert.equal(f.host.dataset.visualCaretVisible,undefined);
 }finally{f.close();}
});
test('the caret pseudo-element is themed, nonselectable and stops blinking for reduced motion',()=>{
 const css=readFileSync(new URL('../src/webview/visual-body-editor.css',import.meta.url),'utf8');assert.match(css,/data-visual-caret-visible="true"[^}]+caret-color:transparent/);assert.match(css,/::after\s*\{[^}]*pointer-events:none/);assert.ok(css.includes('var(--md-caret-color,'));assert.match(css,/@media\s*\(prefers-reduced-motion:reduce\)[\s\S]*animation:none/);
});
