import {formatSourceMark,type FormattedRange} from './formatted-editor-model.ts';
import {parseBodyObjects} from '../core/body-objects.ts';
import {markdownFencedRanges} from './markdown-syntax-reveal.ts';

function objectToken(source:string):string{
 const characters=new Set(source);for(let code=0xe000;code<=0xf8ff;code++){const token=String.fromCharCode(code);if(!characters.has(token))return token;}
 // An unbordered token cannot form a false match across an object/text boundary.
 let longest=0;for(let at=0;at<source.length;at++)if(source[at]==='\ue000'){let end=at+1;while(source[end]==='\ue001')end++;longest=Math.max(longest,end-at-1);at=end-1;}
 return '\ue000'+'\ue001'.repeat(longest+1);
}

/** A collapsed shortcut targets one logical line and keeps a caret at its original text. */
export function formatShortcutMark(source:string,range:FormattedRange,mark:string):{value:string;range:FormattedRange}{
 const unchanged={value:source,range:{...range}};if(!range.inside)return unchanged;
 if(range.start!==range.end)return formatSourceMark(source,range,mark);
 const caret=range.start;if(!Number.isSafeInteger(caret)||caret<0||caret>source.length)return unchanged;
 const start=caret===0?0:source.lastIndexOf('\n',caret-1)+1,newline=source.indexOf('\n',caret),rawEnd=newline<0?source.length:newline,end=source[rawEnd-1]==='\r'?rawEnd-1:rawEnd,line=source.slice(start,end);
 if(/^(?: {4}|\t)/.test(line)||markdownFencedRanges(source).some(block=>caret>=block.start&&caret<=block.end))return unchanged;
 const objects=parseBodyObjects(source);if(objects.some(object=>caret>object.start&&caret<object.end))return unchanged;
 if(!line.trim())return formatSourceMark(source,range,mark);
 // A source line inside a multiline object has no independent editable prose prefix.
 if(objects.some(object=>object.start<end&&object.end>start&&(object.start<start||object.end>end)))return unchanged;
 if(/^ {0,3}#{1,6}$/.test(line))return unchanged;
 const inlineObjects=objects.filter(object=>object.start>=start&&object.end<=end);
 // Inline code would reinterpret an enclosed object tag as literal text.
 if(mark==='code'&&inlineObjects.length)return unchanged;
 const token=inlineObjects.length?objectToken(source):'';
 let projected='',at=0,projectedCaret=caret,projectedEnd=end;
 for(const object of inlineObjects){projected+=source.slice(at,object.start)+token;at=object.end;const removed=object.end-object.start-token.length;projectedEnd-=removed;if(caret>=object.end)projectedCaret-=removed;}
 projected+=source.slice(at);
 const body=projected.slice(start,projectedEnd).replace(/^(?: {0,3}>[ \t]?)*(?: {0,3}(?:#{1,6}[ \t]+|[-+*][ \t]+|\d+[.)][ \t]+))?(?:\[[ xX]\][ \t]+)?/,'');
 if(!(token?body.split(token).join(''):body).trim())return unchanged;
 const result=formatSourceMark(projected,{...range,start,end:projectedEnd},mark,projectedCaret),offset=result.mappedOffset??projectedCaret;
 if(!inlineObjects.length)return {value:result.value,range:{...range,start:offset,end:offset,backward:false}};
 let restored='',from=0,restoredCaret=offset;
 for(const object of inlineObjects){
  const found=result.value.indexOf(token,from);if(found<0)return unchanged;
  restored+=result.value.slice(from,found)+source.slice(object.start,object.end);
  if(offset>=found+token.length)restoredCaret+=object.end-object.start-token.length;
  from=found+token.length;
 }
 if(result.value.indexOf(token,from)>=0)return unchanged;
 return {value:restored+result.value.slice(from),range:{...range,start:restoredCaret,end:restoredCaret,backward:false}};
}
