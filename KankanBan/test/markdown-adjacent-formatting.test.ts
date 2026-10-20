import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAdjacentMarkdown} from '../src/core/markdown-adjacent-formatting.ts';
import {formatSourceMark} from '../src/webview/formatted-editor-model.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

const range=(start:number,end=start,backward=false)=>({start,end,backward,inside:true});
const finish=(after:string)=>normalizeAdjacentMarkdown(after.slice(0,-1),after,range(after.length));

test('the final closing marker merges a complete Chinese bold chain as one source edit',()=>{
 const source='**阿斯****蒂****芬啊**',result=finish(source);
 assert.equal(result.value,'**阿斯蒂芬啊**');assert.deepEqual(result.range,range(result.value.length));
});

test('compatible flat strong, emphasis, strike, superscript, subscript and combined emphasis merge',()=>{
 for(const delimiter of ['**','*','~~','^','_','***']){
  const source=delimiter+'first words'+delimiter+delimiter+'next'+delimiter;
  assert.equal(finish(source).value,delimiter+'first wordsnext'+delimiter,delimiter);
 }
});

test('only changed logical lines normalize while CRLF, surrounding spelling and backward ranges survive',()=>{
 const before='#   **old****pair**  \r\n**a****b*\r\nlast **c****d**  ',after=before.replace('**a****b*','**a****b**'),at=after.indexOf('b');
 const result=normalizeAdjacentMarkdown(before,after,range(2,at+1,true));
 assert.equal(result.value,'#   **old****pair**  \r\n**ab**\r\nlast **c****d**  ');
 assert.deepEqual(result.range,range(2,at-3,true));
});

test('paste may normalize several changed lines and deleting a line break may join compatible marks',()=>{
 const pasted='**a****b**\r\n~~c~~~~d~~\n^e^^f^';
 assert.equal(normalizeAdjacentMarkdown('',pasted,range(pasted.length)).value,'**ab**\r\n~~cd~~\n^ef^');
 assert.equal(normalizeAdjacentMarkdown('**a**\r\n**b**','**a****b**',range(5)).value,'**ab**');
});

test('fenced, indented and inline code retain literal delimiters including unfinished code input',()=>{
 for(const source of ['```md\n**a****b**\n```','~~~\r\n*a**b*\r\n~~~','```\n**a****b**','    **a****b**','\t**a****b**','`**a****b**`','``*a**b*``','`**a****b**'])assert.equal(finish(source).value,source,source);
 const source='`**literal****code**` **a****b**';assert.equal(finish(source).value,'`**literal****code**` **ab**');
});

test('links and protected objects keep their label, destination, payload and attributes verbatim',()=>{
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0">**literal****caption**</image>';
 const table=emptyTableMarkup('').replace('></cell>','>**literal****cell**</cell>');
 for(const protectedSource of ['[**a****b**](https://example.test/**c****d**)','[label](https://example.test "title ) **a****b**")','[**a****b**][reference]','![**a****b**](https://example.test/a.png)',image,table,'<image src="unfinished **a****b**']){
  const source=protectedSource+' **x****y**';
  assert.equal(finish(source).value,protectedSource.startsWith('<image src="unfinished')?source:protectedSource+' **xy**');
 }
});

test('escaped markers stay literal and escaped content is retained byte for byte when compatible',()=>{
 for(const source of ['\\**a****b**','\\*a**b*','**a\\****b**'])assert.equal(finish(source).value,source,source);
 assert.equal(finish('**a\\*literal****b**').value,'**a\\*literalb**');
});

test('incomplete pairs, empty pending shortcuts, spaces, nested marks and different styles are not merged',()=>{
 for(const source of ['**a****','**a****b*','*a**','~~a~~~~','^a^^','_a__','before ****after','**a** **b**','**a *x*****b *y***','*a **x****y** b*','**a***b*','***a*****b**'])assert.equal(finish(source).value,source,source);
});

test('a formatting shortcut that creates adjacent bold is normalized without rewriting other source bytes',()=>{
 const before='## title\r\n**alpha**beta  ',start=before.indexOf('beta'),formatted=formatSourceMark(before,range(start,start+4,true),'strong');
 assert.equal(formatted.value,'## title\r\n**alpha****beta**  ');
 const result=normalizeAdjacentMarkdown(before,formatted.value,formatted.range);
 assert.equal(result.value,'## title\r\n**alphabeta**  ');assert.equal(result.range.backward,true);
 assert.equal(result.value.slice(result.range.start,result.range.end),'beta');
});

test('all UTF16 caret boundaries map across deleted seams and preserve additional selection fields',()=>{
 const source='**😀****B**';
 for(let offset=0;offset<=source.length;offset++){
  const result=normalizeAdjacentMarkdown(source.slice(0,-1),source,range(offset,offset,true));
  assert.equal(result.value,'**😀B**');const expected=offset<=4?offset:offset<=8?4:offset-4;
  assert.deepEqual(result.range,range(expected,expected,true),String(offset));
 }
});

test('a no-op transaction does not normalize old content, and normalized results are idempotent',()=>{
 const source='**a****b**',selection=range(3);assert.deepEqual(normalizeAdjacentMarkdown(source,source,selection),{value:source,range:selection});
 const first=finish(source);assert.deepEqual(normalizeAdjacentMarkdown(source,first.value,first.range),first);
});
