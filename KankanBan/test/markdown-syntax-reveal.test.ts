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

const measurements:{text:string;font:string}[]=[];
Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},OffscreenCanvas:class{getContext(){return {font:'',measureText(text:string){measurements.push({text,font:this.font});return {width:text.length*8};}};}}});
type Reveal={start:number;end:number;backward?:boolean;scope:'line'|'block'|'all'|'none';selection:boolean;markerStyle:'muted'|'accent'};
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
 for(const rule of ['---','***','_ _ _']){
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
