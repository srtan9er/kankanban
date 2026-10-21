import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formattedPointAtOffset,formattedCaretRect,formattedDOMRange,setFormattedDOMRange} from '../src/webview/formatted-editor-model.ts';

function fixture(html:string){
 const root=document.createElement('div');root.style.position='relative';root.innerHTML=html;document.body.append(root);
 const boxes=new Map<Element,DOMRect>(),rect=(left:number,top:number,width:number,height:number)=>new window.DOMRect(left,top,width,height),nativeRect=HTMLElement.prototype.getBoundingClientRect,nativeStyle=getComputedStyle;
 boxes.set(root,rect(100,50,600,400));
 const normal=document.createElement('p').style;normal.fontSize='16px';normal.lineHeight='24px';normal.fontFamily='TestBody';normal.marginTop='4px';
 HTMLElement.prototype.getBoundingClientRect=function(){if(this.hasAttribute('data-editor-caret-anchor'))return rect(100+parseFloat(this.style.left),50+parseFloat(this.style.top),0,parseFloat(this.style.height));return boxes.get(this)??nativeRect.call(this);};
 Object.assign(globalThis,{getComputedStyle:(element:Element)=>element.tagName==='P'&&!element.hasAttribute('data-test-style')?normal:(element as HTMLElement).style});
 return {root,boxes,rect,normal,close(){root.remove();HTMLElement.prototype.getBoundingClientRect=nativeRect;Object.assign(globalThis,{getComputedStyle:nativeStyle});}};
}
function anchor(root:HTMLElement){const element=root.querySelector<HTMLElement>('[data-editor-caret-anchor]');assert.ok(element);assert.equal(element.style.position,'absolute');assert.equal(element.style.width,'0px');assert.equal(element.style.overflow,'visible');assert.ok(parseFloat(element.style.height)>0);return element;}
test('empty-body caret uses the placeholder text position and font without adding a flow box',()=>{
 const f=fixture('<div class="markdown body-placeholder" style="font-size:18px;font-family:TestPlaceholder;line-height:30px;padding:4px 6px">Body placeholder</div>');
 try{const placeholder=f.root.firstElementChild as HTMLElement;f.boxes.set(placeholder,f.rect(124,68,520,38));const before=placeholder.outerHTML;formattedPointAtOffset(f.root,'',0);const caret=anchor(f.root);assert.equal(caret.style.left,'30px');assert.equal(caret.style.top,'22px');assert.equal(caret.style.height,'30px');assert.equal(caret.style.fontFamily,'TestPlaceholder');assert.equal(placeholder.outerHTML,before);const box=formattedCaretRect(f.root,'',0)!;assert.equal(box.left,130);assert.equal(box.top,72);assert.equal(box.height,30);}finally{f.close();}
});
test('an empty heading caret stays at its real text origin with the heading line height',()=>{
 const f=fixture('<div class="rich-image-body"><div class="rich-image-flow"><h1 data-md-kind="h1" style="font-size:26px;font-family:TestHeading;line-height:39px;padding:3px 4px;border:2px solid"></h1></div></div>');
 try{const heading=f.root.querySelector('h1')!,flow=f.root.querySelector('.rich-image-flow')!,before=flow.outerHTML;f.boxes.set(heading,f.rect(128,82,544,0));formattedPointAtOffset(f.root,'# ',2);const caret=anchor(f.root);assert.equal(caret.style.left,'34px');assert.equal(caret.style.top,'37px');assert.equal(caret.style.height,'39px');assert.equal(caret.style.fontFamily,'TestHeading');assert.equal(flow.outerHTML,before);assert.equal(heading.childNodes.length,0);}finally{f.close();}
});
test('an empty mapped code caret inherits its own themed text color',()=>{
 const f=fixture('<div class="rich-image-body" style="color:rgb(10, 20, 30)"><pre data-md-kind="pre" style="color:rgb(220, 230, 240);font-size:14px;line-height:24px"><span data-source-start="4" data-source-end="4" style="color:rgb(220, 230, 240);font-size:14px;line-height:24px"></span></pre></div>');
 try{formattedPointAtOffset(f.root,'```\n```',4);assert.equal(anchor(f.root).parentElement,f.root.querySelector('[data-source-start="4"]'));assert.equal(anchor(f.root).style.color,'rgb(220, 230, 240)');}finally{f.close();}
});

