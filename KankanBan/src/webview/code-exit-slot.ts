import {markdownFencedRanges} from './markdown-syntax-reveal.ts';

export type CodeExitRange={start:number;end:number;backward:boolean;inside:boolean};

/** The view-only exit belongs after a real closing fence, excluding its CR/LF. */
export function isCodeExitOffset(source:string,at:number):boolean{
 if(!Number.isSafeInteger(at)||at<0||at>source.length)return false;
 const lineStart=at===0?0:source.lastIndexOf('\n',at-1)+1,newline=source.indexOf('\n',at),lineEnd=newline<0?source.length:newline;
 if(at!==(source[lineEnd-1]==='\r'?lineEnd-1:lineEnd))return false;
 const closing=/^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(source.slice(lineStart,at));if(!closing)return false;
 return markdownFencedRanges(source).some(block=>{
  if(block.start>=lineStart||block.end!==lineEnd)return false;
  const opening=/^ {0,3}(`{3,}|~{3,})/.exec(source.slice(block.start,source.indexOf('\n',block.start)));
  return !!opening&&closing[1]![0]===opening[1]![0]&&closing[1]!.length>=opening[1]!.length;
 });
}

export function codeExitNewline(source:string,at:number):string{
 if(source.startsWith('\r\n',at))return '\r\n';
 if(source[at]==='\n')return '\n';
 return source.slice(0,at).match(/\r\n|\n/g)?.at(-1)??'\n';
}

/** A user command may create the ordinary paragraph before applying its format. */
export function materializeCodeExit(source:string,range:CodeExitRange,at:number|null):{value:string;range:CodeExitRange}|null{
 if(at===null||!range.inside||range.start!==at||range.end!==at||!isCodeExitOffset(source,at))return null;
 const newline=codeExitNewline(source,at),offset=at+newline.length;
 return {value:source.slice(0,at)+newline+source.slice(at),range:{...range,start:offset,end:offset,backward:false}};
}

/** Materialize the virtual line only when the user actually inserts content. */
export function insertCodeExitText(source:string,range:CodeExitRange,text:string,at:number|null):{value:string;range:CodeExitRange}|null{
 if(at===null||!range.inside||range.start!==at||range.end!==at||!isCodeExitOffset(source,at))return null;
 if(!text)return {value:source,range:{...range}};
 const insert=codeExitNewline(source,at)+text,offset=at+insert.length;
 return {value:source.slice(0,at)+insert+source.slice(at),range:{...range,start:offset,end:offset,backward:false}};
}

/** Deleting an empty real exit returns to its virtual line, never unwraps code. */
export function backspaceCodeExit(source:string,range:CodeExitRange):{value:string;range:CodeExitRange}|null{
 if(!range.inside||range.start!==range.end||source[range.start-1]!=='\n')return null;
 const at=range.start,before=at-(source[at-2]==='\r'?2:1);if(!isCodeExitOffset(source,before))return null;
 const next=source.indexOf('\n',at),line=source.slice(at,next<0?source.length:next).replace(/\r$/,'');
 if(line.length)return {value:source,range:{...range}};
 return {value:source.slice(0,before)+source.slice(at),range:{...range,start:before,end:before,backward:false}};
}
