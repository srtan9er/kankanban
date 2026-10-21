import {parseBodyObjects} from '../core/body-objects.ts';
import {horizontalRule} from '../core/markdown-syntax.ts';
import {markdownFencedRanges} from './markdown-syntax-reveal.ts';

export type BlockEnterRange={start:number;end:number;backward:boolean;inside:boolean};

/** Enter edits one logical source line without serializing the rest of the document. */
export function enterMarkdownBlock(source:string,range:BlockEnterRange,continueBlocks=true):{value:string;range:BlockEnterRange}{
 const unchanged={value:source,range:{...range}},start=range.start,end=range.end;
 if(!range.inside||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>source.length)return unchanged;
 const objects=parseBodyObjects(source);if(objects.some(object=>start>object.start&&start<object.end||end>object.start&&end<object.end))return unchanged;
 const lineStart=start===0?0:source.lastIndexOf('\n',start-1)+1,lineBreak=source.indexOf('\n',start),rawEnd=lineBreak<0?source.length:lineBreak,lineEnd=source[rawEnd-1]==='\r'?rawEnd-1:rawEnd,line=source.slice(lineStart,lineEnd);
 const newline=lineBreak<0?(source.slice(0,lineStart).match(/\r\n|\n/g)?.at(-1)??'\n'):(source[lineBreak-1]==='\r'?'\r\n':'\n');
 const splice=(from:number,to:number,insert:string)=>{const at=from+insert.length;return {value:source.slice(0,from)+insert+source.slice(to),range:{...range,start:at,end:at,backward:false}};};
 if(!continueBlocks||start!==end||/^(?: {4}|\t)/.test(line)||horizontalRule(line)||markdownFencedRanges(source).some(block=>start>=block.start&&start<=block.end))return splice(start,end,newline);
 const quote=/^( {0,3})>([ \t]|$)/.exec(line),list=quote?null:/^( {0,3})([-+*]|(\d{1,9})([.)]))([ \t]+)(?:\[([ xX])\]([ \t]+|$))?/.exec(line);
 const prefix=quote?.[0]??list?.[0];if(!prefix||start<lineStart+prefix.length)return splice(start,end,newline);
 if(quote&&!line.slice(prefix.length).trim())return splice(lineStart,lineEnd,'');
 let next:string;
 if(quote)next=quote[1]!+'>'+(quote[2]||' ');
 else{const item=list!,marker=item[3]===undefined?item[2]!:String(Number(item[3])+1).padStart(item[3].length,'0')+item[4]!;next=item[1]!+marker+item[5]!+(item[6]===undefined?'':'[ ]'+(item[7]||' '));}
 return splice(start,end,newline+next);
}
