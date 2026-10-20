import {parseBodyObjects} from './body-objects.ts';
import {inlineText,type InlineSourceMark} from './markdown-syntax.ts';

export type MarkdownFormattingRange={start:number;end:number};
type Span={start:number;end:number};
const delimiters=new Set(['**','***','~~','^','_']);

function merged(spans:Span[]):Span[]{
 const result:Span[]=[];
 for(const span of spans.sort((a,b)=>a.start-b.start||a.end-b.end)){const previous=result.at(-1);if(previous&&span.start<=previous.end)previous.end=Math.max(previous.end,span.end);else result.push({...span});}
 return result;
}
function mask(source:string,spans:readonly Span[]):string{
 let result='',at=0;for(const span of spans){result+=source.slice(at,span.start)+source.slice(span.start,span.end).replace(/[^\r\n]/g,' ');at=span.end;}return result+source.slice(at);
}
function objectSpans(source:string):Span[]{
 const spans:Span[]=parseBodyObjects(source).map(({start,end})=>({start,end}));
 // Keep incomplete or invalid controlled objects literal as well as valid atoms.
 const tags=/<(image|table)\b/g;let match:RegExpExecArray|null;
 while((match=tags.exec(source))){const close=source.indexOf(`</${match[1]}>`,tags.lastIndex),end=close<0?source.length:close+match[1]!.length+3;spans.push({start:match.index,end});tags.lastIndex=end;}
 return merged(spans);
}
function inlineSpans(source:string):Span[]{
 const spans:Span[]=[];
 for(let i=0;i<source.length;){
  if(source[i]==='\\'){i+=2;continue;}
  if(source[i]==='`'){
   const run=/^`+/.exec(source.slice(i))![0];let close=source.indexOf(run,i+run.length);
   while(close>=0&&(source[close-1]==='`'||source[close+run.length]==='`'))close=source.indexOf(run,close+run.length);
   const end=close<0?source.length:close+run.length;spans.push({start:i,end});i=end;continue;
  }
  if(source[i]==='['){
   let depth=1,end=i+1;for(;end<source.length;end++){if(source[end]==='\\'){end++;continue;}if(source[end]==='[')depth++;else if(source[end]===']'&&!--depth)break;}
   if(end===source.length){spans.push({start:i,end});break;}
   if(source[end+1]==='('){
    depth=1;end+=2;let quote='';
    for(;end<source.length;end++){const char=source[end]!;if(char==='\\'){end++;continue;}if(quote){if(char===quote)quote='';continue;}if(char==='"'||char==="'"||char==='<'){quote=char==='<'?'>':char;continue;}if(char==='(')depth++;else if(char===')'&&!--depth)break;}
    end=Math.min(source.length,end+1);spans.push({start:i,end});i=end;continue;
   }
   if(source[end+1]==='['){end+=2;for(;end<source.length;end++){if(source[end]==='\\'){end++;continue;}if(source[end]===']')break;}end=Math.min(source.length,end+1);spans.push({start:i,end});i=end;continue;}
  }
  if(source[i]==='<'&&/^<https?:\/\//.test(source.slice(i))){const close=source.indexOf('>',i+1),end=close<0?source.length:close+1;spans.push({start:i,end});i=end;continue;}
  i++;
 }
 return spans;
}
const overlaps=(span:Span,protectedSpans:readonly Span[])=>protectedSpans.some(protectedSpan=>span.start<protectedSpan.end&&span.end>protectedSpan.start);
function flatContent(source:string):boolean{
 let marked=false;const tokens=inlineText(source,0,{},0,()=>{marked=true;});return !marked&&tokens.every(token=>token.kind==='text');
}
function lineSeams(source:string,protectedSpans:Span[]):Span[]{
 const syntax=mask(source,protectedSpans),all:InlineSourceMark[]=[];inlineText(syntax,0,{},0,mark=>all.push(mark));
 const roots:{mark:InlineSourceMark;nested:boolean}[]=[],stack:{mark:InlineSourceMark;nested:boolean}[]=[];
 for(const mark of all){while(stack.length&&stack.at(-1)!.mark.end<=mark.start)stack.pop();const item={mark,nested:false};if(stack.length)stack[0]!.nested=true;else roots.push(item);stack.push(item);}
 const seams:Span[]=[];
 for(let i=0;i<roots.length;i++){
  const first=roots[i]!;if(first.nested||!delimiters.has(first.mark.delimiter))continue;
  const chain=[first.mark];let last=first.mark;
  while(i+1<roots.length){const next=roots[i+1]!;if(next.nested||next.mark.start!==last.end||next.mark.delimiter!==first.mark.delimiter)break;chain.push(next.mark);last=next.mark;i++;}
  if(chain.length<2||overlaps({start:first.mark.start,end:last.end},protectedSpans)||!flatContent(chain.map(mark=>source.slice(mark.contentStart,mark.contentEnd)).join('')))continue;
  for(let index=1;index<chain.length;index++)seams.push({start:chain[index-1]!.contentEnd,end:chain[index]!.contentStart});
 }
 // The display parser treats the ** seam in *a**b* as a potential strong opener.
 // Exact 1/2/.../1 runs identify complete flat italic chains without guessing at a half pair.
 const stars:{start:number;end:number}[]=[];
 for(let i=0;i<syntax.length;){if(syntax[i]==='\\'){i+=2;continue;}if(syntax[i]!=='*'){i++;continue;}let end=i+1;while(syntax[end]==='*')end++;stars.push({start:i,end});i=end;}
 for(let i=0;i<stars.length;i++){
  const first=stars[i]!;if(first.end-first.start!==1)continue;const inner:string[]=[],candidateSeams:Span[]=[];let from=first.end;
  for(let j=i+1;j<stars.length;j++){
   const next=stars[j]!,size=next.end-next.start,content=source.slice(from,next.start);
   if(!content||/^\s|\s$/.test(content)||(size!==1&&size!==2))break;
   inner.push(content);
   if(size===2){candidateSeams.push(next);from=next.end;continue;}
   const span={start:first.start,end:next.end},crosses=all.some(mark=>mark.start<span.start&&mark.end>span.start||mark.start<span.end&&mark.end>span.end);
   if(candidateSeams.length&&!crosses&&!overlaps(span,protectedSpans)&&inner.every(flatContent)&&flatContent(inner.join('')))seams.push(...candidateSeams);
   i=j;break;
  }
 }
 return seams;
}

function mapPosition(offset:number,seams:readonly Span[]):number{
 let removed=0;for(const seam of seams){if(offset<seam.start)break;if(offset<=seam.end)return seam.start-removed;removed+=seam.end-seam.start;}return offset-removed;
}

/** Normalize complete adjacent formatting only on logical lines changed by this transaction. */
export function normalizeAdjacentMarkdown<T extends MarkdownFormattingRange>(before:string,after:string,range:T):{value:string;range:T}{
 if(before===after)return {value:after,range};
 let prefix=0;while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
 let oldEnd=before.length,newEnd=after.length;while(oldEnd>prefix&&newEnd>prefix&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}
 const firstLine=prefix===0?0:after.lastIndexOf('\n',prefix-1)+1,lastBreak=after.indexOf('\n',newEnd),lastLineEnd=lastBreak<0?after.length:lastBreak;
 const objects=objectSpans(after),syntax=mask(after,objects),seams:Span[]=[];let fence:{character:string;length:number}|null=null,objectIndex=0;
 for(let at=0;at<=lastLineEnd;){
  const newline=after.indexOf('\n',at),end=newline<0?after.length:newline,text=syntax.slice(at,end),match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(text);
  if(fence){if(match&&match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim())fence=null;}
  else if(match)fence={character:match[1]![0]!,length:match[1]!.length};
  else if(at>=firstLine&&!/^(?: {4}|\t)/.test(after.slice(at,end))){
   while(objects[objectIndex]&&objects[objectIndex]!.end<=at)objectIndex++;
   const protectedSpans=inlineSpans(text);
   for(let i=objectIndex;objects[i]&&objects[i]!.start<end;i++)protectedSpans.push({start:Math.max(at,objects[i]!.start)-at,end:Math.min(end,objects[i]!.end)-at});
   for(const seam of lineSeams(after.slice(at,end),merged(protectedSpans)))seams.push({start:at+seam.start,end:at+seam.end});
  }
  if(newline<0)break;at=end+1;
 }
 if(!seams.length)return {value:after,range};
 const ordered=merged(seams);let value='',at=0;for(const seam of ordered){value+=after.slice(at,seam.start);at=seam.end;}value+=after.slice(at);
 return {value,range:{...range,start:mapPosition(range.start,ordered),end:mapPosition(range.end,ordered)}};
}
