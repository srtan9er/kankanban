import {parseBodyObjects} from '../core/body-objects.ts';
import {horizontalRule,starOnlyLine,inlineText,type InlineSourceMark} from '../core/markdown-syntax.ts';
type Span={start:number;end:number};
type Line=Span & {after:number;text:string};
export const markdownListPrefixLength=(text:string):number=>/^ {0,3}(?:[-+*]|\d+[.)])(?:[ \t](?:\[[ xX]\][ \t])?|$)/.exec(text)?.[0].length??0;
function remove(source:string,offset:number,spans:Span[]):{value:string;offset:number}{
 const merged:Span[]=[];for(const span of spans.sort((a,b)=>a.start-b.start)){const last=merged.at(-1);if(last&&span.start<=last.end)last.end=Math.max(last.end,span.end);else merged.push({...span});}
 let value='',at=0,mapped=offset;for(const span of merged){value+=source.slice(at,span.start);at=span.end;mapped-=Math.max(0,Math.min(offset,span.end)-span.start);}return {value:value+source.slice(at),offset:mapped};
}
/** A list body boundary consumes Backspace without deleting body content. */
export function listMarkdownBackspace(source:string,offset:number):{value:string;offset:number}|null{
 if(!Number.isSafeInteger(offset)||offset<0||offset>source.length)return null;
 const start=offset===0?0:source.lastIndexOf('\n',offset-1)+1,newline=source.indexOf('\n',start),end=newline<0?source.length:newline,text=source.slice(start,end).replace(/\r$/,'');
 const prefix=markdownListPrefixLength(text);
 if(!prefix||offset!==start+prefix||horizontalRule(text)||starOnlyLine(text))return null;
 const objects=parseBodyObjects(source);if(objects.some(object=>offset>object.start&&offset<object.end))return null;
 let masked='',cursor=0;for(const object of objects){masked+=source.slice(cursor,object.start)+source.slice(object.start,object.end).replace(/[^\r\n]/g,' ');cursor=object.end;}masked+=source.slice(cursor);
 let fence:{character:string;length:number}|null=null;
 for(const line of masked.slice(0,start).split('\n')){
  const match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(line);if(!match)continue;
  if(fence){if(match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim())fence=null;}
  else fence={character:match[1]![0]!,length:match[1]!.length};
 }
 return fence?null:remove(source,offset,[{start,end:start+prefix}]);
}
/** A hidden-format boundary consumes Backspace before deleting any body text. */
export function hiddenMarkdownBackspace(source:string,offset:number):{value:string;offset:number}|null{
 if(!Number.isSafeInteger(offset)||offset<0||offset>source.length)return null;
 const objects=parseBodyObjects(source);if(objects.some(object=>offset>object.start&&offset<object.end))return null;
 let masked='',cursor=0;for(const object of objects){masked+=source.slice(cursor,object.start)+source.slice(object.start,object.end).replace(/[^\r\n]/g,' ');cursor=object.end;}masked+=source.slice(cursor);
 const lines:Line[]=[];for(let at=0;at<=source.length;){const newline=source.indexOf('\n',at),end=newline<0?source.length:newline;lines.push({start:at,end,after:newline<0?end:end+1,text:masked.slice(at,end).replace(/\r$/,'')});if(newline<0)break;at=end+1;}
 let fence:{line:Line;character:string;length:number}|null=null;const code:{open:Line;close?:Line}[]=[];
 for(const line of lines){const match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line.text);if(!match)continue;if(fence){if(match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim()){code.push({open:fence.line,close:line});fence=null;}}else fence={line,character:match[1]![0]!,length:match[1]!.length};}
 if(fence)code.push({open:fence.line});
 for(const block of code){
  if(offset<block.open.start||offset>(block.close?.after??source.length))continue;
  if(offset>block.open.after&&offset!==block.close?.after)return null;
  const spans:Span[]=[{start:block.open.start,end:block.open.after}];
  if(block.close){const close=block.close;let start=close.start;if(close.after===close.end&&start>0&&source[start-1]==='\n')start-=source[start-2]==='\r'?2:1;spans.push({start,end:close.after});}
  return remove(source,offset,spans);
 }
 const index=lines.findIndex(line=>offset>=line.start&&offset<=line.end),line=lines[index];if(!line)return null;
 const rule=horizontalRule(line.text)?line:offset===line.start&&index>0&&horizontalRule(lines[index-1]!.text)?lines[index-1]:undefined;
 if(rule)return remove(source,offset,[{start:rule.start,end:rule.after}]);
 const prefix=/^(?: {0,3}#{1,6}(?:[ \t]|$)| {0,3}>(?:[ \t]|$)| {0,3}(?:[-+*]|\d+[.)])(?:[ \t](?:\[[ xX]\][ \t])?|$))/.exec(line.text);
 if(prefix&&offset<=line.start+prefix[0].length)return remove(source,offset,[{start:line.start,end:line.start+prefix[0].length}]);
 const marks:InlineSourceMark[]=[],tokens=inlineText(line.text,line.start,{},0,mark=>marks.push(mark));
 const mark=marks.filter(mark=>offset>=mark.start&&offset<=mark.contentStart&&!objects.some(object=>mark.start<object.end&&mark.end>object.start)).sort((a,b)=>a.end-a.start-(b.end-b.start))[0];
 if(mark)return remove(source,offset,[{start:mark.start,end:mark.contentStart},{start:mark.contentEnd,end:mark.end}]);
 const linked=tokens.find(token=>token.kind==='link'&&(offset===token.start||offset===token.start-1));
 if(linked){const start=linked.start-1,local=start-line.start;if(line.text[local-1]!=='!'){const link=/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/.exec(line.text.slice(local));if(link)return remove(source,offset,[{start,end:start+1},{start:linked.end,end:start+link[0].length}]);}}
 return null;
}
