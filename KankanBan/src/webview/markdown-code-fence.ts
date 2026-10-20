import {parseBodyObjects} from '../core/body-objects.ts';

/** A third typed backtick completes a standalone opener without rewriting any existing source. */
export function autoCloseCodeFence(source:string,start:number,end:number,input:string):{value:string;offset:number}|null{
 if(input!=='`'||start!==end||!Number.isSafeInteger(start)||start<0||start>source.length)return null;
 const lineStart=start===0?0:source.lastIndexOf('\n',start-1)+1,lineBreak=source.indexOf('\n',start),lineEnd=lineBreak<0?source.length:lineBreak,contentEnd=source[lineEnd-1]==='\r'?lineEnd-1:lineEnd;
 const opener=/^( {0,3})``$/.exec(source.slice(lineStart,start));if(!opener||!/^[ \t]*$/.test(source.slice(start,contentEnd)))return null;
 const objects=parseBodyObjects(source);if(objects.some(object=>start>object.start&&start<object.end))return null;
 let masked=source;for(const object of objects)masked=masked.slice(0,object.start)+masked.slice(object.start,object.end).replace(/[^\r\n]/g,' ')+masked.slice(object.end);
 let fence:{character:string;length:number}|null=null;
 for(const line of masked.slice(0,lineStart).split('\n')){
  const match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(line);if(!match)continue;
  if(fence){if(match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim())fence=null;}
  else fence={character:match[1]![0]!,length:match[1]!.length};
 }
 if(fence)return null;
 // The third backtick already has a matching later close in this case.
 if(masked.slice(lineBreak<0?source.length:lineBreak+1).split('\n').some(line=>/^ {0,3}`{3,}[ \t]*\r?$/.test(line)))return null;
 const newline=lineBreak<0?(source.slice(0,lineStart).match(/\r\n|\n/g)?.at(-1)??'\n'):source.slice(contentEnd,lineBreak+1);
 return {value:source.slice(0,start)+'`'+source.slice(start,contentEnd)+newline+newline+opener[1]+'```'+source.slice(contentEnd),offset:contentEnd+1+newline.length};
}
