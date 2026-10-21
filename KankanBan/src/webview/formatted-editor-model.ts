import {TextSelection} from 'prosemirror-state';
import {Fragment} from 'prosemirror-model';
import {parseBodyObjects} from '../core/body-objects.ts';
import {inlineText,type InlineSourceMark} from '../core/markdown-syntax.ts';
import {parseRichBody,richBodySchema,richBodySerializer,sourceToVisualPosition} from './rich-editor-model.ts';
import {hiddenMarkdownBackspace,listMarkdownBackspace,markdownListPrefixLength} from './markdown-hidden-backspace.ts';
import {markdownFencedRanges} from './markdown-syntax-reveal.ts';

export type FormattedRange={start:number;end:number;backward:boolean;inside:boolean};
export type FormattedPoint={node:Node;offset:number};
export type FormattedSnapshot={anchorNode:Node|null;anchorOffset:number;focusNode:Node|null;focusOffset:number};
export const formattedExcluded='.image-placement,.table-floating-dock,.image-edit-controls,[data-floating-object-tools],button,input,textarea,select,[aria-hidden="true"]';
type Unit={element:HTMLElement;offsets:number[];start:number;end:number;atomic:boolean};
function excluded(element:Element,root:HTMLElement){const match=element.closest(formattedExcluded);return !!match && root.contains(match);}
function units(root:HTMLElement):Unit[]{
 const text=[...root.querySelectorAll<HTMLElement>('[data-source-start]')].filter(element=>!excluded(element,root) && ![...element.querySelectorAll('[data-source-start]')].some(child=>!child.hasAttribute('data-editor-caret-anchor')&&!excluded(child,root))).flatMap(element=>{
  const start=Number(element.dataset.sourceStart),end=Number(element.dataset.sourceEnd ?? start);if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(end))return [];
  let offsets:number[]|undefined;try{const parsed:unknown=JSON.parse(element.dataset.sourceMap ?? 'null');if(Array.isArray(parsed)&&parsed.length===(element.textContent?.length??0)+1&&parsed.every(value=>Number.isSafeInteger(value)&&value>=0))offsets=parsed;}catch{/* Plain fragments use consecutive source offsets. */}
  return [{element,start,end,offsets:offsets??Array.from({length:(element.textContent?.length??0)+1},(_,index)=>Math.min(end,start+index)),atomic:element.dataset.sourceAtomic==='true'}];
 });
 const atoms=[...root.querySelectorAll<HTMLElement>('.image-placement[data-source-image-start]')].filter(element=>!element.parentElement?.closest('.image-placement')).map(element=>({element,start:Number(element.dataset.sourceImageStart),end:Number(element.dataset.sourceImageEnd),offsets:[],atomic:true}));
 return [...text,...atoms].sort((a,b)=>a.start-b.start||Number(a.atomic)-Number(b.atomic));
}
function textPoint(element:HTMLElement,index:number):FormattedPoint{
 const walker=element.ownerDocument.createTreeWalker(element,4);let remaining=Math.max(0,index),last:Node|null=null,node:Node|null;
 while((node=walker.nextNode())){last=node;const length=node.textContent?.length??0;if(remaining<=length)return {node,offset:remaining};remaining-=length;}
 return last?{node:last,offset:last.textContent?.length??0}:{node:element,offset:0};
}
function childBoundary(element:HTMLElement,after:boolean):FormattedPoint{const parent=element.parentNode;if(!parent)return {node:element,offset:0};return {node:parent,offset:[...parent.childNodes].indexOf(element)+(after?1:0)};}
export function removeFormattedAnchors(root:HTMLElement):void{for(const anchor of root.querySelectorAll('[data-editor-caret-anchor]'))anchor.remove();}
const cssNumber=(value:string,fallback=0)=>Number.isFinite(parseFloat(value))?parseFloat(value):fallback;
/** An absolute line box provides a native caret without adding a flow element. */
function emptyCaretAnchor(root:HTMLElement,source:string,target:number,all:Unit[],emptyUnit?:Unit):FormattedPoint{
 const body=root.querySelector<HTMLElement>('.rich-image-body')??root,bodyBox=body.getBoundingClientRect(),bodyStyle=getComputedStyle(body),rootBox=root.getBoundingClientRect();
 const blocks=[...root.querySelectorAll<HTMLElement>('[data-md-kind],.paragraph-gap,.body-placeholder')].filter(element=>!excluded(element,root));
 const placeholder=root.querySelector<HTMLElement>('.body-placeholder'),lastLine=source.slice(source.lastIndexOf('\n',Math.max(0,target-1))+1,target),trailingLine=target>0&&source[target-1]==='\n';
 const emptyBlock=!trailingLine?blocks.filter(element=>!element.textContent?.replace(/\u200b/g,'').trim()).at(-1):undefined;
 const explicit=emptyUnit?.element??(source.length===0?(placeholder?.querySelector<HTMLElement>('[data-md-kind="p"]')??placeholder):emptyBlock);
 const insetX=cssNumber(bodyStyle.getPropertyValue('--md-inset-x'),16),insetY=cssNumber(bodyStyle.getPropertyValue('--md-inset-top'),cssNumber(bodyStyle.getPropertyValue('--md-inset-y'),12));
 let font:CSSStyleDeclaration,x=bodyBox.left+insetX,y=bodyBox.top+insetY;
 if(explicit&&(!explicit.classList.contains('paragraph-gap')||explicit.hasAttribute('data-md-kind'))){
  font=getComputedStyle(explicit);
  const frame=explicit.closest<HTMLElement>('.rich-flow-line')??explicit.closest<HTMLElement>('[data-md-kind]')??explicit,box=frame.getBoundingClientRect(),frameStyle=getComputedStyle(frame);
  x=box.left+cssNumber(frameStyle.borderLeftWidth)+cssNumber(frameStyle.paddingLeft);y=box.top+cssNumber(frameStyle.borderTopWidth)+cssNumber(frameStyle.paddingTop);
  if(frame!==explicit){
   const inlineBox=explicit.getBoundingClientRect();
   if(inlineBox.height>0){x=inlineBox.left+cssNumber(font.borderLeftWidth)+cssNumber(font.paddingLeft);y=inlineBox.top+cssNumber(font.borderTopWidth)+cssNumber(font.paddingTop);}
   else{
    // Empty inline nodes can have a zero rectangle. Retain preceding list/checkbox
    // chrome, but never substitute the body origin for this line's content box.
    let branch:Element|null=explicit,edge:number|undefined;
    while(branch&&branch!==frame&&edge===undefined){
     for(let previous=branch.previousElementSibling;previous;previous=previous.previousElementSibling){
      if(previous.matches('[data-editor-caret-anchor],button,[aria-hidden="true"],.image-placement'))continue;
      const previousBox=previous.getBoundingClientRect();if(previousBox.width>0&&previousBox.height>0){edge=previousBox.right+cssNumber(getComputedStyle(previous).marginRight);break;}
     }
     branch=branch.parentElement;
    }
    if(edge!==undefined)x=edge;
   }
  }
 }else{
  // Read the real theme's normal paragraph typography, including custom p rules.
  // The probe stays outside the text flow and is removed before returning.
  const probe=root.ownerDocument.createElement('p');probe.className='rich-text-paragraph rich-text-inset';probe.dataset.mdKind='p';probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';body.append(probe);font=getComputedStyle(probe);
  const values={fontFamily:font.fontFamily,fontSize:font.fontSize,fontWeight:font.fontWeight,fontStyle:font.fontStyle,letterSpacing:font.letterSpacing,color:font.color,lineHeight:font.lineHeight,marginTop:font.marginTop,borderTopWidth:font.borderTopWidth,paddingTop:font.paddingTop};probe.remove();
  font=values as CSSStyleDeclaration;
  if(explicit)y=explicit.getBoundingClientRect().top;
  else if(trailingLine||source.slice(0,target).includes('\n')&&lastLine.length){
   const previous=all.filter(unit=>!unit.atomic&&unit.end<=target&&unit.element.textContent?.replace(/\u200b/g,'').length).at(-1),block=previous?.element.closest<HTMLElement>('[data-md-kind]')??previous?.element;
   if(block){const box=block.getBoundingClientRect(),style=getComputedStyle(block),lineHeight=cssNumber(font.lineHeight,cssNumber(font.fontSize,13)*1.6),lines=(source.slice(previous!.end,target).match(/\n/g)??[]).length;y=box.bottom+Math.max(cssNumber(style.marginBottom),cssNumber(font.marginTop))+cssNumber(font.borderTopWidth)+cssNumber(font.paddingTop)+Math.max(0,lines-1)*lineHeight;}
  }
 }
 const height=cssNumber(font.lineHeight,cssNumber(font.fontSize,cssNumber(bodyStyle.fontSize,13))*1.6);
 let anchor=root.querySelector<HTMLElement>(`[data-editor-caret-anchor][data-source-start="${target}"]`);if(!anchor){
  anchor=root.ownerDocument.createElement('span');anchor.dataset.editorCaretAnchor='true';anchor.textContent='\u200b';
  // DOM order must match source order as well: otherwise selecting two empty-line endpoints omits the real text between them.
  const first=all[0],next=all.find(unit=>unit.start>target);
  if(emptyUnit)emptyUnit.element.append(anchor);
  else if(first&&target<=first.start)root.prepend(anchor);
  else if(target>=source.length)root.append(anchor);
  else if(next)(next.element.closest('[data-md-kind]')??next.element).before(anchor);
  else root.append(anchor);
 }
 anchor.style.cssText='position:absolute;display:block;width:0;overflow:visible;pointer-events:none;white-space:pre';
 const container=anchor.offsetParent instanceof HTMLElement?anchor.offsetParent:root,containerBox=container===root?rootBox:container.getBoundingClientRect();
 anchor.style.left=`${x-containerBox.left-container.clientLeft+container.scrollLeft}px`;anchor.style.top=`${y-containerBox.top-container.clientTop+container.scrollTop}px`;anchor.style.height=`${height}px`;anchor.style.lineHeight=`${height}px`;
 for(const key of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','color'] as const)anchor.style[key]=font[key];
 anchor.dataset.sourceStart=String(target);anchor.dataset.sourceEnd=String(target);return {node:anchor.firstChild!,offset:0};
}
export function formattedPointAtOffset(root:HTMLElement,source:string,offset:number,bias=1):FormattedPoint{
 const target=Math.max(0,Math.min(source.length,offset)),all=units(root).filter(unit=>!unit.element.hasAttribute('data-editor-caret-anchor'));let closest:Unit|undefined,index=0,distance=Infinity;
 for(const unit of all){
  if(unit.atomic){if(target>=unit.start&&target<=unit.end)return childBoundary(unit.element,target===unit.end || target>unit.start&&bias>0);continue;}
  for(let i=0;i<unit.offsets.length;i++){const d=Math.abs(unit.offsets[i]!-target);if(d<distance || d===distance&&bias>0){distance=d;closest=unit;index=i;}}
 }
 // Shared visual-line offsets have two valid DOM points. Keep the requested affinity.
 if(closest&&distance===0)return closest.element.textContent?.length?textPoint(closest.element,index):emptyCaretAnchor(root,source,target,all,closest);
 // A source prefix can have no glyphs yet (for example '# ' or '- [ ] ').
 if(!closest || target>Math.max(0,...all.map(unit=>unit.end)) && /\n(?:\s|[#>*+\-\d.[\]xX])*$/u.test(source.slice(0,target)) || !all.length){
  return emptyCaretAnchor(root,source,target,all);
 }
 return textPoint(closest.element,index);
}
export function formattedOffsetAtPoint(root:HTMLElement,node:Node,offset:number,bias=1):number|null{
 const element=node.nodeType===1?node as Element:node.parentElement;if(!element||!root.contains(element)||excluded(element,root))return null;
 const fragment=element.closest<HTMLElement>('[data-source-start]');
 if(fragment&&root.contains(fragment)){const unit=units(root).find(unit=>unit.element===fragment);if(unit){let index=0;try{const range=root.ownerDocument.createRange();range.setStart(fragment,0);range.setEnd(node,offset);index=range.toString().length;}catch{return unit.start;}return unit.offsets[Math.max(0,Math.min(index,unit.offsets.length-1))]??unit.start;}}
 if(node.nodeType===1){const children=node.childNodes,adjacent=bias>0?children[offset]??children[offset-1]:children[offset-1]??children[offset];if(adjacent){const all=units(root).filter(unit=>adjacent===unit.element||adjacent.contains(unit.element));const unit=bias>0?all[0]:all.at(-1);if(unit)return bias>0?unit.start:unit.end;}}
 return null;
}
export function formattedSnapshot(root:HTMLElement):FormattedSnapshot{const selection=root.ownerDocument.getSelection();return {anchorNode:selection?.anchorNode??null,anchorOffset:selection?.anchorOffset??0,focusNode:selection?.focusNode??null,focusOffset:selection?.focusOffset??0};}
export const sameFormattedSnapshot=(a:FormattedSnapshot,b:FormattedSnapshot)=>a.anchorNode===b.anchorNode&&a.anchorOffset===b.anchorOffset&&a.focusNode===b.focusNode&&a.focusOffset===b.focusOffset;
export function formattedDOMRange(root:HTMLElement,fallback:FormattedRange):FormattedRange{
 const selection=root.ownerDocument.getSelection();if(!selection?.rangeCount||!selection.anchorNode||!selection.focusNode||!root.contains(selection.anchorNode)||!root.contains(selection.focusNode))return {...fallback,inside:false};
 const dom=selection.getRangeAt(0),start=formattedOffsetAtPoint(root,dom.startContainer,dom.startOffset,1),end=formattedOffsetAtPoint(root,dom.endContainer,dom.endOffset,-1);if(start===null||end===null)return {...fallback,inside:false};
 if(dom.collapsed)return {start,end:start,backward:false,inside:true};
 return {start:Math.min(start,end),end:Math.max(start,end),backward:!selection.isCollapsed&&dom.startContainer===selection.focusNode&&dom.startOffset===selection.focusOffset,inside:true};
}
export function setFormattedDOMRange(root:HTMLElement,source:string,range:FormattedRange):FormattedSnapshot{
 // Both endpoints may be empty source lines. A shared mutable anchor would collapse that range to its last endpoint.
 for(const anchor of root.querySelectorAll<HTMLElement>('[data-editor-caret-anchor]'))if(Number(anchor.dataset.sourceStart)!==range.start&&Number(anchor.dataset.sourceStart)!==range.end)anchor.remove();
 const first=formattedPointAtOffset(root,source,range.start,1),last=range.start===range.end?first:formattedPointAtOffset(root,source,range.end,-1),selection=root.ownerDocument.getSelection();
 if(selection&&range.start===range.end){
  // Reinstall the native caret after a DOM change, including a line's text offset zero.
  const dom=root.ownerDocument.createRange();dom.setStart(first.node,first.offset);dom.collapse(true);selection.removeAllRanges();selection.addRange(dom);
 }else if(selection?.setBaseAndExtent){if(range.backward)selection.setBaseAndExtent(last.node,last.offset,first.node,first.offset);else selection.setBaseAndExtent(first.node,first.offset,last.node,last.offset);}else if(selection){const dom=root.ownerDocument.createRange();dom.setStart(first.node,first.offset);dom.setEnd(last.node,last.offset);selection.removeAllRanges();selection.addRange(dom);}return formattedSnapshot(root);
}
export function formattedCaretRect(root:HTMLElement,source:string,offset:number):DOMRect|null{
 const point=formattedPointAtOffset(root,source,offset),range=root.ownerDocument.createRange(),Rect=root.ownerDocument.defaultView!.DOMRect;
 const usable=(rect:DOMRect|undefined):rect is DOMRect=>!!rect&&[rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)&&rect.height>0;
 const measured=(candidate:Range,last=false):DOMRect|null=>{
  const clients=[...(candidate.getClientRects?.()??[])].filter(usable),rect=last?clients.at(-1):clients[0];if(rect)return rect;
  const box=candidate.getBoundingClientRect?.();return usable(box)?box:null;
 };
 // A whole grapheme supplies a real painted edge; an element's box cannot locate
 // a caret inside its text, especially after merging two source lines.
 const glyph=(node:Node,index:number,after:boolean):DOMRect|null=>{
  const text=node.textContent??'',parts=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text)];
  const part=after?parts.findLast(item=>item.index+item.segment.length<=index):parts.find(item=>item.index+item.segment.length>index);if(!part)return null;
  const probe=root.ownerDocument.createRange();probe.setStart(node,part.index);probe.setEnd(node,part.index+part.segment.length);const box=measured(probe,after);if(!box)return null;
  const rtl=getComputedStyle(node.parentElement!).direction==='rtl',x=after!==rtl?box.right:box.left;return new Rect(x,box.top,0,box.height);
 };
 try{
  range.setStart(point.node,point.offset);range.collapse(true);const native=measured(range);if(native)return native;
  const element=point.node.nodeType===1?point.node as HTMLElement:point.node.parentElement!,anchor=element.closest<HTMLElement>('[data-editor-caret-anchor]');
  if(anchor){const box=anchor.getBoundingClientRect();return usable(box)?new Rect(box.left,box.top,0,box.height):null;}
  if(point.node.nodeType!==3)return null;
  const direct=glyph(point.node,point.offset,false)??glyph(point.node,point.offset,true);if(direct)return direct;
  // At a source/format fragment boundary either neighboring glyph may have a
  // measurable edge. Stay on the same rendered line/block and stop at atoms.
  const scope=element.closest('.rich-flow-line,[data-md-kind]')??root,all=units(root).filter(unit=>scope.contains(unit.element)&&!unit.element.hasAttribute('data-editor-caret-anchor'));
  const nodes:(Node|null)[]=[];for(const unit of all){if(unit.atomic){nodes.push(null);continue;}const walker=root.ownerDocument.createTreeWalker(unit.element,4);let node:Node|null;while((node=walker.nextNode()))nodes.push(node);}
  const index=nodes.indexOf(point.node),previous=nodes[index-1],next=nodes[index+1];
  if(point.offset===0&&previous){const box=glyph(previous,previous.textContent?.length??0,true);if(box)return box;}
  if(point.offset===(point.node.textContent?.length??0)&&next)return glyph(next,0,false);
  return null;
 }catch{return null;}
}
export const formattedRangeIncludesSyntax=(root:HTMLElement,range:FormattedRange):boolean=>units(root).some(unit=>unit.element.closest('[data-markdown-syntax]')&&unit.start<range.end&&unit.end>range.start);
export function replaceFormattedSource(source:string,range:FormattedRange,inserted:string,cleanup=true):{value:string;range:FormattedRange}{
 const objects=parseBodyObjects(source);let {start,end}=range;for(const object of objects)if(start<object.end&&end>object.start || start===end&&start>object.start&&start<object.end){start=Math.min(start,object.start);end=Math.max(end,object.end);}
 if(cleanup&&!inserted&&start<end){
  const wrappers=['***','**','~~','*','^','_','`'];let changed=true,marks:InlineSourceMark[]|undefined;
  while(changed){changed=false;for(const delimiter of wrappers){const from=start-delimiter.length;if(from<0||source.slice(from,start)!==delimiter||source.slice(end,end+delimiter.length)!==delimiter)continue;let escapes=0;for(let i=from-1;i>=0&&source[i]==='\\';i--)escapes++;if(escapes%2)continue;
   // A fenced body is literal even when its individual line resembles inline markup.
   marks??=markdownFencedRanges(source).some(block=>start>=block.start&&end<=block.end)?[]:sourceLineMarks(source,start,objects);
   if(!marks.some(mark=>mark.start===from&&mark.contentStart===start&&mark.contentEnd===end&&mark.end===end+delimiter.length))continue;
   start=from;end+=delimiter.length;changed=true;break;}}
 }
 const value=source.slice(0,start)+inserted+source.slice(end),offset=start+inserted.length;return {value,range:{start:offset,end:offset,backward:false,inside:true}};
}
/** Delete visible graphemes/objects while leaving hidden Markdown delimiters intact. */
export function deleteFormattedSource(root:HTMLElement,source:string,range:FormattedRange,backward:boolean,unwrapHidden=false):{value:string;range:FormattedRange;hiddenUnwrapped?:boolean}{
 if(range.start!==range.end)return replaceFormattedSource(source,range,'',!formattedRangeIncludesSyntax(root,range));
 const at=range.start,spans:{start:number;end:number}[]=[];
 if(backward){
  let result=listMarkdownBackspace(source,at);
  if(!result&&unwrapHidden){
   const from=at===0?0:source.lastIndexOf('\n',at-1)+1,newline=source.indexOf('\n',at),end=newline<0?source.length:newline,prefix=markdownListPrefixLength(source.slice(from,end).replace(/\r$/,'')),boundary=from+prefix;
   // Hidden inline openers can place the first visible glyph after the raw list
   // prefix. Clear the outer list first while retaining those inner wrappers.
   const first=units(root).find(unit=>!unit.atomic&&!unit.element.hasAttribute('data-editor-caret-anchor')&&!unit.element.closest('[data-markdown-syntax]')&&unit.start>=boundary&&unit.start<end);
   if(prefix&&at>boundary&&first?.offsets[0]===at&&!formattedRangeIncludesSyntax(root,{...range,start:boundary,end:at})){const unwrapped=listMarkdownBackspace(source,boundary);if(unwrapped)result={value:unwrapped.value,offset:at-prefix};}
  }
  if(result)return {value:result.value,range:{...range,start:result.offset,end:result.offset},hiddenUnwrapped:true};
 }
 if(unwrapHidden&&backward){
  const from=at===0?0:source.lastIndexOf('\n',at-1)+1,newline=source.indexOf('\n',at),end=newline<0?source.length:newline;
  if(!formattedRangeIncludesSyntax(root,{...range,start:from,end})){const result=hiddenMarkdownBackspace(source,at);if(result)return {value:result.value,range:{...range,start:result.offset,end:result.offset},hiddenUnwrapped:true};}
 }
 if(backward&&source[at-1]==='\n'){const start=source[at-2]==='\r'?at-2:at-1;return replaceFormattedSource(source,{...range,start},'');}
 if(!backward&&(source[at]==='\n'||source[at]==='\r'&&source[at+1]==='\n'))return replaceFormattedSource(source,{...range,end:at+(source[at]==='\r'?2:1)},'');
 for(const unit of units(root)){
  if(unit.atomic){spans.push({start:unit.start,end:unit.end});continue;}
  if(unit.element.hasAttribute('data-editor-caret-anchor'))continue;
  const text=unit.element.textContent??'';
  for(const part of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text)){const start=unit.offsets[part.index],end=unit.offsets[part.index+part.segment.length];if(start!==undefined&&end!==undefined&&end>start)spans.push({start,end});}
 }
 const chosen=backward?spans.filter(span=>span.end<=at).sort((a,b)=>b.end-a.end)[0]:spans.filter(span=>span.start>=at).sort((a,b)=>a.start-b.start)[0];
 if(!chosen)return {value:source,range};
 const result=replaceFormattedSource(source,{...range,...chosen},'',!formattedRangeIncludesSyntax(root,{...range,...chosen}));
 // Keep the caret on the same side of a closing marker after a partial deletion.
 if(result.value!==source){let prefix=0;while(prefix<source.length&&prefix<result.value.length&&source[prefix]===result.value[prefix])prefix++;let oldEnd=source.length,newEnd=result.value.length;while(oldEnd>prefix&&newEnd>prefix&&source[oldEnd-1]===result.value[newEnd-1]){oldEnd--;newEnd--;}const offset=at>=oldEnd?at+newEnd-oldEnd:Math.min(at,prefix);result.range={start:offset,end:offset,backward:false,inside:true};}
 return result;
}
const sourceMarkDelimiters:Readonly<Record<string,string>>={strong:'**',em:'*',strike:'~~',sup:'^',sub:'_',code:'`'};
type SourceEdit={from:number;to:number;insert:string};
const unescaped=(source:string,offset:number)=>{let count=0;for(let i=offset-1;i>=0&&source[i]==='\\';i--)count++;return count%2===0;};
function hasSourceDelimiter(source:string,from:number,delimiter:string):boolean{
 if(from<0||source.slice(from,from+delimiter.length)!==delimiter||!unescaped(source,from))return false;
 if(delimiter==='*'){
  // Italic at a bold boundary must add the third star, never remove half of **.
  let start=from,end=from+1;while(source[start-1]==='*')start--;while(source[end]==='*')end++;
  return (end-start)%2===1;
 }
 return true;
}
function markEdits(source:string,start:number,end:number,delimiter:string,mark:string,sourceMarks:InlineSourceMark[]):SourceEdit[]{
 const size=delimiter.length;
 if(end-start>=size*2&&hasSourceDelimiter(source,start,delimiter)&&hasSourceDelimiter(source,end-size,delimiter))return [{from:start,to:start+size,insert:''},{from:end-size,to:end,insert:''}];
 if(hasSourceDelimiter(source,start-size,delimiter)&&hasSourceDelimiter(source,end,delimiter))return [{from:start-size,to:start,insert:''},{from:end,to:end+size,insert:''}];
 const enclosing=sourceMarks.filter(item=>item.marks.includes(mark)&&item.contentStart<=start&&item.contentEnd>=end).sort((a,b)=>(a.end-a.start)-(b.end-b.start))[0];
 if(enclosing){
  let before=start,after=end;while(before>enclosing.contentStart&&/[ \t]/.test(source[before-1]!))before--;while(after<enclosing.contentEnd&&/[ \t]/.test(source[after]!))after++;
  const remaining=enclosing.marks.length>1?(mark==='strong'?'*':'**'):'';
  return [before===enclosing.contentStart?{from:enclosing.start,to:enclosing.contentStart,insert:remaining}:{from:before,to:before,insert:enclosing.delimiter},...(before!==enclosing.contentStart&&remaining?[{from:start,to:start,insert:remaining}]:[]),...(after!==enclosing.contentEnd&&remaining?[{from:end,to:end,insert:remaining}]:[]),after===enclosing.contentEnd?{from:enclosing.contentEnd,to:enclosing.end,insert:remaining}:{from:after,to:after,insert:enclosing.delimiter}];
 }
 const overlapping=sourceMarks.filter(item=>item.marks.includes(mark)&&item.contentStart<end&&item.contentEnd>start);
 if(overlapping.length){
  // Adding a style over mixed plain/styled text merges intersecting spans instead of nesting identical delimiters.
  const from=Math.min(start,...overlapping.map(item=>item.contentStart)),to=Math.max(end,...overlapping.map(item=>item.contentEnd));
  return [{from,to:from,insert:delimiter},...overlapping.flatMap(item=>{const remaining=item.marks.length>1?(mark==='strong'?'*':'**'):'';return [{from:item.start,to:item.contentStart,insert:remaining},{from:item.contentEnd,to:item.end,insert:remaining}];}),{from:to,to,insert:delimiter}];
 }
 return [{from:start,to:start,insert:delimiter},{from:end,to:end,insert:delimiter}];
}
function sourceLineMarks(source:string,offset:number,objects:ReturnType<typeof parseBodyObjects>):InlineSourceMark[]{
 const from=offset===0?0:source.lastIndexOf('\n',offset-1)+1,newline=source.indexOf('\n',offset),to=newline<0?source.length:newline;
 let masked=source.slice(from,to);for(const object of objects){const start=Math.max(from,object.start),end=Math.min(to,object.end);if(start<end)masked=masked.slice(0,start-from)+masked.slice(start-from,end-from).replace(/[^\r\n]/g,' ')+masked.slice(end-from);}
 const marks:InlineSourceMark[]=[];inlineText(masked,from,{},0,mark=>marks.push(mark));return marks;
}
function mapSourceEditPosition(offset:number,edits:SourceEdit[],bias:number):number{
 let delta=0;
 for(const edit of edits){
  if(offset<edit.from)break;
  if(edit.from===edit.to){if(offset>edit.from||offset===edit.from&&bias>0)delta+=edit.insert.length;continue;}
  if(offset>=edit.to){delta+=edit.insert.length-(edit.to-edit.from);continue;}
  return edit.from+delta;
 }
 return offset+delta;
}
/** Delimiter-only source transactions: unrelated spelling, whitespace and CRLF survive verbatim. */
export function formatSourceMark(source:string,range:FormattedRange,mark:string,mapOffset?:number):{value:string;range:FormattedRange;mappedOffset?:number}{
 const delimiter=sourceMarkDelimiters[mark];if(!delimiter)return {value:source,range,...(mapOffset===undefined?{}:{mappedOffset:mapOffset})};
 const start=Math.max(0,Math.min(source.length,range.start)),end=Math.max(start,Math.min(source.length,range.end)),objects=parseBodyObjects(source);
 if(start===end){
  if(objects.some(object=>start>object.start&&start<object.end))return {value:source,range};
  const closing=sourceLineMarks(source,start,objects).find(item=>item.marks.includes(mark)&&item.contentEnd===start);if(closing)return {value:source,range:{...range,start:closing.end,end:closing.end}};
  const size=delimiter.length,remove=hasSourceDelimiter(source,start-size,delimiter)&&hasSourceDelimiter(source,start,delimiter),from=remove?start-size:start,to=remove?start+size:start,insert=remove?'':delimiter+delimiter,offset=remove?start-size:start+size;
  return {value:source.slice(0,from)+insert+source.slice(to),range:{...range,start:offset,end:offset}};
 }
 const edits:SourceEdit[]=[];
 // Inline styles cannot span logical lines in the renderer's dialect. Keep line endings and block prefixes intact.
 for(let at=start;at<end;){
  const newline=source.indexOf('\n',at),lineEnd=Math.min(end,newline<0?source.length:newline),rawEnd=source[lineEnd-1]==='\r'?lineEnd-1:lineEnd;
  let from=at,to=rawEnd;
  if(at===0||source[at-1]==='\n'){
   const line=source.slice(at,rawEnd);
   if(/^ {0,3}(?:`{3,}|~{3,})/.test(line)){at=lineEnd+1;continue;}
   from+=/^(?: {0,3}>[ \t]?)*(?: {0,3}(?:#{1,6}[ \t]+|[-+*][ \t]+|\d+[.)][ \t]+))?(?:\[[ xX]\][ \t]+)?/.exec(line)?.[0].length??0;
  }
  while(from<to&&/[ \t]/.test(source[from]!))from++;while(to>from&&/[ \t]/.test(source[to-1]!))to--;
  const sourceMarks=sourceLineMarks(source,at,objects);
  let segment=from;
  for(const object of objects){if(object.end<=segment||object.start>=to)continue;if(object.start>segment)edits.push(...markEdits(source,segment,object.start,delimiter,mark,sourceMarks));segment=Math.min(to,object.end);}
  if(segment<to)edits.push(...markEdits(source,segment,to,delimiter,mark,sourceMarks));
  at=lineEnd+1;
 }
 edits.sort((a,b)=>a.from-b.from||a.to-b.to);let value=source;for(const edit of edits.slice().reverse())value=value.slice(0,edit.from)+edit.insert+value.slice(edit.to);
 return {value,range:{...range,start:mapSourceEditPosition(start,edits,1),end:mapSourceEditPosition(end,edits,-1)},...(mapOffset===undefined?{}:{mappedOffset:mapSourceEditPosition(mapOffset,edits,mapOffset===end?-1:1)})};
}

/** Visible text only: revealed syntax and floating-object controls never enter a plain-text copy. */
export function selectedFormattedText(root:HTMLElement,source:string,range:FormattedRange):string{
 const objects=parseBodyObjects(source),parts:{start:number;end:number;text:string}[]=objects.filter(object=>object.start<range.end&&object.end>range.start).map(object=>({start:object.start,end:object.end,text:`<${object.displayName}>`}));
 for(const unit of units(root)){
  if(unit.atomic||objects.some(object=>unit.start>=object.start&&unit.end<=object.end)||unit.element.closest('[data-markdown-syntax]')||unit.element.hasAttribute('data-editor-caret-anchor')||unit.end<=range.start||unit.start>=range.end)continue;
  const raw=unit.element.textContent??'';let part='',partStart:number|undefined,partEnd=unit.end;
  for(let index=0;index<raw.length;index++){
   const from=unit.offsets[index]!,to=unit.offsets[index+1]!;if(from>=range.start&&to<=range.end&&to>from){partStart??=from;partEnd=to;part+=raw[index];}
  }
  if(!part||partStart===undefined)continue;
  parts.push({start:partStart,end:partEnd,text:part});
 }
 const newlines=(from:number,to:number)=>'\n'.repeat((source.slice(from,to).match(/\r\n|\r|\n/g)??[]).length);
 let text='',previousEnd=range.start;for(const part of parts.sort((a,b)=>a.start-b.start)){text+=newlines(previousEnd,part.start)+part.text;previousEnd=part.end;}text+=newlines(previousEnd,range.end);
 return text;
}
export function selectedFormattedSource(source:string,range:FormattedRange):string{
 const doc=parseRichBody(source),selection=TextSelection.between(doc.resolve(sourceToVisualPosition(doc,range.start)),doc.resolve(sourceToVisualPosition(doc,range.end,1))),slice=selection.content(),content=slice.content.firstChild?.isInline?Fragment.from(richBodySchema.nodes.paragraph!.create(null,slice.content)):slice.content;return richBodySerializer.serialize(richBodySchema.topNodeType.create(null,content));
}
