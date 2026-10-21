import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formattedPointAtOffset,formattedCaretRect,formattedDOMRange,setFormattedDOMRange} from '../src/webview/formatted-editor-model.ts';

function fixture(html:string){const root=document.createElement('div');root.setAttribute('contenteditable','true');root.innerHTML=html;document.body.append(root);return {root,close:()=>root.remove()};}
function hostPoint(root:HTMLElement,source:string,offset:number){const point=formattedPointAtOffset(root,source,offset);assert.equal(point.node.nodeType,Node.ELEMENT_NODE);const host=point.node as HTMLElement;assert.equal(host.dataset.editorCaretHost,'true');assert.equal(host.childNodes[point.offset]?.nodeName,'BR');assert.ok((host.childNodes[point.offset] as HTMLElement).hasAttribute('data-editor-caret-tail'));assert.ok(!root.querySelector('[data-editor-caret-anchor]'));assert.ok(!root.textContent!.includes('\u200b'));assert.equal(host.style.position,'');assert.equal(host.style.width,'');return host;}

test('empty-body caret shares the real placeholder paragraph without an extra coordinate surface',()=>{
 const f=fixture('<div class="markdown rich-image-body body-placeholder"><div class="rich-image-flow"><p data-md-kind="p" class="rich-text-paragraph rich-text-inset"><span class="body-placeholder-hint" contenteditable="false">Body placeholder</span><span data-source-start="0" data-source-end="0" data-editor-caret-host="true"><br data-editor-caret-tail="true"></span></p></div></div>');
 try{const before=f.root.innerHTML,host=hostPoint(f.root,'',0);assert.equal(host.parentElement,f.root.querySelector('p'));assert.equal(f.root.innerHTML,before);assert.equal(f.root.textContent,'Body placeholder');}finally{f.close();}
});

test('an empty heading caret stays in its own themed text flow',()=>{
 const f=fixture('<h1 data-md-kind="h1" style="font-size:26px;line-height:39px;padding:3px 4px;border:2px solid"><span data-source-start="2" data-source-end="2"></span></h1>');
 try{const host=hostPoint(f.root,'# ',2);assert.equal(host.closest('h1'),f.root.firstElementChild);assert.equal(host.style.fontSize,'');assert.equal(f.root.querySelector('h1')!.style.lineHeight,'39px');}finally{f.close();}
});

test('an empty mapped code caret inherits its own themed text color',()=>{
 const f=fixture('<div class="rich-image-body" style="color:rgb(10, 20, 30)"><pre data-md-kind="pre" style="color:rgb(220, 230, 240);font-size:14px;line-height:24px"><span data-source-start="4" data-source-end="4"></span></pre></div>');
 try{const host=hostPoint(f.root,'```\n```',4);assert.equal(getComputedStyle(host).color,'rgb(220, 230, 240)');assert.equal(host.parentElement!.tagName,'PRE');}finally{f.close();}
});

test('empty code and quote selection never depend on measuring a degenerate inline rectangle',()=>{
 for(const [tag,source,offset] of [['pre','```\n```',4],['blockquote','> ',2]] as const){const f=fixture(`<${tag} data-md-kind="${tag}"><span data-source-start="${offset}" data-source-end="${offset}"></span></${tag}>`);try{for(const element of f.root.querySelectorAll<HTMLElement>('*'))element.getBoundingClientRect=()=>{throw new Error('source mapping must not measure layout');};assert.equal(hostPoint(f.root,source,offset).closest(tag),f.root.firstElementChild);}finally{f.close();}}
});

test('an empty flow span stays in its own line after the visible list marker',()=>{
 for(const marker of [false,true]){const f=fixture(`<p data-md-kind="p"><span class="rich-flow-line">${marker?'<span class="prefix">• </span>':''}<span><span data-source-start="2" data-source-end="2"></span></span></span></p>`);try{const host=hostPoint(f.root,'- ',2);assert.equal(host.closest('.rich-flow-line'),f.root.querySelector('.rich-flow-line'));assert.equal(host.parentElement!.previousElementSibling?.textContent??'',marker?'• ':'');}finally{f.close();}}
});

