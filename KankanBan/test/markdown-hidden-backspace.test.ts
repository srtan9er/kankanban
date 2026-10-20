import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hiddenMarkdownBackspace} from '../src/webview/markdown-hidden-backspace.ts';
import {deleteFormattedSource,formatSourceMark,formattedDOMRange,setFormattedDOMRange,type FormattedRange} from '../src/webview/formatted-editor-model.ts';
const range=(start:number,end=start):FormattedRange=>({start,end,backward:false,inside:true});

test('Backspace at hidden inline content starts removes the innermost pair and keeps its text',()=>{
 for(const delimiter of ['**','*','~~','^','_','`','***'])assert.deepEqual(hiddenMarkdownBackspace(delimiter+'word'+delimiter,delimiter.length),{value:'word',offset:0},delimiter);
 assert.deepEqual(hiddenMarkdownBackspace('**a *inner* tail**',5),{value:'**a inner tail**',offset:4});
 assert.equal(hiddenMarkdownBackspace('**word**',3),null);
 assert.equal(hiddenMarkdownBackspace('\\*literal*',2),null);
 assert.equal(hiddenMarkdownBackspace('**unfinished',2),null);
 assert.deepEqual(hiddenMarkdownBackspace('[label](https://example.test/a)',1),{value:'label',offset:0});
 assert.deepEqual(hiddenMarkdownBackspace('[label](https://example.test/a)',0),{value:'label',offset:0});
 assert.deepEqual(hiddenMarkdownBackspace('**word**',0),{value:'word',offset:0},'a retained source opener maps to the same hidden visual start');
});

test('hidden paragraph prefixes unwrap only at their real content boundary',()=>{
 for(const prefix of ['# ','### ','> ','- ','* ','+ ','12. ','- [ ] ','* [x] '])assert.deepEqual(hiddenMarkdownBackspace(prefix+'text',prefix.length),{value:'text',offset:0},prefix);
 assert.deepEqual(hiddenMarkdownBackspace('> ',2),{value:'',offset:0});
 assert.equal(hiddenMarkdownBackspace('# text',3),null);
 for(const prefix of ['>','  >','   > '])assert.deepEqual(hiddenMarkdownBackspace(prefix,prefix.length),{value:'',offset:0},prefix);
 assert.deepEqual(hiddenMarkdownBackspace('# text',0),{value:'text',offset:0});
 for(const [source,at,value] of [['##   文字',3,'  文字'],['-   文字',2,'  文字'],['- [ ]   文字',6,'  文字'],['>   文字',2,'  文字']] as const)assert.deepEqual(hiddenMarkdownBackspace(source,at),{value,offset:0},source);
});

test('a hidden fence unwraps from the first content start with exact surrounding CRLF bytes',()=>{
 assert.deepEqual(hiddenMarkdownBackspace('```js\ncode\n```',6),{value:'code',offset:0});
 const source='before  \r\n~~~ts\r\ncode\r\n~~~\r\nafter  ',at=source.indexOf('code');
 assert.deepEqual(hiddenMarkdownBackspace(source,at),{value:'before  \r\ncode\r\nafter  ',offset:10});
 assert.deepEqual(hiddenMarkdownBackspace('```\ncode\n',4),{value:'code\n',offset:0});
 assert.deepEqual(hiddenMarkdownBackspace('```\n```',4),{value:'',offset:0});
 assert.equal(hiddenMarkdownBackspace('```\n**literal**\n```',6),null,'inside code never unwraps inline markers');
 assert.equal(hiddenMarkdownBackspace('````\ncode\n```\nmore',6),null);
 const closed='```\ncode\n```\nafter';assert.deepEqual(hiddenMarkdownBackspace(closed,closed.indexOf('after')),{value:'code\nafter',offset:5});
 assert.deepEqual(hiddenMarkdownBackspace('```',3),{value:'',offset:0});
});

test('rule empty nodes and the next line start delete the hidden rule before deleting prior text or joining lines',()=>{
 for(const marker of ['---','___','- - -']){
  const source='before\r\n'+marker+'\r\nafter',start=8,end=start+marker.length;
  for(const at of [start,end,end+2])assert.deepEqual(hiddenMarkdownBackspace(source,at),{value:'before\r\nafter',offset:8},marker+':'+at);
 }
 assert.deepEqual(hiddenMarkdownBackspace('---',0),{value:'',offset:0});
 assert.equal(hiddenMarkdownBackspace('***',0),null,'asterisks are inline formatting, not project horizontal rules');
});

test('object payload boundaries and literal markers remain protected',()=>{
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0">**caption**</image>';
 assert.equal(hiddenMarkdownBackspace(image,image.indexOf('caption')),null);
 assert.equal(hiddenMarkdownBackspace('\\[label](https://example.test/a)',2),null);
 assert.equal(hiddenMarkdownBackspace('![label](https://example.test/a.png)',2),null);
 const source=image+'\n# title';assert.deepEqual(hiddenMarkdownBackspace(source,source.indexOf('title')),{value:image+'\ntitle',offset:image.length+1});
});

