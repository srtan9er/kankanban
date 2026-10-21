import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backspaceCodeExit,codeExitNewline,insertCodeExitText,isCodeExitOffset} from '../src/webview/code-exit-slot.ts';

const range=(at:number)=>({start:at,end:at,backward:false,inside:true});
test('code-exit text insertion preserves closing syntax, local newlines and the next source block byte for byte',()=>{
 for(const newline of ['\n','\r\n'])for(const marker of ['```','~~~~'])for(const suffix of ['',newline+'> next',newline+'# Heading']){
  const code=[marker,'raw __code__',marker].join(newline),source=code+suffix,at=code.length;assert.equal(isCodeExitOffset(source,at),true);assert.equal(codeExitNewline(source,at),newline);assert.deepEqual(insertCodeExitText(source,range(at),'text',at),{value:code+newline+'text'+suffix,range:range(at+newline.length+4)});
 }
});
test('stale or non-closing code-exit metadata cannot change ordinary insertion semantics',()=>{
 for(const source of ['plain','```','```\ncode','```\ncode\n~~~','````\ncode\n```','> ```'])assert.equal(isCodeExitOffset(source,source.length),false,source);
 const source='```\ncode\n```',at=source.length;for(const offset of [-1,0,at-1,at+1,NaN])assert.equal(insertCodeExitText(source,range(at),'x',offset),null);assert.equal(insertCodeExitText(source,range(at),'x',null),null);assert.equal(insertCodeExitText(source,{...range(at),inside:false},'x',at),null);assert.equal(insertCodeExitText(source,{...range(at),start:at-1},'x',at),null);
});
test('code-exit metadata excludes a CR terminator and accepts an indented matching closing fence',()=>{
 const source='  ````lang\r\ncode\r\n  `````  \r\n> next',at=source.indexOf('\r\n> next');assert.equal(isCodeExitOffset(source,at),true);assert.equal(isCodeExitOffset(source,at+1),false);assert.equal(insertCodeExitText(source,range(at),'x',at)?.value,source.slice(0,at)+'\r\nx'+source.slice(at));
});
test('empty inserts do not materialize a view-only line or change its source selection',()=>{
 const source='~~~\ncode\n~~~',at=source.length;assert.deepEqual(insertCodeExitText(source,range(at),'',at),{value:source,range:range(at)});
});

test('Backspace removes only a real empty exit newline and protects a populated ordinary paragraph boundary',()=>{
 for(const newline of ['\n','\r\n']){
  const code=['```','code','```'].join(newline),source=code+newline,at=source.length;assert.deepEqual(backspaceCodeExit(source,range(at)),{value:code,range:range(code.length)});assert.deepEqual(backspaceCodeExit(source+'text',range(at)),{value:source+'text',range:range(at)});assert.equal(backspaceCodeExit(source,{...range(at),start:at-1}),null);
 }
});
