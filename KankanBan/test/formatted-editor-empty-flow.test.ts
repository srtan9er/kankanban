import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formattedPointAtOffset,formattedDOMRange,setFormattedDOMRange,selectedFormattedSource} from '../src/webview/formatted-editor-model.ts';

const range=(start:number,end=start)=>({start,end,backward:false,inside:true});
function fixture(html:string,run:(root:HTMLElement)=>void){const root=document.createElement('div');root.contentEditable='true';root.innerHTML=html;document.body.append(root);try{run(root);}finally{root.remove();}}

test('an empty source point uses the normal inline host before its view-only BR',()=>fixture('<div class="rich-image-body"><p data-md-kind="p"><span class="rich-image-text" data-source-start="0" data-source-end="0" data-editor-caret-host="true"><br data-editor-caret-tail="true"></span></p></div>',root=>{
 const host=root.querySelector<HTMLElement>('[data-source-start]')!,before=root.innerHTML,point=formattedPointAtOffset(root,'',0);assert.equal(point.node===host,true,'native caret must remain in the ordinary in-flow text host');assert.equal(point.offset,0);assert.equal(root.innerHTML,before,'selecting an empty line must not inject an overlay or zero-width character');setFormattedDOMRange(root,'',range(0));assert.deepEqual(formattedDOMRange(root,range(0)),range(0));assert.equal(document.getSelection()!.anchorNode,host);
}));

test('selection across empty endpoints contains only real text and retains the exact Markdown range',()=>fixture('<div class="rich-image-body"><p data-md-kind="p"><span data-source-start="0" data-source-end="0" data-editor-caret-host="true"><br data-editor-caret-tail="true"></span></p><p data-md-kind="p"><span data-source-start="1" data-source-end="4">abc</span></p><p data-md-kind="p"><span data-source-start="5" data-source-end="5" data-editor-caret-host="true"><br data-editor-caret-tail="true"></span></p></div>',root=>{
 const source='\nabc\n';setFormattedDOMRange(root,source,range(0,5));assert.deepEqual(formattedDOMRange(root,range(0,5)),range(0,5));assert.equal(document.getSelection()!.toString(),'abc','view-only empty-line support contributes no characters');assert.equal(selectedFormattedSource(source,range(0,5)),source);assert.equal(root.textContent,'abc');
}));

test('a populated line still uses its real text node at the first character',()=>fixture('<p data-md-kind="p"><span data-source-start="0" data-source-end="3">abc</span></p>',root=>{const text=root.querySelector('span')!.firstChild;const point=formattedPointAtOffset(root,'abc',0);assert.equal(point.node,text);assert.equal(point.offset,0);assert.ok(!root.querySelector('[data-editor-caret-tail],[data-editor-caret-anchor]'));}));