test('an empty task caret follows the checkbox in normal flow, preserving its margin',()=>{
 const f=fixture('<p data-md-kind="p"><input class="markdown-task-check" type="checkbox" style="margin-right:6px"><span data-source-start="6" data-source-end="6"></span></p>');
 try{const host=hostPoint(f.root,'- [ ] ',6),checkbox=f.root.querySelector('input')!;assert.equal(host.previousElementSibling,checkbox);assert.equal(checkbox.style.marginRight,'6px');}finally{f.close();}
});

test('a later empty code row retains its DOM position after preceding real line feeds',()=>{
 const f=fixture('<pre data-md-kind="pre"><span data-source-start="4" data-source-end="6">\n\n</span><span data-source-start="6" data-source-end="6"></span></pre>');
 try{const host=hostPoint(f.root,'```\n\n\n```',6);assert.equal(host.previousElementSibling!.textContent,'\n\n');assert.equal(host.parentElement!.lastElementChild,host);}finally{f.close();}
});

test('an unrepresented trailing source line falls back to a real inset paragraph after the heading',()=>{
 const f=fixture('<div class="rich-image-body"><div class="rich-image-flow"><h1 data-md-kind="h1"><span data-source-start="2" data-source-end="7">Title</span></h1></div></div>');
 try{const host=hostPoint(f.root,'# Title\n',8),paragraph=host.parentElement!;assert.equal(paragraph.tagName,'P');assert.ok(paragraph.classList.contains('rich-text-inset'));assert.equal(paragraph.previousElementSibling?.tagName,'H1');assert.equal(paragraph.parentElement,f.root.querySelector('.rich-image-flow'));assert.equal(host.dataset.sourceStart,'8');}finally{f.close();}
});

test('an empty line retains one mapped in-flow caret tail across repeated selection restore and geometry reads',()=>{
 const f=fixture('<p data-md-kind="p"><span data-source-start="0" data-source-end="3">one</span></p><p class="paragraph-gap" data-md-kind="p"><span data-source-start="4" data-source-end="4"></span></p><p data-md-kind="p"><span data-source-start="5" data-source-end="8">two</span></p>');
 try{const range={start:4,end:4,backward:false,inside:true};for(let iteration=0;iteration<3;iteration++){setFormattedDOMRange(f.root,'one\n\ntwo',range);formattedCaretRect(f.root,'one\n\ntwo',4);assert.deepEqual(formattedDOMRange(f.root,range),range);assert.ok(document.getSelection()!.anchorNode?.isConnected);assert.equal((document.getSelection()!.anchorNode as HTMLElement).closest('.paragraph-gap'),f.root.querySelector('.paragraph-gap'));assert.equal(f.root.querySelectorAll('[data-editor-caret-tail]').length,1);assert.ok(!f.root.textContent!.includes('\u200b'));}}finally{f.close();}
});

test('shared visual line boundaries respect downstream caret and upstream selection-end bias',()=>{
 const f=fixture('<div class="rich-image-body"><div class="rich-image-flow"><div data-md-kind="p"><span class="rich-flow-line" data-line="1"><span data-source-start="0" data-source-end="3">one</span></span><span class="rich-flow-line" data-line="2"><span data-source-start="3" data-source-end="6">two</span></span></div></div></div>');
 try{const upstream=formattedPointAtOffset(f.root,'onetwo',3,-1),downstream=formattedPointAtOffset(f.root,'onetwo',3,1);assert.equal(upstream.node.textContent,'one');assert.equal(upstream.offset,3);assert.equal(downstream.node.textContent,'two');assert.equal(downstream.offset,0);const caret={start:3,end:3,backward:false,inside:true};setFormattedDOMRange(f.root,'onetwo',caret);assert.equal(document.getSelection()?.anchorNode,downstream.node);assert.equal(document.getSelection()?.anchorOffset,0);assert.deepEqual(formattedDOMRange(f.root,caret),caret);for(const backward of [false,true]){const range={start:0,end:3,backward,inside:true};setFormattedDOMRange(f.root,'onetwo',range);assert.deepEqual(formattedDOMRange(f.root,range),range);assert.equal(document.getSelection()?.getRangeAt(0).endContainer,upstream.node);assert.equal(document.getSelection()?.toString(),'one');}}finally{f.close();}
});