test('a zero-geometry empty code or quote span uses its actual paragraph content origin',()=>{
 for(const [tag,source,offset,left,top] of [['pre','```\n```',4,13,13],['blockquote','> ',2,15,5]] as const){
  const f=fixture(`<div class="rich-image-body"><${tag} data-md-kind="${tag}" style="font-size:16px;line-height:24px;padding:${tag==='pre'?'12px':'5px 12px'};border:${tag==='pre'?'1px solid':'0 solid'};border-left-width:${tag==='pre'?'1px':'3px'}"><span data-source-start="${offset}" data-source-end="${offset}" style="font-size:16px;line-height:24px"></span></${tag}></div>`);
  try{const block=f.root.querySelector(tag)!,span=block.querySelector('span')!;f.boxes.set(block,f.rect(128,80,500,60));f.boxes.set(span,f.rect(0,0,0,0));formattedPointAtOffset(f.root,source,offset);const caret=anchor(f.root);assert.equal(caret.style.left,`${28+left}px`,tag);assert.equal(caret.style.top,`${30+top}px`,tag);assert.equal(caret.style.height,'24px');}finally{f.close();}
 }
});

test('a zero-geometry empty flow span starts in its local line, retaining any list marker offset',()=>{
 for(const marker of [false,true]){
  const f=fixture(`<div class="rich-image-body"><p class="rich-flow-paragraph" data-md-kind="p"><span class="rich-flow-line" style="line-height:24px">${marker?'<span class="prefix">• </span>':''}<span><span data-source-start="2" data-source-end="2" style="font-size:16px;line-height:24px"></span></span></span></p></div>`);
  try{const line=f.root.querySelector('.rich-flow-line')!;f.boxes.set(line,f.rect(147,88,420,24));const prefix=f.root.querySelector('.prefix');if(prefix)f.boxes.set(prefix,f.rect(147,88,18,24));formattedPointAtOffset(f.root,'- ',2);const caret=anchor(f.root);assert.equal(caret.style.left,marker?'65px':'47px');assert.equal(caret.style.top,'38px');}finally{f.close();}
 }
});

test('an empty task caret includes the checkbox end margin before the first character',()=>{
 const f=fixture('<div class="rich-image-body"><p data-md-kind="p"><input class="markdown-task-check" type="checkbox" style="margin-right:6px"><span data-source-start="6" data-source-end="6" style="font-size:16px;line-height:24px"></span></p></div>');
 try{const block=f.root.querySelector('p')!,checkbox=f.root.querySelector('input')!;f.boxes.set(block,f.rect(128,80,500,24));f.boxes.set(checkbox,f.rect(128,80,14,14));formattedPointAtOffset(f.root,'- [ ] ',6);assert.equal(anchor(f.root).style.left,'48px','first character starts at checkbox right edge plus its margin');}finally{f.close();}
});

