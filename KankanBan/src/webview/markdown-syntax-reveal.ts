import {horizontalRule,inlineText,type InlineText} from '../core/markdown-syntax.ts';
import {parseBodyObjects} from '../core/body-objects.ts';

export type MarkdownSyntaxReveal={start:number;end:number;backward?:boolean;scope:'line'|'block'|'all'|'none';selection:boolean;markerStyle:'muted'|'accent';revealCodeFences?:boolean};
export type MarkdownSyntaxRange={start:number;end:number};
type SourceLine=MarkdownSyntaxRange & {text:string};

function syntaxLines(source:string):SourceLine[]{
 let syntaxSource='',cursor=0;
 for(const object of parseBodyObjects(source)){syntaxSource+=source.slice(cursor,object.start)+source.slice(object.start,object.end).replace(/[^\r\n]/g,' ');cursor=object.end;}
 syntaxSource+=source.slice(cursor);
 const lines:SourceLine[]=[];let start=0;
 for(const text of syntaxSource.split('\n')){lines.push({start,end:start+text.length,text});start+=text.length+1;}
 return lines;
}
function syntaxBlocks(lines:SourceLine[]):{first:number;last:number;code?:boolean}[]{
 const blocks:{first:number;last:number;code?:boolean}[]=[];let fence:{character:string;length:number;first:number}|null=null,paragraph=-1;
 const finish=(last:number)=>{if(paragraph>=0){blocks.push({first:paragraph,last});paragraph=-1;}};
 for(let i=0;i<lines.length;i++){
  const text=lines[i]!.text,match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(text);
  if(fence){if(match&&match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim()){blocks.push({first:fence.first,last:i,code:true});fence=null;}continue;}
  if(match){finish(i-1);fence={character:match[1]![0]!,length:match[1]!.length,first:i};continue;}
  if(!text.trim()||horizontalRule(text)||/^ {0,3}(?:#{1,6} |[-*+] |\d+[.)] )/.test(text)){finish(i-1);blocks.push({first:i,last:i});continue;}
  if(paragraph<0)paragraph=i;
 }
 if(fence)blocks.push({first:fence.first,last:lines.length-1,code:true});finish(lines.length-1);
 return blocks;
}
/** Syntax protection does not depend on presentation preferences. */
export function markdownFencedRanges(source:string):MarkdownSyntaxRange[]{
 const lines=syntaxLines(source);return syntaxBlocks(lines).filter(block=>block.code).map(block=>({start:lines[block.first]!.start,end:lines[block.last]!.end}));
}
/** Ranges use logical source lines; visual wrapping never changes their identity. */
export function markdownSyntaxRevealRanges(source:string,reveal?:MarkdownSyntaxReveal):MarkdownSyntaxRange[]{
 if(!reveal||reveal.scope==='none')return [];
 if(reveal.scope==='all')return [{start:0,end:source.length}];
 const lines=syntaxLines(source),clamp=(value:number)=>Math.max(0,Math.min(source.length,Number.isFinite(value)?value:0));
 const from=clamp(Math.min(reveal.start,reveal.end)),to=clamp(Math.max(reveal.start,reveal.end)),head=reveal.backward?from:to;
 const indexAt=(offset:number)=>{let index=lines.length-1;while(index>0&&lines[index]!.start>offset)index--;return index;};
 const first=indexAt(reveal.selection?from:head),last=indexAt(reveal.selection&&to>from?to-1:head);
 const ranges=reveal.scope==='line'?lines.slice(first,last+1).map(({start,end})=>({start,end})):[];
 if(reveal.scope==='line'&&!reveal.revealCodeFences)return ranges;
 const blocks=syntaxBlocks(lines);
 for(const block of blocks)if(block.first<=last&&block.last>=first&&(reveal.scope==='block'||reveal.revealCodeFences&&block.code))ranges.push({start:lines[block.first]!.start,end:lines[block.last]!.end});
 const merged:MarkdownSyntaxRange[]=[];
 for(const range of ranges.sort((a,b)=>a.start-b.start||a.end-b.end)){const previous=merged.at(-1);if(previous&&range.start<=previous.end)previous.end=Math.max(previous.end,range.end);else merged.push({...range});}
 return merged;
}
export function markdownSyntaxRevealKey(source:string,reveal?:MarkdownSyntaxReveal):string{return JSON.stringify([reveal?.markerStyle??'muted',markdownSyntaxRevealRanges(source,reveal)]);}
/** Generated ranges are ordered and disjoint, including zero-width empty lines. */
export function markdownSyntaxRevealed(ranges:readonly MarkdownSyntaxRange[],offset:number):boolean{
 let low=0,high=ranges.length;
 while(low<high){const middle=Math.floor((low+high)/2);if(ranges[middle]!.start<=offset)low=middle+1;else high=middle;}
 return low>0&&offset<=ranges[low-1]!.end;
}
export type MarkdownSyntaxInline=InlineText & {syntaxMarker?:boolean};
/** Only parser-hidden gaps become markers. Object payloads are removed before this runs. */
export function markdownSyntaxInline(text:string,sourceOffset:(offset:number)=>number,ranges:readonly MarkdownSyntaxRange[]):MarkdownSyntaxInline[]{
 const tokens=inlineText(text);if(!ranges.length)return tokens;
 const result:MarkdownSyntaxInline[]=[];let cursor=0;
 const gap=(end:number)=>{while(cursor<end){if(!markdownSyntaxRevealed(ranges,sourceOffset(cursor))){cursor++;continue;}const start=cursor++;while(cursor<end&&markdownSyntaxRevealed(ranges,sourceOffset(cursor)))cursor++;result.push({kind:'text',text:text.slice(start,cursor),start,end:cursor,syntaxMarker:true});}};
 for(const token of tokens){gap(token.start);result.push(token);cursor=token.end;}gap(text.length);return result;
}
