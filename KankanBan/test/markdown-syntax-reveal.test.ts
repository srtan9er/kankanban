import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {Markdown} from '../src/webview/Markdown.tsx';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';
import {formattedOffsetAtPoint,formattedPointAtOffset} from '../src/webview/formatted-editor-model.ts';
import {clearCache} from '@chenglou/pretext';
import {markdownSyntaxRevealed,markdownSyntaxRevealKey,markdownSyntaxRevealRanges} from '../src/webview/markdown-syntax-reveal.ts';
import {horizontalRule} from '../src/core/markdown-syntax.ts';
import {parseRichBody,serializeRichBody,sourceToVisualPosition,visualPositionToSource} from '../src/webview/rich-editor-model.ts';

const measurements:{text:string;font:string}[]=[];
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText(text:string){measurements.push({text,font:this.font});return {width:text.length*8};}};}}});
type Reveal={start:number;end:number;backward?:boolean;scope:'line'|'block'|'all'|'none';selection:boolean;markerStyle:'muted'|'accent';revealCodeFences?:boolean};
const reveal=(start=0,end=start,scope:Reveal['scope']='line'):Reveal=>({start,end,scope,selection:true,markerStyle:'muted'});
async function fixture(text:string,syntaxReveal:Reveal|undefined,check:(host:HTMLElement)=>void|Promise<void>){
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{await act(async()=>root.render(createElement(Markdown,{text,syntaxReveal})));await check(host);}finally{await act(async()=>root.unmount());host.remove();}
}
const markers=(host:HTMLElement)=>[...host.querySelectorAll('[data-markdown-syntax]')].map(node=>node.textContent).join('');

