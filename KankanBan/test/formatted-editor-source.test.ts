import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatSourceMark,type FormattedRange} from '../src/webview/formatted-editor-model.ts';
import {inlineText} from '../src/core/markdown-syntax.ts';

const range=(start:number,end=start,backward=false):FormattedRange=>({start,end,backward,inside:true});

test('formatting writes the same delimiters as manual source editing without rewriting adjacent Markdown bytes',()=>{
 const source='##   Heading\r\n\r\nprefix \\*literal\\*  target  [label](https://example.test/a)  \r\n\r\n-   item  \r\n';
 const start=source.indexOf('target'),end=start+6,result=formatSourceMark(source,range(start,end),'strong');
 assert.equal(result.value,source.slice(0,start)+'**target**'+source.slice(end));
 assert.deepEqual(result.range,range(start+2,end+2));
 assert.equal(formatSourceMark(result.value,result.range,'strong').value,source);
});

test('empty formatting inserts real paired Markdown and toggles back with the original caret',()=>{
 const result=formatSourceMark('before after',range(7),'strong');
 assert.equal(result.value,'before ****after');assert.deepEqual(result.range,range(9));
 assert.deepEqual(formatSourceMark(result.value,result.range,'strong'),{value:'before after',range:range(7)});
});

test('italic toggling never consumes half of bold and backward source selections survive formatting',()=>{
 const marked=formatSourceMark('**word**',range(2,6,true),'em');
 assert.equal(marked.value,'***word***');assert.deepEqual(marked.range,range(3,7,true));
 assert.equal(formatSourceMark(marked.value,marked.range,'em').value,'**word**');
});

test('formatting multiline selections preserves newlines, indentation, objects and unrelated block spelling',()=>{
 const object='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" width="160" name="image_3">caption</image>';
 const source='first  \r\n  second\r\n'+object+'\r\n\r\n#   unchanged';
 const result=formatSourceMark(source,range(0,source.indexOf('\r\n\r\n')),'strong');
 assert.equal(result.value,'**first**  \r\n  **second**\r\n'+object+'\r\n\r\n#   unchanged');
});

test('formatting part of an existing mark removes just that style and retains surrounding source bytes',()=>{
 for(const [mark,delimiter,flag] of [['strong','**','strong'],['em','*','italic'],['code','`','kind']] as const){
  const source='before '+delimiter+'alpha beta gamma'+delimiter+'  \r\nafter',start=source.indexOf('beta'),result=formatSourceMark(source,range(start,start+4),mark);
  assert.equal(result.value,'before '+delimiter+'alpha'+delimiter+' beta '+delimiter+'gamma'+delimiter+'  \r\nafter');
  const tokens=inlineText(result.value.split('\r\n')[0]!);assert.ok(tokens.some(token=>token.text.includes('beta')&&(flag==='kind'?token.kind!=='code':!token[flag])));
 }
});

test('format parsing never treats protected object payload delimiters as surrounding prose marks',()=>{
 const object='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" name="image_0">star*caption</image>',source=object+' target words*',start=source.indexOf('target');
 assert.equal(formatSourceMark(source,range(start,start+6),'em').value,object+' *target* words*');
});

test('removing bold from part of triple emphasis keeps italic on the selection',()=>{
 const source='***alpha beta***',start=source.indexOf('beta'),result=formatSourceMark(source,range(start,start+4),'strong');
 assert.equal(result.value,'***alpha*** *beta*');const selected=inlineText(result.value).find(token=>token.text==='beta');assert.equal(selected?.italic,true);assert.equal(selected?.strong,undefined);
});

test('formatting a native selection crossing an existing mark merges source delimiters without exposing broken syntax',()=>{
 const source='Text **bold** tail',result=formatSourceMark(source,range(1,9),'strong');assert.equal(result.value,'T**ext bold** tail');assert.equal(inlineText(result.value).map(token=>token.text).join(''),'Text bold tail');
});
