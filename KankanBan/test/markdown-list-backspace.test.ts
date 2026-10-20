import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listMarkdownBackspace} from '../src/webview/markdown-hidden-backspace.ts';
import {parseBodyObjects} from '../src/core/body-objects.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

test('unordered, ordered and task items unwrap only at their exact body boundary',()=>{
 for(const prefix of ['- ','+ ','* ','1. ','12) ','- [ ] ','* [x] ','+ [X] ','12. [ ] ','   - ','  23) [x] ']){
  const source=prefix+'文字😀';
  assert.deepEqual(listMarkdownBackspace(source,prefix.length),{value:'文字😀',offset:0},prefix);
  for(let offset=0;offset<=source.length;offset++)if(offset!==prefix.length)assert.equal(listMarkdownBackspace(source,offset),null,prefix+':'+offset);
 }
});

test('only one required separator is removed and extra spaces remain body data',()=>{
 for(const [source,offset,value] of [['-   text',2,'  text'],['12.   text',4,'  text'],['- [ ]   text',6,'  text'],['-\t\ttext',2,'\ttext'],['  + [X]\t  text',8,'  text']] as const){
  assert.deepEqual(listMarkdownBackspace(source,offset),{value,offset:0},source);
  assert.equal(listMarkdownBackspace(source,offset+1),null,source+':inside body');
 }
});

test('empty items retain the existing bare-marker and required-separator semantics',()=>{
 for(const source of ['-','+','*','1.','12)','- ','- [ ] ','   -'])assert.deepEqual(listMarkdownBackspace(source,source.length),{value:'',offset:0},source);
 assert.deepEqual(listMarkdownBackspace('before\r\n-\r\nafter',9),{value:'before\r\n\r\nafter',offset:8});
});

test('line prefix removal preserves all surrounding CRLF, spacing and markup bytes',()=>{
 const source='before  \r\n  12) [x] **body**  \r\nafter\r\n',offset=source.indexOf('**body');
 assert.deepEqual(listMarkdownBackspace(source,offset),{value:'before  \r\n**body**  \r\nafter\r\n',offset:10});
});

test('fenced and indented code remain literal and a closed fence does not protect later lists',()=>{
 for(const [source,offset] of [['```\n- body\n```',6],['~~~ts\r\n- body\r\n~~~',9],['````\n- body\n```\nmore',7],['```\n- body',6],['    - body',6],['\t- body',3],[' \t- body',4]] as const)assert.equal(listMarkdownBackspace(source,offset),null,source);
 const source='```\r\ncode\r\n```\r\n- body';assert.deepEqual(listMarkdownBackspace(source,source.indexOf('body')),{value:'```\r\ncode\r\n```\r\nbody',offset:16});
});

test('horizontal rules, headings, quotes and list-like words are not list body boundaries',()=>{
 for(const [source,offset] of [['---',1],['- - -',2],['* * *',2],['# body',2],['> body',2],['1.body',2],['+body',1],['\\- body',3],['- [q] body',6]] as const)assert.equal(listMarkdownBackspace(source,offset),null,source);
 for(const offset of [-1,1.5,NaN,Infinity,100])assert.equal(listMarkdownBackspace('- body',offset),null,String(offset));
});

test('whole objects and their payload stay protected while an external list prefix may unwrap',()=>{
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0">\n- body\n```\n</image>';
 const table=emptyTableMarkup('').replace('></cell>','>\n- body\n```\n</cell>');
 for(const object of [image,table]){
  assert.equal(parseBodyObjects(object).length,1);
  assert.equal(listMarkdownBackspace(object,object.indexOf('body')),null);
  assert.equal(listMarkdownBackspace(object,0),null);
  const source='before\r\n- '+object+'\r\n- after',offset=source.indexOf(object);
  assert.deepEqual(listMarkdownBackspace(source,offset),{value:'before\r\n'+object+'\r\n- after',offset:8});
  assert.deepEqual(listMarkdownBackspace(source,source.lastIndexOf('after')),{value:'before\r\n- '+object+'\r\nafter',offset:source.lastIndexOf('- after')});
 }
});