test('formatted deletion enables hidden-boundary behavior explicitly and retains raw visible markers',()=>{
 const host=document.createElement('div');host.innerHTML='<strong data-source-start="2" data-source-end="6">word</strong>';
 assert.equal(deleteFormattedSource(host,'**word**',range(2),true,true).value,'word');
 assert.equal(deleteFormattedSource(host,'**word**',range(2),true).value,'**word**');
 host.innerHTML='<span data-markdown-syntax="true" data-source-start="0" data-source-end="2">**</span><strong data-source-start="2" data-source-end="6">word</strong><span data-markdown-syntax="true" data-source-start="6" data-source-end="8">**</span>';
 assert.equal(deleteFormattedSource(host,'**word**',range(2),true,true).value,'*word**');
 host.innerHTML='<span data-source-start="0" data-source-end="6">before</span><hr data-source-start="7" data-source-end="10" data-source-atomic="true"/><span data-source-start="11" data-source-end="16">after</span>';
 for(const at of [7,10,11])assert.equal(deleteFormattedSource(host,'before\n---\nafter',range(at),true,true).value,'before\nafter');
});

test('visible literal marker runs never trigger semantic empty-wrapper cleanup',()=>{
 const host=document.createElement('div');
 for(const marker of ['*','~','`']){
  const source=marker.repeat(4);host.replaceChildren();const text=document.createElement('span');text.dataset.sourceStart='0';text.dataset.sourceEnd='4';text.textContent=source;host.append(text);
  for(const [selected,keyBackward] of [[range(2),true],[range(1,2),true],[range(1),false]] as const)assert.equal(deleteFormattedSource(host,source,selected,keyBackward).value,marker.repeat(3),marker);
 }
 host.innerHTML='<strong data-source-start="2" data-source-end="3">a</strong>';
 assert.equal(deleteFormattedSource(host,'**a**',range(3),true).value,'','a complete semantic pair still disappears with its final body character');
});

test('deleting a code character preserves adjacent literal delimiters inside a fenced block',()=>{
 const host=document.createElement('div');host.innerHTML='<pre><span data-source-start="4" data-source-end="9">**a**</span></pre>';
 const source='```\n**a**\n```';
 for(const unwrapHidden of [false,true]){const result=deleteFormattedSource(host,source,range(7),true,unwrapHidden);assert.equal(result.value,'```\n****\n```');assert.equal(result.range.start,6);assert.equal(result.hiddenUnwrapped,undefined);}
});

test('ordinary grapheme, selected-range and object deletion keep their previous behavior',()=>{
 const host=document.createElement('div');host.innerHTML='<span data-source-start="0" data-source-end="5">A😀B!</span>';
 assert.equal(deleteFormattedSource(host,'A😀B!',range(3),true,true).value,'AB!');
 assert.equal(deleteFormattedSource(host,'A😀B!',range(1,3),true,true).value,'AB!');
 host.innerHTML='<span data-source-start="0" data-source-end="5">first</span><span data-source-start="7" data-source-end="13">second</span>';
 assert.equal(deleteFormattedSource(host,'first\r\nsecond',range(7),true,true).value,'firstsecond');
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0">caption</image>';
 host.innerHTML='<span class="image-placement" data-source-image-start="0" data-source-image-end="'+image.length+'"></span>';
 assert.equal(deleteFormattedSource(host,image,range(image.length),true,true).value,'');
});

test('a collapsed native caret between an atomic rule and next paragraph never selects their source newline',()=>{
 const host=document.createElement('div');host.innerHTML='<p><span data-source-start="0" data-source-end="6">before</span></p><hr contenteditable="false" data-source-start="7" data-source-end="10" data-source-atomic="true"/><p><span data-source-start="11" data-source-end="16">after</span></p>';document.body.append(host);
 try{setFormattedDOMRange(host,'before\n---\nafter',range(10));assert.equal(document.getSelection()!.isCollapsed,true);const mapped=formattedDOMRange(host,range(10));assert.equal(mapped.start,mapped.end);assert.equal(deleteFormattedSource(host,'before\n---\nafter',mapped,true,true).value,'before\nafter');}finally{host.remove();}
});

test('formatting may map an independent original caret to its exact start, middle and end character',()=>{
 for(const at of [0,2,4]){const result=formatSourceMark('word',range(0,4),'strong',at);assert.equal(result.value,'**word**');assert.equal(result.mappedOffset,at+2);}
 for(const at of [2,4,6]){const result=formatSourceMark('**word**',range(2,6),'strong',at);assert.equal(result.value,'word');assert.equal(result.mappedOffset,at-2);}
});