test('the active logical line shows actual Markdown while semantic text stays formatted and mapped',async()=>{
 const text='# **你好🌏** and *world*\nOther **hidden**';
 await fixture(text,reveal(5),host=>{
  assert.equal(host.querySelector('h1')!.textContent,'# **你好🌏** and *world*');
  assert.equal(host.querySelector('strong')!.textContent,'你好🌏');assert.equal(host.querySelector('em')!.textContent,'world');
  assert.equal(host.querySelector('[data-md-kind=p]')!.textContent,'Other hidden');assert.equal(markers(host),'# ******');
  for(const element of host.querySelectorAll<HTMLElement>('[data-markdown-syntax]')){
   const start=Number(element.dataset.sourceStart),end=Number(element.dataset.sourceEnd);assert.equal(element.textContent,text.slice(start,end));
   for(let offset=start;offset<=end;offset++){const point=formattedPointAtOffset(host,text,offset);assert.equal(formattedOffsetAtPoint(host,point.node,point.offset),offset);}
  }
 });
});
test('selection expands touched source lines, while selection=false reveals only its head line',async()=>{
 const text='**one**\n*two*\n~~three~~';
 await fixture(text,reveal(2,text.indexOf('three')),host=>assert.equal(host.querySelector('.rich-image-flow')!.textContent,text.replaceAll('\n','')));
 await fixture(text,{...reveal(2,text.indexOf('three')),selection:false,backward:true},host=>assert.equal(markers(host),'****'));
});
test('block scope includes a whole fenced block; all scope includes fences, lists, task prefixes and rules',async()=>{
 const text='```ts\nconst x = 1\n```\n\n- **item**\n- [x] task\n\n---';
 await fixture(text,reveal(text.indexOf('const'),undefined,'block'),host=>{assert.equal(markers(host),'```ts```');assert.equal(host.querySelector('pre')!.textContent,'```ts\nconst x = 1\n```');});
 await fixture(text,reveal(0,0,'all'),host=>{assert.ok(markers(host).includes('- [x] '));assert.ok(markers(host).endsWith('---'));assert.equal(host.querySelector('strong')!.textContent,'item');});
});
test('link punctuation, destination and escape characters are source text, never executable HTML',async()=>{
 const text='[**literal label**](https://example.com/a) \\*plain\\*';
 await fixture(text,reveal(),host=>{assert.equal(host.querySelector('[data-md-kind=p]')!.textContent,text);assert.equal(host.querySelector('a')!.textContent,'**literal label**');assert.ok(markers(host).includes('](https://example.com/a)'));assert.equal(host.querySelector('script'),null);});
});
test('syntax reveal leaves image and table source atomic and object coordinates unchanged',async()=>{
 const image='<image src="../assets/images/'+ 'a'.repeat(64)+'.png" layout="overlay" name="image_0" width="40" height="30" x="17" y="29">secret</image>',table=emptyTableMarkup('');
 await fixture('**text**\n'+image+'\n'+table,reveal(0,0,'all'),host=>{
  assert.equal(markers(host),'****');assert.ok(!host.querySelector('.rich-image-flow')!.textContent!.includes('src='));
  assert.equal(host.querySelectorAll('.image-placement').length,2);const frame=host.querySelector<HTMLElement>('[data-object-name=image_0]')!;assert.equal(frame.style.left,'17px');assert.equal(frame.style.top,'29px');
 });
});
test('free wrapping measures real syntax fragments and preserves their UTF16 source boundaries',async()=>{
 const picture='<image src="../assets/images/'+ 'b'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="80">secret</image>',line='**你好🌏** '.repeat(12),text=line+'\n'+picture;
 await fixture(text,reveal(0),host=>{
  assert.ok(host.querySelector('.has-free-images'));assert.ok(host.querySelectorAll('.rich-flow-line').length>1);assert.equal(markers(host),'****'.repeat(12));
  for(const element of host.querySelectorAll<HTMLElement>('[data-markdown-syntax]')){const map=JSON.parse(element.dataset.sourceMap??'null') as number[]|null;assert.equal(element.textContent,text.slice(Number(element.dataset.sourceStart),Number(element.dataset.sourceEnd)));if(map)assert.equal(map.length,element.textContent!.length+1);}
 });
});
test('reading and none scope retain the original hidden-marker DOM',async()=>{
 for(const option of [undefined,reveal(0,0,'none')])await fixture('# **Title**\n\n---',option,host=>{assert.equal(markers(host),'');assert.equal(host.querySelector('h1')!.textContent,'Title');assert.equal(host.querySelectorAll('hr').length,1);});
});
test('marker typography uses the same heading font weight that Pretext measures',async()=>{
 const style=document.createElement('style');style.textContent='.rich-image-body h1{font-family:MarkerTestFace;font-weight:700;font-size:23px;line-height:36px}'+readFileSync(new URL('../src/webview/markdown-syntax-reveal.css',import.meta.url),'utf8');document.head.append(style);clearCache();measurements.length=0;
 const image='<image src="../assets/images/'+ 'd'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="80">secret</image>';
 try{await fixture('# **Heading**\n'+image,reveal(),host=>{
  const marker=host.querySelector('[data-markdown-syntax]')!;assert.equal(getComputedStyle(marker).fontWeight,'700');
  assert.ok(measurements.some(item=>item.font.includes('MarkerTestFace')&&/^700 /.test(item.font)&&/^[#*]+$/.test(item.text)),'measured marker glyphs use the heading weight');
 });}finally{style.remove();clearCache();}
});
test('reveal keys stay stable within a logical line and none overrides selected ranges',()=>{
 const source='**one**\n\n```ts\nx\n```';assert.equal(markdownSyntaxRevealKey(source,reveal(1)),markdownSyntaxRevealKey(source,reveal(5)));
 assert.deepEqual(markdownSyntaxRevealRanges(source,{...reveal(0,source.length,'none'),selection:true}),[]);
 assert.deepEqual(markdownSyntaxRevealRanges(source,reveal(source.indexOf('x'),undefined,'block')),[{start:source.indexOf('```'),end:source.length}]);
});
test('CRLF source coordinates and free-wrap fence markers remain exact',async()=>{
 const image='<image src="../assets/images/'+ 'e'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="80">secret</image>',text='```ts\r\n你好🌏\r\n```\r\n'+image;
 await fixture(text,reveal(0,0,'all'),host=>{
  const fences=[...host.querySelectorAll<HTMLElement>('pre [data-markdown-syntax]')];assert.equal(fences.length,2);
  for(const element of fences)assert.equal(element.textContent,text.slice(Number(element.dataset.sourceStart),Number(element.dataset.sourceEnd)));
 });
});
test('block scope treats a horizontal rule as a separate block without adjoining blank lines',async()=>{
 for(const rule of ['---','___','_ _ _']){
  const source='**before**\n'+rule+'\n**after**',start=source.indexOf(rule,source.indexOf('\n'));
  const option={...reveal(start,undefined,'block'),selection:false};
  assert.deepEqual(markdownSyntaxRevealRanges(source,option),[{start,end:start+rule.length}]);
  assert.deepEqual(markdownSyntaxRevealRanges(source,{...option,start:2,end:2}),[{start:0,end:10}]);
  await fixture(source,option,host=>assert.equal(markers(host),rule));
 }
});
test('ordered reveal ranges include both boundaries and distinguish empty lines from gaps',()=>{
 const ranges=[{start:0,end:3},{start:5,end:5},{start:7,end:10},{start:12,end:15}];
 for(const offset of [0,3,5,7,8,10,12,15])assert.equal(markdownSyntaxRevealed(ranges,offset),true,`included offset ${offset}`);
 for(const offset of [-1,4,6,11,16])assert.equal(markdownSyntaxRevealed(ranges,offset),false,`excluded offset ${offset}`);
 assert.equal(markdownSyntaxRevealed([],0),false);
});
test('free-wrap code maps every preserved space, tab and UTF16 boundary exactly in reading and reveal',async()=>{
 const image='<image src="../assets/images/'+ 'f'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>';
 const source='```  ts\n  a\tb  🌏\n\t\tx  \n```\n'+image;
 for(const option of [undefined,reveal(0,0,'all'),reveal(source.indexOf('```\n'),undefined,'line')])await fixture(source,option,host=>{
  const fragments=host.querySelectorAll<HTMLElement>('pre [data-source-start]');assert.ok(fragments.length>=2);
  for(const element of fragments){
   const start=Number(element.dataset.sourceStart),value=element.textContent!;assert.equal(value,source.slice(start,Number(element.dataset.sourceEnd)));
   for(let index=0;index<=value.length;index++)assert.equal(formattedOffsetAtPoint(host,element.firstChild!,index),start+index,`source boundary ${start+index}`);
  }
 });
});
test('editing inside a fenced block reveals both fences under line scope without expanding adjacent prose',async()=>{
 const source='**before**\n\n```ts\n\n  next\n```\n\n**after**',start=source.indexOf('```'),end=source.indexOf('```',start+3)+3;
 for(const scope of ['line'] as const){
  const option={...reveal(source.indexOf('next'),undefined,scope),revealCodeFences:true};
  assert.deepEqual(markdownSyntaxRevealRanges(source,option),[{start,end}]);
  await fixture(source,option,host=>{assert.equal(host.querySelector('pre')!.textContent,source.slice(start,end));assert.equal(markers(host),'```ts```');});
 }
 assert.deepEqual(markdownSyntaxRevealRanges(source,{...reveal(source.indexOf('next')),revealCodeFences:false}),[{start:source.indexOf('  next'),end:source.indexOf('  next')+6}]);
});
test('star-only lines stay literal across both body parsers while dash and underscore rules remain',async()=>{
 for(const source of ['***','****','* * *']){
  assert.equal(horizontalRule(source),false);const parsed=parseRichBody(source);assert.equal(parsed.firstChild?.type.name,'paragraph');assert.equal(parsed.textContent,source);assert.equal(serializeRichBody(parsed),source);
  for(let offset=0;offset<=source.length;offset++)assert.equal(visualPositionToSource(parsed,sourceToVisualPosition(parsed,offset)),offset,'literal stars keep their exact source boundaries');
  await fixture(source,undefined,host=>{assert.equal(host.querySelector('hr'),null);assert.equal(host.querySelector('.rich-image-flow')!.textContent,source);});
 }
 for(const source of ['---','___']){assert.equal(horizontalRule(source),true);assert.equal(parseRichBody(source).firstChild?.type.name,'horizontal_rule');}
});
test('none always hides code fences even when full active-code reveal is enabled',async()=>{
 const source='```ts\nx\n```',option={...reveal(source.indexOf('x'),undefined,'none'),revealCodeFences:true};
 assert.deepEqual(markdownSyntaxRevealRanges(source,option),[]);await fixture(source,option,host=>{assert.equal(markers(host),'');assert.equal(host.querySelector('pre')!.textContent,'x');});
});
test('empty quotes retain one themed line and a mapped content point in native and free layouts',async()=>{
 const style=document.createElement('style');style.textContent='.rich-image-body blockquote{font-size:18px;line-height:30px}';document.head.append(style);
 const image='<image src="../assets/images/'+ '9'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>';
 try{for(const quote of ['>','> '])for(const suffix of ['', '\n'+image])for(const option of [undefined,reveal(quote.length,undefined,'none')])await fixture(quote+suffix,option,host=>{
  const block=host.querySelector<HTMLElement>('blockquote');assert.ok(block);assert.ok(parseFloat(suffix?block.style.height:block.style.minHeight)>=30);
  assert.ok(block.querySelector(`[data-source-start="${quote.length}"][data-source-end="${quote.length}"]`));
 });}finally{style.remove();}
});
test('hidden rules expose an atomic source interval and retain the following empty block',async()=>{
 await fixture('---\n\nAfter',undefined,host=>{
  const rule=host.querySelector<HTMLElement>('hr')!;assert.equal(rule.textContent,'');assert.equal(rule.dataset.sourceStart,'0');assert.equal(rule.dataset.sourceEnd,'3');assert.equal(rule.dataset.sourceAtomic,'true');
  assert.ok(host.querySelector('.paragraph-gap[data-source-start="4"][data-source-end="4"]'));assert.ok(host.querySelector('[data-source-start="5"]'));
 });
});
test('hidden empty fences retain one mapped editable code line without showing backticks',async()=>{
 const image='<image src="../assets/images/'+ '8'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>';
 for(const body of ['```\n```','```'])for(const prefix of ['',image+'\n'])for(const option of [undefined,{...reveal((prefix+body).length,undefined,'none'),revealCodeFences:true}])await fixture(prefix+body,option,host=>{
  const pre=host.querySelector<HTMLElement>('pre');assert.ok(pre);assert.equal(pre.textContent,'');assert.ok(parseFloat(prefix?pre.style.height:pre.style.minHeight)>0);
  const content=prefix.length+(body.includes('\n')?body.indexOf('\n')+1:body.length);assert.ok(pre.querySelector(`[data-source-start="${content}"][data-source-end="${content}"]`));
 });
});
test('a selected or unfinished fenced block expands fully and retains an empty editable line in free flow',async()=>{
 const image='<image src="../assets/images/'+ '1'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>',source='```ts\n\nnext\n```\n'+image;
 await fixture(source,{...reveal(source.indexOf('next'),undefined,'line'),revealCodeFences:true},host=>{
  assert.equal(markers(host),'```ts```');const empty=host.querySelector<HTMLElement>('pre [data-source-start="6"][data-source-end="6"]');assert.ok(empty,'empty source line retains a mapped caret location');
 });
 const unfinished='**before**\n\n~~~txt\n\nunfinished';
 assert.deepEqual(markdownSyntaxRevealRanges(unfinished,{...reveal(2,unfinished.length),revealCodeFences:true}),[{start:0,end:10},{start:11,end:11},{start:12,end:unfinished.length}]);
});
test('reading text preserves literal consecutive spaces through the actual stylesheet',async()=>{
 const style=document.createElement('style');style.textContent=readFileSync(new URL('../src/webview/markdown-syntax-reveal.css',import.meta.url),'utf8');document.head.append(style);
 try{await fixture('A  **B   C**  D',undefined,host=>{
  assert.equal(host.querySelector('.rich-image-flow')!.textContent,'A  B   C  D');
  for(const fragment of host.querySelectorAll('.rich-image-text'))assert.match(getComputedStyle(fragment).whiteSpace,/^(pre-wrap|break-spaces)$/,'reading styles preserve source spaces');
 });}finally{style.remove();}
});
test('free flow retains literal spaces and collapsed tab-gap source ranges with matching measured widths',async()=>{
 const image='<image src="../assets/images/'+ '2'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>',line='  A  **B   C**\t\tD  ',source=line+'\n'+image;
 for(const option of [undefined,reveal(0)])await fixture(source,option,host=>{
  const paragraph=host.querySelector<HTMLElement>('[data-md-kind="p"]')!,expected=option?line.replace(/\t+/g,' '):'  A  B   C D  ';
  assert.equal(paragraph.textContent,expected);
  for(const element of paragraph.querySelectorAll<HTMLElement>('[data-source-start]')){
   const start=Number(element.dataset.sourceStart),end=Number(element.dataset.sourceEnd),text=element.textContent!,raw=source.slice(start,end),tab=/^\t+$/.test(raw);assert.equal(text,tab?' ':raw);
   if(/^ +$/.test(text))assert.equal(parseFloat(element.parentElement!.style.width),text.length*8,'literal spaces occupy their complete measured width');
   const map=JSON.parse(element.dataset.sourceMap??'null') as number[]|null;
   if(map)assert.deepEqual(map,tab?[start,end]:Array.from({length:text.length+1},(_,index)=>start+index));
  }
 });
});
test('ordinary paragraph tabs keep the same collapsed-gap behavior in native and free layouts',async()=>{
 const image='<image src="../assets/images/'+ '3'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>';
 for(const line of ['A\tB','AA\tB','A\t\tB'])for(const suffix of ['', '\n'+image])await fixture(line+suffix,undefined,host=>{
  const paragraph=host.querySelector('[data-md-kind="p"]')!;assert.equal(paragraph.textContent,line.replace(/\t+/g,' '));
  const gap=[...paragraph.querySelectorAll<HTMLElement>('[data-source-start]')].find(element=>element.textContent===' ')!;assert.ok(gap);assert.equal(Number(gap.dataset.sourceStart),line.indexOf('\t'));assert.equal(Number(gap.dataset.sourceEnd),line.lastIndexOf('\t')+1);
  if(suffix)assert.equal(parseFloat(gap.parentElement!.style.width),8,'a collapsed tab gap is measured as one source-font space');
 });
});
test('code-looking lines inside atomic object payloads do not expand surrounding prose',()=>{
 const table=emptyTableMarkup('').replace('></cell>','>\n```\nunclosed</cell>'),source=table+'\n**after**';assert.ok(source.includes('\n```\n'));
 assert.deepEqual(markdownSyntaxRevealRanges(source,{...reveal(source.indexOf('after'),undefined,'none'),revealCodeFences:true}),[]);
});
test('CRLF ordinary text preserves spaces without rendering a second line terminator',async()=>{
 const image='<image src="../assets/images/'+ '4'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>',source='A  B\r\nC  D\r\n';
 for(const suffix of ['',image])await fixture(source+suffix,undefined,host=>{
  assert.equal(host.querySelector('.rich-image-flow')!.textContent,'A  BC  D');
  for(const fragment of host.querySelectorAll<HTMLElement>('[data-source-start]')){const from=Number(fragment.dataset.sourceStart),to=Number(fragment.dataset.sourceEnd);if(fragment.textContent)assert.equal(fragment.textContent,source.slice(from,to));}
 });
});
test('preserved spaces inside fragmented inline code retain one set of code borders and padding',async()=>{
 const style=document.createElement('style');style.textContent='.rich-image-body code{padding:2px 4px;border-left:1px solid;border-right:1px solid}';document.head.append(style);
 const image='<image src="../assets/images/'+ '5'.repeat(64)+'.png" layout="float" name="image_0" width="40" height="30" x="80" y="160">secret</image>';
 try{await fixture('`A  B`\n'+image,undefined,host=>{
  const code=[...host.querySelectorAll('code')];assert.equal(code.map(node=>node.textContent).join(''),'A  B');
  const chrome=code.reduce((sum,node)=>{const computed=getComputedStyle(node);return sum+parseFloat(computed.paddingLeft)+parseFloat(computed.paddingRight)+parseFloat(computed.borderLeftWidth)+parseFloat(computed.borderRightWidth);},0);
  assert.equal(chrome,10,'splitting preserves the original left and right code chrome exactly once');
 });}finally{style.remove();}
});
test('an unfinished fence ending with Enter retains its final empty source line inside the code block',async()=>{
 const source='```ts\n';await fixture(source,{...reveal(source.length),revealCodeFences:true},host=>{
  assert.equal(host.querySelector('pre')!.textContent,source);
  assert.ok(host.querySelector('pre [data-source-start="6"][data-source-end="6"]'),'the first editable code line is mapped inside the code block');
 });
});
test('headings accept source-preserving indentation and one required separator without eating extra SPACE',async()=>{
 for(const indent of ['', ' ', '  ', '   ']){
  const source=indent+'##  **标题**\r\n';
  await fixture(source,undefined,host=>{assert.equal(host.querySelector('h2')?.textContent,' 标题');assert.equal(host.querySelector('h2 strong')?.textContent,'标题');});
  await fixture(source,reveal(0,0,'all'),host=>{
   assert.equal(host.querySelector('h2')?.textContent,source.slice(0,-2));
   for(const fragment of host.querySelectorAll<HTMLElement>('h2 [data-source-start]'))assert.equal(fragment.textContent,source.slice(Number(fragment.dataset.sourceStart),Number(fragment.dataset.sourceEnd)));
  });
 }
 await fixture('  #\t Title',undefined,host=>assert.equal(host.querySelector('h1')?.textContent,' Title'));
 await fixture('   ###',reveal(0,0,'all'),host=>assert.equal(host.querySelector('h3')?.textContent,'   ###'));
 await fixture('    ## code',undefined,host=>{assert.equal(host.querySelector('h2'),null);assert.equal(host.querySelector('[data-md-kind=p]')?.textContent,'    ## code');});
});
