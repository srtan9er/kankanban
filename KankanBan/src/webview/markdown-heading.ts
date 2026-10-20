import type {FormattedRange} from './formatted-editor-model.ts';
import {parseBodyObjects} from '../core/body-objects.ts';
import {markdownFencedRanges} from './markdown-syntax-reveal.ts';

/** Changes only the active source line; source characters outside its prefix remain exact. */
export function toggleMarkdownHeading(source:string,range:FormattedRange,level:1|2|3):{value:string;range:FormattedRange}{
 const unchanged=()=>({value:source,range:{...range}});
 if(!range.inside||![1,2,3].includes(level)||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||range.start<0||range.end<range.start||range.end>source.length)return unchanged();
 const head=range.backward?range.start:range.end,lineStart=head===0?0:source.lastIndexOf('\n',head-1)+1,newline=source.indexOf('\n',head),lineEnd=newline<0?source.length:newline,contentEnd=source[lineEnd-1]==='\r'?lineEnd-1:lineEnd,line=source.slice(lineStart,contentEnd);
 if(/^(?: {4}|\t)/.test(line))return unchanged();
 const indent=/^ {0,3}/.exec(line)![0].length,from=lineStart+indent,objects=parseBodyObjects(source);
 if(objects.some(object=>head>=object.start&&head<object.end||from>=object.start&&from<object.end))return unchanged();
 if(markdownFencedRanges(source).some(block=>head>=block.start&&head<=block.end))return unchanged();
 const heading=/^(#{1,6})([ \t]|$)/.exec(line.slice(indent));let to=from,replacement='#'.repeat(level)+' ';
 if(heading){to=from+heading[1]!.length;replacement=heading[1]!.length===level?'':'#'.repeat(level);if(!replacement)to+=heading[2]!.length;}
 const value=source.slice(0,from)+replacement+source.slice(to),delta=replacement.length-(to-from),map=(offset:number)=>offset<from?offset:offset>=to?offset+delta:from+replacement.length;
 return {value,range:{...range,start:map(range.start),end:map(range.end)}};
}