test('a measurable empty code row retains its own vertical position below the first row',()=>{
 const f=fixture('<div class="rich-image-body"><pre data-md-kind="pre" style="font-size:16px;line-height:24px;padding:12px"><span data-source-start="4" data-source-end="6">\n\n</span><span data-source-start="6" data-source-end="6" style="font-size:16px;line-height:24px"></span></pre></div>');
 try{const block=f.root.querySelector('pre')!,empty=block.lastElementChild!;f.boxes.set(block,f.rect(128,80,500,96));f.boxes.set(empty,f.rect(140,140,0,24));formattedPointAtOffset(f.root,'```\n\n\n```',6);assert.equal(anchor(f.root).style.top,'90px','a valid non-first inline row must not fall back to the block top');}finally{f.close();}
});
test('a trailing empty line uses body typography and inset below the last heading without changing flow',()=>{
 const f=fixture('<div class="rich-image-body" style="--md-inset-x:28px;--md-inset-y:18px"><div class="rich-image-flow"><h1 data-md-kind="h1" style="font-size:24px;font-family:TestHeading;line-height:36px;margin-bottom:8px"><span data-source-start="2" data-source-end="7">Title</span></h1></div></div>');
 try{const body=f.root.firstElementChild!,heading=f.root.querySelector('h1')!,text=f.root.querySelector('span')!,flow=f.root.querySelector('.rich-image-flow')!,before=flow.outerHTML;f.boxes.set(body,f.rect(100,50,600,100));f.boxes.set(heading,f.rect(128,72,544,36));f.boxes.set(text,f.rect(128,72,90,36));formattedPointAtOffset(f.root,'# Title\n',8);const caret=anchor(f.root);assert.equal(caret.style.left,'28px');assert.equal(caret.style.top,'66px');assert.equal(caret.style.height,'24px');assert.equal(caret.style.fontFamily,'TestBody');assert.equal(flow.outerHTML,before);const box=formattedCaretRect(f.root,'# Title\n',8)!;assert.equal(box.left,128);assert.equal(box.top,116);assert.equal(box.height,24);}finally{f.close();}
});
test('an empty line remains a mapped caret host after repeated selection restore and geometry reads',()=>{
 const f=fixture('<div class="rich-image-body"><div class="rich-image-flow"><p data-md-kind="p"><span data-source-start="0" data-source-end="3">one</span></p><div class="paragraph-gap" data-source-start="4" data-source-end="4"></div><p data-md-kind="p"><span data-source-start="5" data-source-end="8">two</span></p></div></div>');
 try{
  f.root.setAttribute('contenteditable','true');const range={start:4,end:4,backward:false,inside:true};
  for(let iteration=0;iteration<3;iteration++){
   setFormattedDOMRange(f.root,'one\n\ntwo',range);formattedCaretRect(f.root,'one\n\ntwo',4);
   assert.deepEqual(formattedDOMRange(f.root,range),range,`empty line source offset on restore ${iteration+1}`);
   const selection=document.getSelection()!;assert.ok(selection.anchorNode?.isConnected);assert.equal(selection.anchorNode?.parentElement?.closest('[contenteditable="true"]'),f.root);assert.ok(selection.anchorNode?.parentElement?.closest('.paragraph-gap'));
   assert.equal(f.root.querySelectorAll('[data-editor-caret-anchor]').length,1);
  }
 }finally{f.close();}
});
test('shared visual line boundaries respect downstream caret and upstream selection-end bias',()=>{
 const f=fixture('<div class="rich-image-body"><div class="rich-image-flow"><div data-md-kind="p"><span class="rich-flow-line" data-line="1"><span data-source-start="0" data-source-end="3">one</span></span><span class="rich-flow-line" data-line="2"><span data-source-start="3" data-source-end="6">two</span></span></div></div></div>');
 try{
  const upstream=formattedPointAtOffset(f.root,'onetwo',3,-1),downstream=formattedPointAtOffset(f.root,'onetwo',3,1);
  assert.equal(upstream.node.textContent,'one');assert.equal(upstream.offset,3);assert.equal(downstream.node.textContent,'two');assert.equal(downstream.offset,0);
  const caret={start:3,end:3,backward:false,inside:true};setFormattedDOMRange(f.root,'onetwo',caret);assert.equal(document.getSelection()?.anchorNode,downstream.node);assert.equal(document.getSelection()?.anchorOffset,0);assert.deepEqual(formattedDOMRange(f.root,caret),caret);
  for(const backward of [false,true]){
   const range={start:0,end:3,backward,inside:true};setFormattedDOMRange(f.root,'onetwo',range);assert.deepEqual(formattedDOMRange(f.root,range),range);assert.equal(document.getSelection()?.getRangeAt(0).endContainer,upstream.node);assert.equal(document.getSelection()?.toString(),'one');
  }
 }finally{f.close();}
});
