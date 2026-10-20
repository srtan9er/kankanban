import {parseBodyObjects} from '../core/body-objects.ts';

export type CodeIndentRange={start:number;end:number;backward:boolean;inside:boolean};
type Edit={from:number;to:number;insert:string};
/** Source splices affect only actual fenced content; delimiters and line endings are untouched. */
export function indentFencedCode(source:string,range:CodeIndentRange,indentSize:2|4|8,outdent=false):{value:string;range:CodeIndentRange}{
 const unchanged={value:source,range:{...range}};if(!range.inside||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end))return unchanged;
 const start=Math.max(0,Math.min(source.length,Math.min(range.start,range.end))),end=Math.max(start,Math.min(source.length,Math.max(range.start,range.end))),size=indentSize===2||indentSize===8?indentSize:4;
 const objects=parseBodyObjects(source);let masked='',cursor=0;for(const object of objects){masked+=source.slice(cursor,object.start)+source.slice(object.start,object.end).replace(/[^\r\n]/g,' ');cursor=object.end;}masked+=source.slice(cursor);
 const lines:{start:number;end:number;content:boolean}[]=[];let at=0,fence:{character:string;length:number}|null=null;
 for(const line of masked.split('\n')){
  const match=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(line);let content=!!fence;
  if(fence){if(match&&match[1]![0]===fence.character&&match[1]!.length>=fence.length&&!match[2]!.trim()){content=false;fence=null;}}
  else if(match)fence={character:match[1]![0]!,length:match[1]!.length};
  lines.push({start:at,end:at+line.length-(line.endsWith('\r')?1:0),content});at+=line.length+1;
 }
 const indexAt=(offset:number)=>{let index=lines.length-1;while(index>0&&lines[index]!.start>offset)index--;return index;},first=indexAt(start),last=indexAt(end>start?end-1:end),edits:Edit[]=[];
 for(let index=first;index<=last;index++){
  const line=lines[index]!;if(!line.content)continue;
  const from=start===end&&!outdent?start:line.start;if(objects.some(object=>from>=object.start&&from<object.end))continue;
  if(outdent){const prefix=/^(?: +|\t)/.exec(source.slice(line.start,line.end))?.[0]??'',count=prefix[0]==='\t'?1:Math.min(size,prefix.length);if(count)edits.push({from:line.start,to:line.start+count,insert:''});}
  else if(start!==end)edits.push({from:line.start,to:line.start,insert:' '.repeat(size)});
  else if(start<=line.end){let column=0;for(const character of source.slice(line.start,start))column+=character==='\t'?size-column%size:1;edits.push({from:start,to:start,insert:' '.repeat(size-column%size)});}
 }
 if(!edits.length)return unchanged;
 const map=(offset:number)=>{let delta=0;for(const edit of edits){if(offset<edit.from)break;if(offset<edit.to)return edit.from+delta;delta+=edit.insert.length-(edit.to-edit.from);}return offset+delta;};
 let value=source;for(const edit of edits.slice().reverse())value=value.slice(0,edit.from)+edit.insert+value.slice(edit.to);
 const mappedStart=map(start),mappedEnd=map(end);return {value,range:{...range,start:mappedStart,end:mappedEnd,backward:range.backward&&mappedStart!==mappedEnd}};
}
