import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toggleMarkdownHeading} from '../src/webview/markdown-heading.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';
import type {FormattedRange} from '../src/webview/formatted-editor-model.ts';

const range=(start:number,end=start,backward=false):FormattedRange=>({start,end,backward,inside:true});

for(const level of [1,2,3] as const)test(`level ${level} toggles the current logical line and restores source with its caret`,()=>{
 const source='before\n你好🌏  text\nafter',selection=range(source.indexOf('text')+2),first=toggleMarkdownHeading(source,selection,level),prefix='#'.repeat(level)+' ';
 assert.equal(first.value,'before\n'+prefix+'你好🌏  text\nafter');assert.deepEqual(first.range,{...selection,start:selection.start+prefix.length,end:selection.end+prefix.length});
 assert.deepEqual(toggleMarkdownHeading(first.value,first.range,level),{value:source,range:selection});
});
test('changing heading level preserves indentation, extra SPACE, tabs and CRLF outside the edited hashes',()=>{
 const source='before\r\n  ##  标题  text\r\nafter',selection=range(source.indexOf('text'));
 const changed=toggleMarkdownHeading(source,selection,3);assert.equal(changed.value,'before\r\n  ###  标题  text\r\nafter');assert.equal(changed.range.start,selection.start+1);
 const removed=toggleMarkdownHeading(changed.value,changed.range,3);assert.equal(removed.value,'before\r\n   标题  text\r\nafter');
 assert.equal(toggleMarkdownHeading('#\tTitle',range(4),2).value,'##\tTitle');
});
test('only the selection head line changes and the other endpoint maps to its original text',()=>{
 const source='one\ntwo\nthree',selection=range(1,source.indexOf('three')+2,true),changed=toggleMarkdownHeading(source,selection,2);
 assert.equal(changed.value,'## one\ntwo\nthree');assert.deepEqual(changed.range,{...selection,start:4,end:selection.end+3});
 assert.equal(toggleMarkdownHeading(source,{...selection,backward:false},1).value,'one\ntwo\n# three');
});
test('a forward selection ending at the next line start uses that active caret line',()=>{
 assert.equal(toggleMarkdownHeading('one\ntwo',range(0,4),3).value,'one\n### two');
});
test('empty lines, bare headings and zero-to-three-space indentation remain editable',()=>{
 for(const indent of ['', ' ', '  ', '   ']){
  const first=toggleMarkdownHeading(indent,range(indent.length),2);assert.equal(first.value,indent+'## ');assert.equal(first.range.start,first.value.length);
  assert.deepEqual(toggleMarkdownHeading(first.value,first.range,2),{value:indent,range:range(indent.length)});
 }
 assert.equal(toggleMarkdownHeading('#',range(1),1).value,'');
 assert.equal(toggleMarkdownHeading('#### Old',range(7),1).value,'# Old');
 const source='before\r\n';assert.equal(toggleMarkdownHeading(source,range(source.length),1).value,source+'# ');
});
test('fenced and indented code remain unchanged, including delimiter lines and unfinished fences',()=>{
 const cases=['```ts\n# literal\n```','~~~~\n## literal\n~~~~','```ts\nunfinished','    literal','\tliteral'];
 for(const source of cases)for(const offset of [0,Math.floor(source.length/2),source.length]){
  const selection=range(offset);assert.deepEqual(toggleMarkdownHeading(source,selection,1),{value:source,range:selection});
 }
});
test('image and table payloads are protected and cannot be mistaken for fenced prose',()=>{
 const image='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" layout="inline" name="image_0">\n```\n# payload</image>',table=emptyTableMarkup('').replace('></cell>','>\n```\n# payload</cell>');
 for(const object of [image,table]){
  const source=object+'\nplain',selection=range(source.indexOf('# payload')+3);
  assert.deepEqual(toggleMarkdownHeading(source,selection,1),{value:source,range:selection});
  assert.equal(toggleMarkdownHeading(source,range(source.length),2).value,object+'\n## plain');
 }
});
test('a closing object line cannot receive a heading insertion inside protected attributes',()=>{
 const object='<image src="../assets/images/'+ 'b'.repeat(64)+'.png" layout="inline" name="image_0">\ncaption</image>',source=object+' trailing',selection=range(source.length);
 assert.deepEqual(toggleMarkdownHeading(source,selection,3),{value:source,range:selection});
});
test('foreign source selection is not modified',()=>{
 const source='plain',selection={...range(3),inside:false};assert.deepEqual(toggleMarkdownHeading(source,selection,1),{value:source,range:selection});
});
