import {MessageNotice} from './MessageCenter.tsx';
import {Icon,DisclosureIcon} from './icons/Icon.tsx';
import {useBlockFolds} from './MarkdownBlockFolds.tsx';
import {prepareEditors} from './drafts.ts';
import {readTextMetrics,type TextMetrics,type ParagraphMetric} from '../themes/metrics.ts';
import {MONO_FONT_FAMILY} from '../themes/font-stacks.ts';
import {EditMode} from './edit-mode.ts';
import {useContext} from 'react';
import {passedDragThreshold,swallowDragClick} from './pointer-gesture.ts';
import {objectDragPaper} from './object-drag-paper.ts';
import {objectToolPlacement} from './object-tool-placement.ts';
import {createPortal} from 'react-dom';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {prepareWithSegments,measureNaturalWidth,layoutNextLine,clearCache,type PreparedTextWithSegments,type LayoutCursor} from '@chenglou/pretext';
import {prepareRichInline,type PreparedRichInline,type RichInlineItem} from '@chenglou/pretext/rich-inline';
import {type ImageLayout,type ImagePlacement} from '../core/image-markdown.ts';
import {parseBodyObjects as parseCardImages,serializeBodyObject as serializeImage,shiftBodyLayer as shiftImageLayer,type BodyObject} from '../core/body-objects.ts';
import {serializeTable,resizeTableTracks,type TableData} from '../core/table-markdown.ts';
import {TableObject,type TableHandle} from './TableObject.tsx';
import {mapMarkdownEditorOffset} from './markdown-editor-model.ts';
import type {CardImage} from '../core/types.ts';
import {uiText} from '../i18n/text.ts';
import {ImageGallery} from './ImageGallery.tsx';
import {ImageHoverHint,type ImageHoverPoint} from './ImageHoverHint.tsx';
import {imageStack,imageLayerActions} from '../core/image-layers.ts';
import {imageBounds,bodyViewport} from './image-bounds.ts';
import {ImageToolbar} from './ImageToolbar.tsx';
import {flowImageText,imageTextSlots,type ImageExclusion,type ImageTextLine} from './image-layout.ts';
import type {Request} from './controller.ts';
import {openLink} from './native.ts';
import {flowCaretFromPoint,moveFlowImage,type FlowCaret} from './flow-image-drag.ts';
import {horizontalRule,starOnlyLine,tableCells,tableAlignment,type InlineText} from './markdown-syntax.ts';
import {markdownSyntaxInline,markdownSyntaxRevealed,markdownSyntaxRevealRanges,type MarkdownSyntaxRange,type MarkdownSyntaxReveal} from './markdown-syntax-reveal.ts';
import './image-layout.css';
import './flow-image-drag.css';
import './markdown-syntax-reveal.css';

type Atom={kind:'text';text:string;start:number}|{kind:'image';index:number};
type Segment=Omit<InlineText,'kind'|'start'|'end'> & {kind:InlineText['kind']|'task';start?:number;end?:number;sourceMap?:number[];task?:Paragraph['task'];label?:string;syntaxMarker?:boolean;flowWhitespace?:boolean;codeLeft?:boolean;codeRight?:boolean;codeExitAt?:number}|{kind:'image';index:number;text:string};
type CodeLine={text:string;start:number;end:number;syntaxMarker?:boolean};
type Paragraph={kind:'paragraph';tag:'p'|'h1'|'h2'|'h3'|'blockquote'|'pre';segments:Segment[];codeLines?:CodeLine[];quoteLines?:Segment[][];sourceStart?:number;sourceEnd?:number;codeClosed?:boolean;size:number;lineHeight:number;metric?:ParagraphMetric;prefix?:string;sourcePrefix?:boolean;rule?:boolean;task?:{offset:number;checked:boolean}};
type Block=Paragraph|{kind:'object';index:number}|{kind:'gap';start:number;end:number;codeExitAt?:number}|{kind:'rule';start:number;end:number}|{kind:'table';rows:Segment[][][];alignment:('left'|'right'|'center')[]};
type ObjectPlacement=ImagePlacement & {data?:TableData};
type Geometry={layout:ImageLayout;x:number;y:number;width:number;height:number};
function resizeDimensions(start:Geometry,dx:number,dy:number,proportional:boolean,aspectRatio:number,limits={width:16384,height:16384}):{width:number;height:number}{
 const bound=(value:number)=>Math.max(8,Math.min(16384,value));
 if(!proportional)return {width:Math.min(limits.width,bound(start.width+dx)),height:Math.min(limits.height,bound(start.height+dy))};
 // Extremely thin images cannot fit both limits; object-fit still preserves the image itself.
 const ratio=Math.max(8/limits.height,Math.min(limits.width/8,aspectRatio)),minimum=Math.max(8,8/ratio),maximum=Math.min(limits.height,limits.width/ratio);
 const baseHeight=Math.max(start.height,start.width/ratio),factor=Math.max((start.width+dx)/(baseHeight*ratio),(start.height+dy)/baseHeight),height=Math.max(minimum,Math.min(maximum,baseHeight*factor));
 return {width:bound(ratio*height),height:bound(height)};
}
const floating=(layout:ImageLayout)=>layout==='float' || layout==='overlay' || layout==='underlay';
const font=(paragraph:Paragraph,segment:Segment,family:string)=>{
 const code=segment.kind==='code'?paragraph.metric?.code:undefined;
 return `${segment.kind!=='image' && segment.italic?'italic ':''}${segment.kind!=='image' && segment.strong?(paragraph.metric?.strongWeight ?? '600'):(code?.weight ?? paragraph.metric?.weight ?? (paragraph.tag.startsWith('h')?'600':'400'))} ${(code?.size ?? paragraph.size)*(segment.kind!=='image' && segment.script ? .75 : 1)}px ${code?.family ?? paragraph.metric?.family ?? (paragraph.tag==='pre' || segment.kind==='code'?MONO_FONT_FAMILY:family)}`;
};
const inlineSpacing=(paragraph:Paragraph,segment:Segment)=>segment.kind==='code'?paragraph.metric?.code.letterSpacing ?? paragraph.metric?.letterSpacing ?? 0:paragraph.metric?.letterSpacing ?? 0;
const inlineChrome=(paragraph:Paragraph,segment:Segment)=>segment.kind==='code' && paragraph.metric?(segment.codeLeft===false?0:paragraph.metric.code.left)+(segment.codeRight===false?0:paragraph.metric.code.right):0;
/** SPACE is preserved; ordinary paragraph tabs keep the existing collapsed-gap display. */
function preservedFlowSegments(input:Segment[],splitSpaces=true):Segment[]{
 return input.flatMap(segment=>{
  if(segment.kind==='image'||segment.kind==='task'||!(splitSpaces?/[ \t]/:/\t/).test(segment.text))return [segment];
  const {sourceMap,start,...rest}=segment,parts:Segment[]=[];
  for(const match of segment.text.matchAll(splitSpaces?/ +|\t+|[^ \t]+/g:/\t+|[^\t]+/g)){
   const from=match.index,to=from+match[0].length,tab=/^\t+$/.test(match[0]),sourceStart=sourceMap?.[from]??(start===undefined?undefined:start+from),sourceEnd=sourceMap?.[to]??(start===undefined?undefined:start+to),map=tab&&sourceStart!==undefined&&sourceEnd!==undefined?[sourceStart,sourceEnd]:sourceMap?.slice(from,to+1);
   parts.push({...rest,text:tab?' ':match[0],...(sourceStart===undefined?{}:{start:sourceStart,end:sourceEnd!}),...(map?{sourceMap:map}:{}),flowWhitespace:/^[ \t]+$/.test(match[0]),...(segment.kind==='code'?{codeLeft:from===0,codeRight:to===segment.text.length}:{})});
  }
  return parts;
 });
}
function whitespaceItem(segment:Exclude<Segment,{kind:'image'}>,paragraph:Paragraph,family:string):RichInlineItem{
 const f=font(paragraph,segment,family),letterSpacing=inlineSpacing(paragraph,segment),width=measureNaturalWidth(prepareWithSegments(segment.text,f,{whiteSpace:'pre-wrap',letterSpacing}));
 return {text:'\uFFFC',font:f,break:'never',extraWidth:width-measureNaturalWidth(prepareWithSegments('\uFFFC',f))+inlineChrome(paragraph,segment)};
}
function segments(atoms:Atom[],reveal:readonly MarkdownSyntaxRange[]=[]):Segment[]{
 let value='';const offsets:number[]=[],pictures=new Map<number,number>();
 for(const atom of atoms){if(atom.kind==='image'){pictures.set(value.length,atom.index);value+='\uFFFC';offsets.push(-1);}else{for(let i=0;i<atom.text.length;i++)offsets.push(atom.start+i);value+=atom.text;}}
 offsets.push(atoms.at(-1)?.kind==='text'?(atoms.at(-1) as Extract<Atom,{kind:'text'}>).start+(atoms.at(-1) as Extract<Atom,{kind:'text'}>).text.length:0);
 const result:Segment[]=[];
 for(const token of markdownSyntaxInline(value,index=>offsets[index] ?? -1,reveal)){
  let from=0;
  const append=(to:number)=>{if(to<=from)return;const start=token.start+from,end=token.start+to;const map=offsets.slice(start,end);map.push((offsets[end-1] ?? 0)+1);result.push({...token,text:token.text.slice(from,to),start:map[0]!,end:map.at(-1)!,...(map.every((offset,i)=>offset===map[0]!+i)?{}:{sourceMap:map})});};
  // Images remain atomic even inside formatted text.
  for(let i=0;i<token.text.length;i++)if(pictures.has(token.start+i)){append(i);result.push({kind:'image',index:pictures.get(token.start+i)!,text:'\uFFFC'});from=i+1;}
  append(token.text.length);
 }
 return result;
}
/** One sequence owns all body text; free images are removed exactly once, not rendered as text. */
function bodyBlocks(text:string,references:BodyObject[],geometry:Geometry[],reveal:readonly MarkdownSyntaxRange[]=[]):Block[]{
 const rows:{atoms:Atom[];start:number;end:number}[]=[],row:Atom[]=[];let rowStart=0;
 const finish=(end:number)=>{rows.push({atoms:row.splice(0),start:rowStart,end});rowStart=end+1;};
 const append=(value:string,start:number)=>{let offset=start;value.split('\n').forEach((line,index)=>{if(index){finish(offset-1);}if(line){const last=row.at(-1);if(last?.kind==='text' && last.start+last.text.length===offset)last.text+=line;else row.push({kind:'text',text:line,start:offset});}offset+=line.length+1;});};
 let cursor=0;
 references.forEach((reference,index)=>{append(text.slice(cursor,reference.start),cursor);if(geometry[index]!.layout==='inline')row.push({kind:'image',index});cursor=reference.end;});
 append(text.slice(cursor),cursor);if(row.length||!text.length||text.endsWith('\n'))finish(text.length);
 // Tables occupy a block at their source position; their size cannot move them to another text line.
 const separated=rows.flatMap(source=>{
  if(!source.atoms.some(atom=>atom.kind==='image' && references[atom.index]?.table))return [source];
  const parts:typeof rows=[],pending:Atom[]=[];
  const emit=()=>{if(!pending.length)return;const first=pending[0]!,last=pending.at(-1)!;parts.push({atoms:pending.splice(0),start:first.kind==='text'?first.start:references[first.index]!.start,end:last.kind==='text'?last.start+last.text.length:references[last.index]!.end});};
  for(const atom of source.atoms){if(atom.kind==='image' && references[atom.index]?.table){emit();parts.push({atoms:[atom],start:references[atom.index]!.start,end:references[atom.index]!.end});}else pending.push(atom);}emit();return parts;
 });
 rows.splice(0,rows.length,...separated);
 const blocks:Block[]=[],code:CodeLine[]=[];let fenced:{char:string;length:number;contentStart:number;start:number}|null=null;
 const codeBlock=(end=text.length,closed=false)=>{if(code.length){const parts:Segment[]=[];code.forEach((row,index)=>{if(index){const before=code[index-1]!;parts.push({kind:'text',text:'\n',start:before.end,end:before.end+1});}parts.push({kind:'text',...row});});blocks.push({kind:'paragraph',tag:'pre',segments:parts,codeLines:code.slice(),sourceStart:fenced?.start ?? code[0]!.start,sourceEnd:end,codeClosed:closed,size:12,lineHeight:20.8});}code.length=0;};
 for(let rowIndex=0;rowIndex<rows.length;rowIndex++){const source=rows[rowIndex]!,row=source.atoms;
  if(row.length===1 && row[0]!.kind==='image' && references[row[0]!.index]?.table){blocks.push({kind:'object',index:row[0]!.index});continue;}
  const raw=row.map(atom=>atom.kind==='text'?atom.text:'').join('');
  const fence=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(raw);
  if(fence){if(!fenced){fenced={char:fence[1]![0]!,length:fence[1]!.length,contentStart:Math.min(text.length,source.end+1),start:source.start};if(markdownSyntaxRevealed(reveal,source.start))code.push({text:raw,start:source.start,end:source.end,syntaxMarker:true});continue;}if(fence[1]![0]===fenced.char && fence[1]!.length>=fenced.length && !fence[2]!.trim()){if(markdownSyntaxRevealed(reveal,source.start))code.push({text:raw,start:source.start,end:source.end,syntaxMarker:true});if(!code.length)code.push({text:'',start:fenced.contentStart,end:fenced.contentStart});codeBlock(source.end-(text[source.end-1]==='\r'?1:0),true);fenced=null;continue;}}
  if(fenced){code.push({text:raw,start:source.start,end:source.end});continue;}
  const tail=row.at(-1);if(tail?.kind==='text'&&tail.text.endsWith('\r'))tail.text=tail.text.slice(0,-1);
  if(!row.some(atom=>atom.kind==='image') && horizontalRule(raw)){if(markdownSyntaxRevealed(reveal,source.start))blocks.push({kind:'paragraph',tag:'p',rule:true,segments:[{kind:'text',text:raw,start:source.start,end:source.end,syntaxMarker:true}],size:13,lineHeight:20.8});else blocks.push({kind:'rule',start:source.start,end:source.end});continue;}
  const align=rows[rowIndex+1]?tableAlignment(text.slice(rows[rowIndex+1]!.start,rows[rowIndex+1]!.end)):null;
  const header=tableCells(text.slice(source.start,source.end),source.start);
  if(align && header?.length===align.length){
   const tableRows:Segment[][][]=[];
   const cells=(r:typeof source)=>tableCells(text.slice(r.start,r.end),r.start);
   const add=(r:typeof source)=>{const parts=cells(r)!;tableRows.push(align.map((_,index)=>{const cell=parts[index];if(!cell)return [];const atoms:Atom[]=[];for(const atom of r.atoms){if(atom.kind==='image'){const ref=references[atom.index]!;if(ref.start>=cell.start && ref.end<=cell.end)atoms.push(atom);}else{const start=Math.max(cell.start,atom.start),end=Math.min(cell.end,atom.start+atom.text.length);if(end>start)atoms.push({kind:'text',text:text.slice(start,end),start});}}return segments(atoms);}));};
   add(source);rowIndex++;
   while(rows[rowIndex+1] && cells(rows[rowIndex+1]!) && text.slice(rows[rowIndex+1]!.start,rows[rowIndex+1]!.end).trim()){add(rows[++rowIndex]!);}
   blocks.push({kind:'table',rows:tableRows,alignment:align});continue;
  }
  if(!raw.trim() && !row.some(atom=>atom.kind==='image')){if(/[ \t]/.test(raw)){const visible=raw.replace(/\r$/,'');blocks.push({kind:'paragraph',tag:'p',segments:[{kind:'text',text:visible,start:source.start,end:source.start+visible.length}],size:13,lineHeight:20.8});}else blocks.push({kind:'gap',start:source.start,end:source.end});continue;}
  let tag:Paragraph['tag']='p',size=13,lineHeight=20.8,prefix:string|undefined,task:Paragraph['task'];const sourcePrefix:Segment[]=[];
  const first=row[0]?.kind==='text'?row[0]:undefined,heading=/^( {0,3})(#{1,3})([ \t]|$)/.exec(first?.text ?? '');
  const trim=(count:number)=>{if(markdownSyntaxRevealed(reveal,first!.start))sourcePrefix.push({kind:'text',text:first!.text.slice(0,count),start:first!.start,end:first!.start+count,syntaxMarker:true});first!.text=first!.text.slice(count);first!.start+=count;};
  if(heading){tag=heading[2]!.length===1?'h1':heading[2]!.length===2?'h2':'h3';size=tag==='h1'?23:tag==='h2'?19:16;lineHeight=size*1.6;trim(heading[0].length);}
  else if(first&&/^( {0,3})>([ \t]|$)/.test(first.text)){tag='blockquote';trim(/^( {0,3})>([ \t]|$)/.exec(first.text)![0].length);}
  else if(first && /^[-*] \[[ xX]\] /.test(first.text)){task={offset:first.start+3,checked:first.text[3]?.toLowerCase()==='x'};trim(6);}
  else if(first && /^[-*] /.test(first.text)&&!starOnlyLine(raw)){prefix='•';trim(2);}
  const content=segments(row,reveal);if(first&&!content.length&&(tag!=='p'||prefix!==undefined||task))content.push({kind:'text',text:'',start:first.start,end:first.start});
  blocks.push({kind:'paragraph',tag,segments:[...sourcePrefix,...content],sourceStart:source.start,sourceEnd:source.end,size,lineHeight,...(sourcePrefix.length?{sourcePrefix:true}:{}),...(prefix===undefined?{}:{prefix}),...(task?{task}:{})});
 }
 if(fenced){if(text.endsWith('\n')&&code.at(-1)?.start!==text.length&&markdownSyntaxRevealed(reveal,text.length))code.push({text:'',start:text.length,end:text.length});if(!code.length)code.push({text:'',start:fenced.contentStart,end:fenced.contentStart});codeBlock();}
 const grouped:Block[]=[];
 for(const block of blocks){
  if(block.kind==='paragraph'&&block.tag==='blockquote'){
   const previous=grouped.at(-1);if(previous?.kind==='paragraph'&&previous.tag==='blockquote'){previous.quoteLines!.push(block.segments);previous.sourceEnd=block.sourceEnd!;continue;}
   block.quoteLines=[block.segments];
  }
  grouped.push(block);
 }
 return grouped.flatMap((block,index)=>{const next=grouped[index+1];return block.kind==='paragraph'&&block.tag==='pre'&&block.codeClosed&&next?.kind!=='gap'&&!(next?.kind==='paragraph'&&next.tag==='p')?[block,{kind:'gap' as const,start:block.sourceEnd!,end:block.sourceEnd!,codeExitAt:block.sourceEnd!}]:[block];});
}
function fallbackImage(reference:BodyObject,index:number):CardImage{return reference.image?{...reference.image,name:reference.alt || reference.image.name}:{id:`asset-${index}`,assetId:reference.assetId,name:reference.alt,mime:reference.assetId.endsWith('.jpg')?'image/jpeg':reference.assetId.endsWith('.webp')?'image/webp':reference.assetId.endsWith('.gif')?'image/gif':'image/png',width:1,height:1};}
function imageGeometry(reference:BodyObject,width:number,intrinsic?:{width:number;height:number}):Geometry{
 if(reference.table?.collapsed)return {layout:reference.layout,x:reference.x ?? 0,y:reference.y ?? 0,width:Math.max(80,(reference.displayName.length+2)*8+32),height:26};
 const natural=intrinsic ?? reference.image ?? {width:width,height:Math.min(width,240)};
 const w=reference.width ?? Math.min(width,reference.layout==='inline'?120:natural.width),h=reference.height ?? Math.max(8,w*natural.height/Math.max(1,natural.width));
 return {layout:reference.layout,x:reference.x ?? 0,y:reference.y ?? 0,width:Math.max(8,w),height:Math.max(8,h)};
}
type Props={text:string;images:CardImage[];id?:string|undefined;send?:((request:Request)=>Promise<unknown>)|undefined;prepare?:(()=>Promise<unknown>)|undefined;compact?:boolean;syntaxReveal?:MarkdownSyntaxReveal|undefined};
type Gesture={pointerId:number;index:number;before:string;reference:BodyObject;start:Geometry;grabX:number;grabY:number;resize:boolean;clientX:number;clientY:number;moved:boolean;flowTarget:FlowCaret|null;entering:boolean;aspectRatio:number};
/** Code uses pre-wrap: every whitespace character retains its own source boundary. */
function preformattedSourceMap(source:string,rendered:string,start:number,from:number):{offsets:number[];next:number}{
 const found=source.indexOf(rendered,from),offset=found<0?from:found;
 return {offsets:Array.from({length:rendered.length+1},(_,index)=>start+offset+index),next:offset+rendered.length};
}
function routeCodeLine(prepared:PreparedTextWithSegments,width:number,startY:number,height:number,rectangles:ImageExclusion[]):{lines:ImageTextLine[];height:number}{
 const lines:ImageTextLine[]=[];let y=startY,cursor:LayoutCursor={segmentIndex:0,graphemeIndex:0};
 if(!layoutNextLine(prepared,cursor,width))return {lines,height:y+height};
 while(layoutNextLine(prepared,cursor,width)){
  let moved=false;
  for(const slot of imageTextSlots(width,y,height,rectangles).filter(s=>s.width>=Math.min(width,24))){
   const line=layoutNextLine(prepared,cursor,slot.width);if(!line)break;if(line.width>slot.width+.01)continue;
   lines.push({x:slot.x,y,width:slot.width,height,fragments:[{itemIndex:0,text:line.text,gapBefore:0,occupiedWidth:line.width,start:line.start,end:line.end}]});cursor=line.end;moved=true;
  }
  if(moved)y+=height;
  else{const bottoms=rectangles.filter(r=>r.y+r.height+8>y).map(r=>r.y+r.height+8);if(bottoms.length)y=Math.max(y+height,Math.min(...bottoms));else{const line=layoutNextLine(prepared,cursor,width)!;lines.push({x:0,y,width,height,fragments:[{itemIndex:0,text:line.text,gapBefore:0,occupiedWidth:line.width,start:line.start,end:line.end}]});cursor=line.end;y+=height;}}
 }
 return {lines,height:y};
}

export function RichImageBody({text,images,id,send:write,prepare,compact=false,syntaxReveal}:Props){
 const {editable}=useContext(EditMode),send=editable?write:undefined;
 const host=useRef<HTMLDivElement>(null),frames=useRef(new Map<number,HTMLDivElement>()),latest=useRef(text),gesture=useRef<Gesture|null>(null),stopGesture=useRef<(()=>void)|null>(null),clickCleanup=useRef<(()=>void)|null>(null),preparedCache=useRef(new Map<number|string,{key:string;prepared:PreparedRichInline}>());
 const fallbackDock=useRef<HTMLDivElement>(null),[tableDock,setTableDock]=useState<HTMLElement|null>(null);
 const insertionLine=useRef<HTMLSpanElement>(null),tableHandles=useRef(new Map<number,TableHandle>());
 const [objectBoundary,setObjectBoundary]=useState({width:0,height:0});
 const [tableSizes,setTableSizes]=useState<{key:string;heights:Record<number,number>}>({key:'',heights:{}});
 const [hovered,setHovered]=useState<ImageHoverPoint|null>(null);
 const preparedCode=useRef(new Map<string,{key:string;prepared:PreparedTextWithSegments}>());
 const [width,setWidth]=useState(320),[family,setFamily]=useState('sans-serif'),[selectedName,setSelectedName]=useState<string|null>(null),[preview,setPreview]=useState<{index:number;placement:ObjectPlacement}|null>(null),[intrinsic,setIntrinsic]=useState<Record<string,{width:number;height:number}>>({}),[captions,setCaptions]=useState<Record<number,number>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [textMetrics,setTextMetrics]=useState<TextMetrics|null>(null);
 const [,refreshFontLayout]=useState(0);
 const [readOnlyExpanded,setReadOnlyExpanded]=useState<Set<string>>(()=>new Set());
 const foldBlocks=!!id&&!compact,folding=useBlockFolds(id,text),[foldedImages,setFoldedImages]=useState<Set<string>>(()=>new Set());
 useEffect(()=>{setFoldedImages(new Set());},[id]);
 const foldBusy=useRef(false);
 const parsed=useMemo(()=>parseCardImages(text,images),[text,images]);
 const references=useMemo(()=>parsed.map(reference=>reference.table?.collapsed && readOnlyExpanded.has(reference.displayName)?{...reference,table:{...reference.table,collapsed:false}}:reference),[parsed,readOnlyExpanded]);latest.current=text;
 // A snapshot can remove or reorder objects before the write acknowledgement arrives.
 // Resolve the current index by identity during render, before any toolbar accesses it.
 const selectedIndex=selectedName===null?-1:references.findIndex(reference=>reference.displayName===selectedName),selected=selectedIndex<0?null:selectedIndex;
 const setSelected=(index:number|null)=>setSelectedName(index===null?null:references[index]?.displayName ?? null);
 useEffect(()=>setReadOnlyExpanded(new Set()),[text,id]);
 const names=useMemo(()=>references.map(reference=>reference.displayName),[references]);
 const geometry=references.map((reference,index)=>{const rect=imageGeometry(preview?.index===index?{...reference,...preview.placement}:reference,width,intrinsic[reference.assetId]);return !reference.table&&foldedImages.has(reference.displayName)?{...rect,width:Math.max(80,(reference.displayName.length+2)*8+32),height:26}:rect;});
 const tableKey=JSON.stringify([text,width,geometry.map(g=>[g.width,g.height,g.layout])]);
 const stack=imageStack(references.map((reference,index)=>({...reference,layout:geometry[index]!.layout})));
 const currentGeometry=useRef(geometry);currentGeometry.current=geometry;
 const reveal=useMemo(()=>markdownSyntaxRevealRanges(text,syntaxReveal),[text,syntaxReveal]);
 const blocks=useMemo(()=>bodyBlocks(text,references,geometry,reveal).map(block=>{if(block.kind!=='paragraph')return block;const metric=textMetrics?.paragraphs[block.task?'task':block.prefix?'list':block.tag];return metric?{...block,metric,size:metric.size,lineHeight:metric.lineHeight}:block;}),[text,references,preview?.placement.layout,textMetrics,reveal]);
 const blockKey=(block:Paragraph)=>`${block.tag}:${block.sourceStart ?? 0}`;
 const blockExpanded=(block:Paragraph)=>!foldBlocks||(folding.folds[blockKey(block)]!==undefined?!folding.folds[blockKey(block)]:!!syntaxReveal&&(syntaxReveal.start!==0||syntaxReveal.end!==0)&&syntaxReveal.end>=(block.sourceStart ?? 0)&&syntaxReveal.start<(block.sourceEnd ?? text.length));
 const setBlock=async(block:Paragraph,collapsed:boolean)=>{try{await prepareEditors();await folding.set(blockKey(block),collapsed);}catch(error){setError(String(error));}};
 const toggleBlock=(block:Paragraph)=>setBlock(block,blockExpanded(block));
 const blockToggle=(block:Paragraph)=>{if(!foldBlocks)return null;const open=blockExpanded(block),label=uiText(block.tag==='pre'?(open?'markdown.collapseCode':'markdown.expandCode'):(open?'markdown.collapseQuote':'markdown.expandQuote'));return <button className="markdown-block-toggle disclosure-button" type="button" contentEditable={false} aria-label={label} title={label} aria-expanded={open} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.preventDefault();event.stopPropagation();void toggleBlock(block);}}><DisclosureIcon expanded={open}/></button>;};
 const toggleImage=async(name:string,fold:boolean)=>{try{await prepare?.();setFoldedImages(old=>{const next=new Set(old);if(fold)next.add(name);else next.delete(name);return next;});setSelectedName(null);}catch(error){setError(String(error));}};
 const free=geometry.flatMap((rect,index)=>rect.layout==='float'?[{...rect,index}]:[]),wrap=free.length>0;
 useLayoutEffect(()=>{
  const root=host.current;if(!root)return;const origin=root.getBoundingClientRect();let width=0,height=0;
  for(const [index,g] of geometry.entries()){
   const frame=frames.current.get(index)?.getBoundingClientRect(),measured=frame && frame.width>0;
   width=Math.max(width,(measured?frame.left-origin.left:g.x)+(measured?frame.width:g.width)+64);
   height=Math.max(height,(measured?frame.top-origin.top:g.y)+(measured?frame.height:g.height)+64);
  }
  setObjectBoundary(old=>old.width===width && old.height===height?old:{width,height});
 });
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;
  const measure=()=>{if(element.clientWidth>0)setWidth(element.clientWidth);const nextMetrics=readTextMetrics(element);setTextMetrics(old=>JSON.stringify(old)===JSON.stringify(nextMetrics)?old:nextMetrics);const actualFamily=getComputedStyle(element).fontFamily;if(actualFamily)setFamily(actualFamily);const changes:Record<number,number>={};for(const [index,frame] of frames.current){const g=currentGeometry.current[index];if(g && !floating(g.layout) && frame.offsetHeight>0)changes[index]=Math.max(0,frame.offsetHeight-g.height);}setCaptions(old=>Object.entries(changes).some(([key,value])=>Math.abs((old[Number(key)] ?? -1)-value)>.5)?{...old,...changes}:old);};
  // Loaded glyph widths can change while all computed CSS font properties stay identical.
  const fontsChanged=()=>{clearCache();preparedCache.current.clear();preparedCode.current.clear();measure();refreshFontLayout(version=>version+1);};
  measure();document.documentElement.addEventListener('kkb:theme-change',fontsChanged);document.fonts?.addEventListener('loadingdone',fontsChanged);const observer=new ResizeObserver(measure);observer.observe(element);for(const frame of frames.current.values())observer.observe(frame);return()=>{observer.disconnect();document.documentElement.removeEventListener('kkb:theme-change',fontsChanged);document.fonts?.removeEventListener('loadingdone',fontsChanged);};
 },[references,preview?.placement.layout]);
 useLayoutEffect(()=>{
  if(!wrap || !host.current)return;const root=host.current;
  const measure=()=>{const heights:Record<number,number>={};for(const table of root.querySelectorAll<HTMLElement>('[data-table-block]'))if(table.offsetHeight>0)heights[Number(table.dataset.tableBlock)]=table.offsetHeight;
   if(Object.keys(heights).length)setTableSizes(old=>old.key===tableKey && JSON.stringify(old.heights)===JSON.stringify(heights)?old:{key:tableKey,heights});};
  const observer=new ResizeObserver(measure);for(const table of root.querySelectorAll('[data-table-block]'))observer.observe(table);measure();return()=>observer.disconnect();
 },[tableKey,wrap]);
 useLayoutEffect(()=>{setTableDock(selected!==null?fallbackDock.current:null);},[selected]);
 useLayoutEffect(()=>{
  const dock=tableDock,frame=selected===null?null:frames.current.get(selected),root=host.current;if(!dock || !frame || !root){return;}
  const measure=()=>{const box=root.getBoundingClientRect(),raw=frame.getBoundingClientRect(),g=currentGeometry.current[selected!]!,clip=bodyViewport(root) ?? {left:box.left,right:box.right || window.innerWidth,top:0,bottom:window.innerHeight};
   dock.style.maxWidth=`${Math.max(0,clip.right-clip.left)}px`;dock.style.maxHeight=`${Math.max(0,clip.bottom-clip.top)}px`;const toolbar=dock.getBoundingClientRect();
   const object=raw.width>0?raw:{left:box.left+g.x,right:box.left+g.x+g.width,top:box.top+g.y,bottom:box.top+g.y+g.height};
   const position=objectToolPlacement(object,toolbar,clip);dock.dataset.toolSide=position.side;dock.style.left=`${position.left-box.left}px`;dock.style.top=`${position.top-box.top}px`;
  };
  measure();const observer=new ResizeObserver(measure);observer.observe(dock);observer.observe(frame);observer.observe(root);window.addEventListener('scroll',measure,true);window.addEventListener('resize',measure);return()=>{observer.disconnect();window.removeEventListener('scroll',measure,true);window.removeEventListener('resize',measure);};
 });
 useEffect(()=>{setPreview(null);setHovered(null);if(selected===null)setSelectedName(null);},[text]);
 const consumeClick=(press:PointerEvent,onCapture?:()=>void,observeMove=false,releaseButton=press.button)=>{
  clickCleanup.current?.();let moved=false;
  const movement=(event:PointerEvent)=>{if(event.pointerId!==press.pointerId)return;if(Math.max(Math.hypot(event.clientX-press.clientX,event.clientY-press.clientY),Math.hypot(event.screenX-press.screenX,event.screenY-press.screenY))>=6)moved=true;};
  const release=(event:PointerEvent)=>{movement(event);if(moved)cleanup();};
  const click=(event:MouseEvent)=>{if(event.button!==releaseButton || event.detail===0)return;if(!moved){event.preventDefault();event.stopImmediatePropagation();onCapture?.();}cleanup();};
  const nextPress=(event:PointerEvent)=>{if(event!==press)cleanup();};
  const cleanup=()=>{document.removeEventListener('click',click,true);document.removeEventListener('pointerdown',nextPress,true);window.removeEventListener('pointermove',movement,true);window.removeEventListener('pointerup',release,true);window.removeEventListener('pointercancel',cleanup,true);window.removeEventListener('blur',cleanup);if(clickCleanup.current===cleanup)clickCleanup.current=null;};
  document.addEventListener('click',click,true);document.addEventListener('pointerdown',nextPress,true);clickCleanup.current=cleanup;
  if(observeMove){window.addEventListener('pointermove',movement,true);window.addEventListener('pointerup',release,true);window.addEventListener('pointercancel',cleanup,true);window.addEventListener('blur',cleanup);}
 };
 useEffect(()=>{
  if(selected!==null || !id || !send)return;
  const hit=(event:PointerEvent)=>{
   const target=event.target;if(event.button!==0 || !(target instanceof Element) || !host.current?.contains(target) || target.closest('a,button,input,textarea,select,.image-placement,.image-layout-toolbar'))return;
   for(const [index,frame] of [...frames.current].reverse()){
    if(currentGeometry.current[index]?.layout!=='underlay')continue;const rect=frame.getBoundingClientRect();
    if(event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom){event.preventDefault();event.stopImmediatePropagation();consumeClick(event);move(event,index,false,true);return;}
   }
  };
  document.addEventListener('pointerdown',hit,true);return()=>document.removeEventListener('pointerdown',hit,true);
 },[selected,id,send,references]);
 useEffect(()=>{
  if(selected===null)return;
  const outside=(event:PointerEvent)=>{
   if(event.target instanceof Element&&event.target.closest('.app-messages'))return;
   if(event.button===2){
    event.preventDefault();stopGesture.current?.();gesture.current=null;previewGesture.current=null;setPreview(null);setHovered(null);
    // The left release from an interrupted gesture cannot select the object again.
    consumeClick(event,undefined,false,0);
    const table=tableHandles.current.get(selected);void (table?.finish() ?? Promise.resolve()).then(()=>setSelected(null)).catch(()=>{});return;
   }
   if(event.button!==0)return;const target=event.target;if(target instanceof Element && target.closest('.image-layout-toolbar,.image-remove,.image-collapse,.image-collapsed-label,.table-tools,.table-collapse,.table-collapsed-label,.table-axis-select,.table-track-grip,.table-cell-editor,[data-cell-editing=true],.table-size-tool'))return;
   if(gesture.current)return;
   const pane=host.current?.closest<HTMLElement>('.preview,.card-body-region,.document-region') ?? host.current;
   if(target instanceof Node && pane?.contains(target)){
    const frame=frames.current.get(selected),rect=frame?.getBoundingClientRect();
    const separateResize=target instanceof Element && !!target.closest(`.image-edit-controls[data-image-controls="${selected}"] .image-resize-grip`);
    const underlayHit=currentGeometry.current[selected]?.layout==='underlay' && rect && event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom && !(target instanceof Element && target.closest('a,button,input,textarea,select,.image-layout-toolbar,.image-edit-controls,.image-placement'));
    if(frame?.contains(target) || separateResize || underlayHit){event.preventDefault();event.stopImmediatePropagation();consumeClick(event,()=>{const cell=target instanceof Element?target.closest<HTMLElement>('[data-table-cell]'):null;if(cell && references[selected]?.table)tableHandles.current.get(selected)?.edit(cell.dataset.tableCell!,event.shiftKey);},!!references[selected]?.table);move(event,selected,separateResize || target instanceof Element && !!target.closest('.image-resize-grip'));}
    else consumeClick(event,()=>setSelected(null),true);
   }
   else setSelected(null);
  };
  const escape=(event:KeyboardEvent)=>{if(event.key!=='Escape' || event.isComposing || event.target instanceof Element && event.target.closest('.table-cell-editor'))return;event.preventDefault();event.stopPropagation();stopGesture.current?.();gesture.current=null;previewGesture.current=null;setPreview(null);setSelected(null);};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);};
 },[selected,busy,text,width]);
 useEffect(()=>()=>{stopGesture.current?.();clickCleanup.current?.();},[]);
 const actual=(index:number):Geometry=>{const rect=frames.current.get(index)?.getBoundingClientRect(),root=host.current?.getBoundingClientRect(),value=geometry[index]!;return rect && root?{...value,x:rect.left-root.left,y:rect.top-root.top}:value;};
 const commit=async(index:number,placement:ObjectPlacement,before=latest.current,reference=references[index]!)=>{
  if(!id || !send)return;setError('');setBusy(true);setPreview({index,placement});
  try{await prepare?.();if(reference.table && latest.current!==before){before=latest.current;reference=parseCardImages(before,images).find(item=>item.table?.name===reference.table!.name) ?? (()=>{throw new Error(uiText('tables.cellChanged'));})();}const value=before.slice(0,reference.start)+serializeImage(reference,placement)+before.slice(reference.end);await send({kind:'edit',id,field:'content',value,before});}
  catch(error){setError(String(error));setPreview(null);}finally{setBusy(false);}
 };
 const commitFlow=async(drag:Gesture)=>{
  if(!id || !send || !drag.flowTarget)return;setError('');setBusy(true);
  try{await prepare?.();let before=drag.before,reference=drag.reference,target=drag.flowTarget.offset;
   if(reference.table && latest.current!==before){target=mapMarkdownEditorOffset(before,latest.current,target);before=latest.current;reference=parseCardImages(before,images).find(item=>item.table?.name===reference.table!.name) ?? (()=>{throw new Error(uiText('tables.cellChanged'));})();}
   const moved=moveFlowImage(before,reference,target);if(moved.value===before)return;
   await send({kind:'edit',id,field:'content',value:moved.value,before});setSelectedName(reference.displayName);
  }catch(error){setError(String(error));}finally{setBusy(false);}
 };
 const move=(event:PointerEvent,index:number,resize=false,entering=false)=>{
  if(!id || !send || !references[index] || event.button!==0 || busy)return;
  event.preventDefault();event.stopPropagation();setSelected(index);stopGesture.current?.();
  const start=actual(index),root=host.current!.getBoundingClientRect(),reference=references[index]!;
  const natural=intrinsic[reference.assetId] ?? reference.image,aspectRatio=natural && natural.width>0 && natural.height>0?natural.width/natural.height:start.width/start.height;
  if(resize)host.current?.classList.add('image-resizing');
  previewGesture.current=null;gesture.current={pointerId:event.pointerId,index,before:latest.current,reference,start,grabX:event.clientX-root.left-start.x,grabY:event.clientY-root.top-start.y,resize,clientX:event.clientX,clientY:event.clientY,moved:false,flowTarget:null,entering,aspectRatio};
  const rootAtStart=root;
  const pointerId=event.pointerId;let paper:ReturnType<typeof objectDragPaper>|null=null;
  let lastPoint={x:event.clientX,y:event.clientY,shift:event.shiftKey};
  const update=(event:Pick<PointerEvent,'pointerId'|'clientX'|'clientY'|'shiftKey'|'preventDefault'>)=>{
   const drag=gesture.current;if(!drag || event.pointerId!==drag.pointerId)return;
   lastPoint={x:event.clientX,y:event.clientY,shift:event.shiftKey};
   if(!drag.moved){if(!passedDragThreshold(drag,event))return;drag.moved=true;host.current?.setPointerCapture?.(drag.pointerId);paper=objectDragPaper(host.current!,()=>update({pointerId,clientX:lastPoint.x,clientY:lastPoint.y,shiftKey:lastPoint.shift,preventDefault:()=>{}}));}event.preventDefault();const root=host.current!.getBoundingClientRect();
   if(!drag.resize && drag.start.layout==='inline'){
    const bounds=imageBounds(host.current!);const x=bounds?Math.max(root.left+bounds.left,Math.min(root.left+bounds.right,event.clientX)):event.clientX,y=bounds?Math.max(root.top+bounds.top,Math.min(root.top+bounds.bottom,event.clientY)):event.clientY;
    const caret=flowCaretFromPoint(host.current!,drag.before,x,y);drag.flowTarget=caret;
    const line=insertionLine.current;if(line){line.hidden=!caret;if(caret){line.style.left=`${caret.x}px`;line.style.top=`${caret.y}px`;line.style.height=`${caret.height}px`;}}
    paper?.update(event);const frame=frames.current.get(drag.index);if(frame)frame.dataset.dragging='true';return;
   }
   const clamp=(value:number)=>Math.max(-1e7,Math.min(1e7,value));
   const anchor={x:Math.max(0,drag.start.x),y:Math.max(0,drag.start.y)};
   const dx=event.clientX-drag.clientX+(rootAtStart.left-root.left),dy=event.clientY-drag.clientY+(rootAtStart.top-root.top);
   const target={x:Math.max(0,clamp(drag.start.x+dx)),y:Math.max(0,clamp(drag.start.y+dy))};
   const placement:ObjectPlacement=drag.resize?{layout:drag.start.layout,...resizeDimensions(drag.start,dx,dy,event.shiftKey,drag.aspectRatio),...(floating(drag.start.layout)?anchor:{})}:{layout:drag.start.layout,width:drag.start.width,height:drag.start.height,...target};
   if(drag.reference.table && drag.resize){const data=resizeTableTracks(drag.reference.table.data,placement.width,placement.height);placement.data=data;placement.width=data.columns.reduce((a,b)=>a+b,0);placement.height=data.rows.reduce((a,b)=>a+b,0);}
   paper?.update(event,{x:placement.x ?? drag.start.x,y:placement.y ?? drag.start.y,width:placement.width ?? drag.start.width,height:placement.height ?? drag.start.height});
   setPreview({index:drag.index,placement});previewGesture.current=placement;
  };
  const finish=(event:PointerEvent)=>{
   const drag=gesture.current;if(!drag || event.pointerId!==pointerId)return;update(event);const value=previewGesture.current;gesture.current=null;stopGesture.current?.();if(drag.moved)swallowDragClick();
   if(!drag.resize && drag.start.layout==='inline'){if(drag.moved)void commitFlow(drag);else if(!drag.entering && !drag.reference.table)setSelected(null);return;}
   const changed=value && (Math.abs((value.width ?? drag.start.width)-drag.start.width)>.01 || Math.abs((value.height ?? drag.start.height)-drag.start.height)>.01 || Math.abs((value.x ?? drag.start.x)-drag.start.x)>.01 || Math.abs((value.y ?? drag.start.y)-drag.start.y)>.01);
   if(drag.moved && value && changed)void commit(drag.index,value,drag.before,drag.reference);else{setPreview(null);if(!drag.moved && !drag.resize && !drag.entering && !drag.reference.table)setSelected(null);}previewGesture.current=null;
  };
  const cancel=(event:PointerEvent)=>{if(event.pointerId!==pointerId)return;gesture.current=null;stopGesture.current?.();previewGesture.current=null;setPreview(null);clickCleanup.current?.();};
  const modifier=(event:KeyboardEvent)=>{if(event.key!=='Shift' || !gesture.current?.resize)return;update({pointerId,clientX:lastPoint.x,clientY:lastPoint.y,shiftKey:event.type==='keydown' || event.shiftKey,preventDefault:()=>{}});};
  window.addEventListener('pointermove',update,{passive:false});window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',cancel);
  window.addEventListener('keydown',modifier);window.addEventListener('keyup',modifier);
  stopGesture.current=()=>{paper?.stop();window.removeEventListener('pointermove',update);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',cancel);window.removeEventListener('keydown',modifier);window.removeEventListener('keyup',modifier);host.current?.classList.remove('image-resizing');if(host.current?.hasPointerCapture?.(pointerId))host.current.releasePointerCapture(pointerId);if(insertionLine.current)insertionLine.current.hidden=true;const frame=frames.current.get(index);if(frame)frame.dataset.dragging='false';stopGesture.current=null;};
 };
 const previewGesture=useRef<ObjectPlacement|null>(null);
 const toggleTable=async(index:number,collapsed:boolean)=>{
  const name=references[index]?.table?.name;if(!name || foldBusy.current || busy)return;
  if(!id || !send){if(!collapsed)setReadOnlyExpanded(old=>new Set([...old,name]));return;}
  foldBusy.current=true;setBusy(true);setError('');
  try{
   await tableHandles.current.get(index)?.flush();await prepare?.();setBusy(true);
   const before=latest.current,reference=parseCardImages(before,images).find(item=>item.table?.name===name);if(!reference?.table)throw new Error(uiText('tables.cellChanged'));
   const value=before.slice(0,reference.start)+serializeTable(reference.table,{collapsed})+before.slice(reference.end);
   await send({kind:'edit',id,field:'content',before,value});setSelectedName(collapsed?null:name);
  }catch(error){setError(String(error));}finally{foldBusy.current=false;setBusy(false);}
 };
 const editingControls=(index:number,corner=false):ReactNode=>{
  const reference=references[index]!,rect=geometry[index]!;
  const layerActions=imageLayerActions(references,index);
  const shift=async(direction:'up'|'down')=>{if(!id || !send || busy)return;setBusy(true);setError('');try{await prepare?.();const before=latest.current,current=parseCardImages(before,images).findIndex(item=>item.displayName===reference.displayName),value=shiftImageLayer(before,current,direction);if(value!==before)await send({kind:'edit',id,field:'content',value,before});}catch(error){setError(String(error));}finally{setBusy(false);}};
  const remove=async()=>{if(!id || !send || busy)return;setBusy(true);setError('');try{await prepare?.();const before=latest.current,current=parseCardImages(before,images).find(item=>item.displayName===reference.displayName);if(!current)throw new Error(uiText('tables.cellChanged'));await send({kind:'edit',id,field:'content',value:before.slice(0,current.start)+before.slice(current.end),before});setSelected(null);}catch(error){setError(String(error));}finally{setBusy(false);}};
  return corner?<>{reference.table && <button className="table-collapse disclosure-button" aria-expanded={true} disabled={busy} aria-label={uiText('tables.collapse')} title={uiText('tables.collapse')} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.stopPropagation();void toggleTable(index,true);}}><DisclosureIcon expanded={true}/></button>}<button className="image-remove" title={uiText(reference.table?'tables.remove':'images.remove')} aria-label={uiText(reference.table?'tables.remove':'images.remove')} disabled={busy} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.stopPropagation();void remove();}}><Icon name="trash"/></button><span className="image-resize-grip" role="separator" aria-label={uiText(reference.table?'tables.resize':'images.resize')} title={uiText(reference.table?'tables.resize':'images.resize')} onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();consumeClick(event.nativeEvent);move(event.nativeEvent,index,true);}}/></>:<ImageToolbar {...(reference.table?{modes:['inline','float'] as ImageLayout[],label:uiText('tables.layout')}: {})} layout={rect.layout} busy={busy} canUp={layerActions.up} canDown={layerActions.down} layerUp={()=>void shift('up')} layerDown={()=>void shift('down')} choose={layout=>{const current=actual(index);if(layout!==current.layout)void commit(index,{layout,width:current.width,height:current.height,...(floating(layout)?{x:current.x,y:current.y}:{})});}}/>;
 };
 const saveTable=async(index:number,data:TableData,expected?:TableData):Promise<void>=>{
  if(!id || !send)return;const name=references[index]?.table?.name,before=latest.current,reference=parseCardImages(before,images).find(item=>item.table?.name===name);
  if(!reference?.table || expected && JSON.stringify(reference.table.data)!==JSON.stringify(expected))throw new Error(uiText('tables.cellChanged'));
  setError('');setBusy(true);try{await send({kind:'edit',id,field:'content',before,value:before.slice(0,reference.start)+serializeTable(reference.table,{data})+before.slice(reference.end)});}catch(error){setError(String(error));throw error;}finally{setBusy(false);}
 };
 const gallery=(index:number,absolute?:{x:number;y:number},inline=false):ReactNode=>{
  const reference=references[index]!,rect=geometry[index]!,image=fallbackImage(reference,index),isFree=floating(rect.layout),active=selected===index,imageCollapsed=!reference.table&&foldedImages.has(reference.displayName);
  const position=absolute ?? (isFree?{x:rect.x,y:rect.y}:undefined);
  const style={width:rect.width,...(position?{position:'absolute',left:position.x,top:position.y}:{}),zIndex:stack[index],'--image-height':`${rect.height}px`} as CSSProperties;
  return <div key={reference.displayName} ref={element=>{if(element)frames.current.set(index,element);else frames.current.delete(index);}} contentEditable={false} className={`image-placement ${inline?'image-placement-inline':''}`} data-image-index={index} data-object-name={reference.displayName} data-object-type={reference.table?'table':'image'} data-image-collapsed={imageCollapsed} data-source-image-start={reference.start} data-source-image-end={reference.end} data-layout={rect.layout} data-selected={active} data-dragging={gesture.current?.index===index && gesture.current.moved} data-drawing-surface={id && send?'image-layout':undefined} role={id && send?(reference.table?'group':'button'):undefined} tabIndex={id && send?0:undefined} aria-label={id && send?uiText(reference.table?'tables.editLayout':'images.editLayout'):undefined} style={style} onPointerDown={event=>{if(id && send){if(reference.table?.collapsed||imageCollapsed)return;if(reference.table && (event.target as Element).closest('[data-cell-editing=true]'))return;event.preventDefault();event.stopPropagation();if(event.button===0 && !busy){consumeClick(event.nativeEvent,()=>{const cell=(event.target as Element).closest<HTMLElement>('[data-table-cell]');if(cell && reference.table)tableHandles.current.get(index)?.edit(cell.dataset.tableCell!,event.shiftKey);},!!reference.table);move(event.nativeEvent,index,false,selected!==index);}}}} onClick={event=>{event.stopPropagation();if(id && send && !busy)setSelected(index);}} onKeyDown={event=>{if(event.target===event.currentTarget && (event.key==='Enter' || event.key===' ') && id && send){event.preventDefault();event.stopPropagation();setSelected(index);}}}>
   {!reference.table&&foldBlocks&&(active||!editable)&&!imageCollapsed&&<button className="image-collapse disclosure-button" aria-expanded={true} type="button" aria-label={uiText('images.collapse')} title={uiText('images.collapse')} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.preventDefault();event.stopPropagation();void toggleImage(reference.displayName,true);}}><DisclosureIcon expanded={true}/></button>}
   {imageCollapsed?<button className="image-collapsed-label disclosure-button" aria-expanded={false} type="button" aria-label={uiText('images.expand',{arg0:reference.displayName})} title={uiText('images.expand',{arg0:reference.displayName})} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.preventDefault();event.stopPropagation();void toggleImage(reference.displayName,false);}}><DisclosureIcon expanded={false}/>{uiText('images.editorToken',{arg0:reference.displayName})}</button>:reference.table?.collapsed?<button className="table-collapsed-label disclosure-button" aria-expanded={false} disabled={busy} aria-label={uiText('tables.expand',{arg0:reference.table.name})} title={uiText('tables.expand',{arg0:reference.table.name})} onPointerDown={event=>{event.preventDefault();event.stopPropagation();}} onClick={event=>{event.stopPropagation();void toggleTable(index,false);}}><DisclosureIcon expanded={false}/>{uiText('images.editorToken',{arg0:reference.table.name})}</button>:reference.table?<TableObject previewData={preview?.index===index?preview.placement.data:undefined} ref={handle=>{if(handle)tableHandles.current.set(index,handle);else tableHandles.current.delete(index);}} table={reference.table} width={rect.width} height={rect.height} index={index} active={active} toolsHost={active?tableDock:null} editable={!!id && !!send} images={images} activate={()=>setSelected(index)} finishEditing={()=>setSelected(null)} preview={size=>setPreview(size?{index,placement:{layout:rect.layout,...size}}:null)} save={(data,expected)=>saveTable(index,data,expected)}/>:<ImageGallery images={[image]} onIntrinsic={size=>setIntrinsic(old=>old[reference.assetId]?.width===size.width && old[reference.assetId]?.height===size.height?old:{...old,[reference.assetId]:size})}/>}
  </div>;
 };
 const taskSaving=useRef(false);
 const taskCheck=(task:NonNullable<Paragraph['task']>,label:string)=><input type="checkbox" className="markdown-task-check" checked={task.checked} disabled={!id || !send || busy} aria-label={uiText('markdown.task',{arg0:label})} title={uiText('markdown.task',{arg0:label})} data-drawing-surface="task" onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onChange={()=>{
  if(!id || !send || taskSaving.current)return;
  const before=latest.current;if(before[task.offset]!== (task.checked?'x':' ') && !(task.checked && before[task.offset]==='X'))return;
  taskSaving.current=true;setBusy(true);setError('');
  void (async()=>{try{await prepare?.();await send({kind:'edit',id,field:'content',before,value:before.slice(0,task.offset)+(task.checked?' ':'x')+before.slice(task.offset+1)});}catch(error){setError(String(error));}finally{taskSaving.current=false;setBusy(false);}})();
 }}/>;
 const renderSegment=(segment:Segment,index:number,textOverride?:string,map?:number[],metric?:ParagraphMetric,emptyTail=true):ReactNode=>{
  if(segment.kind==='image')return gallery(segment.index,undefined,true);
  if(segment.kind==='task')return <span key={index} className="rich-image-text">{taskCheck(segment.task!,segment.label ?? '')}</span>;
  const value=textOverride ?? segment.text,offsets=map && segment.sourceMap?map.map(offset=>segment.sourceMap![offset-segment.start!] ?? segment.end!):map ?? segment.sourceMap;
  const className=`rich-image-text${segment.syntaxMarker?' markdown-syntax-marker':''}`,caretHost=emptyTail&&value===''&&segment.start!==undefined;
  const source=segment.start===undefined?{className}:{className,'data-source-start':offsets?.[0] ?? segment.start,'data-source-end':offsets?.at(-1) ?? segment.end,...(offsets?{'data-source-map':JSON.stringify(offsets)}:{}),...(segment.syntaxMarker?{'data-markdown-syntax':syntaxReveal?.markerStyle??'muted'}:{}),...(caretHost?{'data-editor-caret-host':'true'}:{}),...(segment.codeExitAt===undefined?{}:{'data-editor-code-exit-at':segment.codeExitAt})};
  let node:ReactNode=caretHost?<br data-editor-caret-tail="true"/>:value;
  if(segment.strong)node=<strong>{node}</strong>;if(segment.italic)node=<em>{node}</em>;if(segment.deleted)node=<del>{node}</del>;
  if(segment.script==='sup')node=<sup>{node}</sup>;if(segment.script==='sub')node=<sub>{node}</sub>;
  if(segment.kind==='code')node=<code style={{...(metric?{fontFamily:metric.code.family,fontSize:metric.code.size,fontWeight:metric.code.weight,letterSpacing:metric.code.letterSpacing}:{}),...(segment.codeLeft===false?{paddingLeft:0,borderLeftWidth:0,borderTopLeftRadius:0,borderBottomLeftRadius:0}:{}),...(segment.codeRight===false?{paddingRight:0,borderRightWidth:0,borderTopRightRadius:0,borderBottomRightRadius:0}:{})}}>{node}</code>;
  if(segment.kind==='link')node=<a href={segment.href} onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.preventDefault();event.stopPropagation();void openLink(segment.href!);}}>{node}</a>;
  return <span key={index} {...source}>{node}</span>;
 };
 const insetX=compact?0:(textMetrics?.insetX ?? 16),insetY=compact?0:(textMetrics?.insetY ?? 12),insetBottom=compact?0:(textMetrics?.insetBottom ?? 12),textWidth=Math.max(1,width-insetX*2);
 let flowHeight=insetY;
 const rendered:ReactNode[]=blocks.map((block,index)=>{
  if(block.kind==='object'){const rect=geometry[block.index]!,top=flowHeight;if(wrap)flowHeight+=rect.height+4;return <div key={index} className="table-flow-block" style={wrap?{position:'absolute',left:0,top,width:rect.width,height:rect.height}:{width:rect.width}}>{gallery(block.index)}</div>;}
  if(block.kind==='rule'){
   const start=flowHeight;if(wrap)flowHeight+=20;
   return <hr className="markdown-rule" key={index} contentEditable={false} data-source-atomic="true" data-source-start={block.start} data-source-end={block.end} style={wrap?{position:'absolute',left:0,top:start+8,width}:undefined}/>;
  }
  if(block.kind==='table'){
   // A table owns a full-width band. Keep it below intersecting free pictures.
   const cellWidth=Math.max(1,width/block.alignment.length-16),metric=textMetrics?.paragraphs.p,paragraph:Paragraph={kind:'paragraph',tag:'p',segments:[],size:metric?.size ?? 13,lineHeight:metric?.lineHeight ?? 20.8,...(metric?{metric}:{})};
   const heights=wrap?block.rows.map((row,r)=>Math.max(32,...row.map((cell,c)=>{
    const items=cell.map(segment=>({text:segment.text,font:font(paragraph,segment,family),letterSpacing:inlineSpacing(paragraph,segment),extraWidth:inlineChrome(paragraph,segment),...(segment.kind==='image'?{break:'never' as const,extraWidth:geometry[segment.index]!.width}: {})}));
    const slot=`table:${index}:${r}:${c}`,key=JSON.stringify(items);let cached=preparedCache.current.get(slot);if(cached?.key!==key){cached={key,prepared:prepareRichInline(items)};preparedCache.current.set(slot,cached);}
    const result=flowImageText(cached.prepared,cellWidth,0,paragraph.lineHeight,[],cell.map(segment=>segment.kind==='image'?geometry[segment.index]!.height:paragraph.lineHeight));return result.height+12;
   }))):[];
   const height=(tableSizes.key===tableKey?tableSizes.heights[index]:undefined) ?? heights.reduce((sum,h)=>sum+h,0)+2;
   let top=flowHeight;if(wrap){let hit;while((hit=free.find(rect=>rect.x<width && rect.x+rect.width>0 && rect.y<top+height && rect.y+rect.height+8>top)))top=hit.y+hit.height+8;flowHeight=top+height+4;}
   const row=(cells:Segment[][],r:number)=> <tr key={r}>{cells.map((cell,c)=>{const Tag=r===0?'th':'td';return <Tag key={c} style={{textAlign:block.alignment[c]}}>{cell.map((segment,i)=>renderSegment(segment,i,undefined,undefined,metric))}</Tag>;})}</tr>;
   return <table key={index} data-table-block={index} className="markdown-table" style={wrap?{position:'absolute',left:0,top,width,margin:0}:undefined}><thead>{row(block.rows[0]!,0)}</thead><tbody>{block.rows.slice(1).map((cells,r)=>row(cells,r+1))}</tbody></table>;
  }

  if(block.kind==='paragraph'&&(block.tag==='pre'||block.tag==='blockquote')&&!blockExpanded(block)){
   const code=block.tag==='pre',firstCode=block.codeLines?.find(line=>!line.syntaxMarker),first=code?[{kind:'text' as const,text:firstCode?.text ?? '',start:firstCode?.start ?? block.sourceStart ?? 0,end:firstCode?.end ?? block.sourceStart ?? 0}]:(block.quoteLines?.[0] ?? block.segments).filter(segment=>segment.kind==='image'||!segment.syntaxMarker);
   const row=preservedFlowSegments(first.flatMap(segment=>segment.kind==='image'?[{kind:'text' as const,text:uiText('images.editorToken',{arg0:references[segment.index]!.displayName}),start:references[segment.index]!.start,end:references[segment.index]!.end}]:[segment]));
   const contentWidth=Math.max(1,textWidth-(block.metric?.left ?? 0)-(block.metric?.right ?? 0)),available=Math.max(1,contentWidth-24),items:RichInlineItem[]=row.map(segment=>{const f=font(block,segment,family);return segment.kind!=='image'&&segment.flowWhitespace?whitespaceItem(segment,block,family):{text:segment.text,font:f,letterSpacing:inlineSpacing(block,segment),extraWidth:inlineChrome(block,segment)};}),prepared=prepareRichInline(items),result=flowImageText(prepared,available,0,block.lineHeight,[],row.map(()=>block.lineHeight)),line=result.lines[0],Tag=block.tag;
   const fragments=line?.fragments.map((fragment,i)=>{const segment=row[fragment.itemIndex]!,value=segment.kind!=='image'&&segment.flowWhitespace?segment.text:fragment.text,map=segment.kind!=='image'&&segment.start!==undefined?preformattedSourceMap(segment.text,value,segment.start,0).offsets:undefined;return <span key={i} style={{marginLeft:fragment.gapBefore}}>{renderSegment(segment,i,value,map,block.metric)}</span>;});
   const codeLine=code?layoutNextLine(prepareWithSegments(firstCode?.text ?? '',font(block,first[0]!,family),{whiteSpace:'pre-wrap',letterSpacing:block.metric?.letterSpacing ?? 0}),{segmentIndex:0,graphemeIndex:0},available):null,codeContent=code?renderSegment(first[0]!,0,codeLine?.text ?? '',preformattedSourceMap(firstCode?.text ?? '',codeLine?.text ?? '',firstCode?.start ?? block.sourceStart ?? 0,0).offsets,block.metric):null;
   const top=flowHeight+(block.metric?.before ?? 0);if(wrap)flowHeight=top+block.lineHeight+(block.metric?.after ?? 4);
   return <Tag className={`rich-text-paragraph rich-text-inset markdown-folded-block ${wrap?'rich-folded-flow':''}`} data-md-kind={block.tag} data-block-kind={code?'code':'quote'} data-block-key={blockKey(block)} data-collapsed="true" key={index} style={{fontFamily:block.metric?.family,fontSize:block.size,fontWeight:block.metric?.weight,letterSpacing:block.metric?.letterSpacing,lineHeight:`${block.lineHeight}px`,minHeight:block.lineHeight,...(wrap?{position:'absolute',left:insetX,top:top-(block.metric?.top ?? 0),width:contentWidth,height:block.lineHeight}:{})}}><span className="rich-flow-line" style={{position:'relative',left:0,top:0,width:available,height:block.lineHeight,lineHeight:`${block.lineHeight}px`}}>{code?codeContent:fragments?.length?fragments:renderSegment(row[0] ?? {kind:'text',text:'',start:block.sourceStart ?? 0,end:block.sourceStart ?? 0},0,undefined,undefined,block.metric)}</span>{blockToggle(block)}</Tag>;
  }
  if(block.kind==='gap'){
   const metric=textMetrics?.paragraphs.p,lineHeight=metric?.lineHeight ?? 20.8,style={fontFamily:metric?.family,fontSize:metric?.size ?? 13,fontWeight:metric?.weight,letterSpacing:metric?.letterSpacing,lineHeight:`${lineHeight}px`,minHeight:`${lineHeight}px`},content=renderSegment({kind:'text',text:'',start:block.start,end:block.end,...(block.codeExitAt===undefined?{}:{codeExitAt:block.codeExitAt})},0,undefined,undefined,metric);
   if(!wrap)return <p className="paragraph-gap rich-text-paragraph rich-text-inset" data-md-kind="p" data-source-start={block.start} data-source-end={block.end} data-editor-code-exit-at={block.codeExitAt} key={index} style={style}>{content}</p>;
   flowHeight+=metric?.before ?? 0;const start=flowHeight,height=Math.max(lineHeight,textMetrics?.gap ?? 10),left=insetX+(metric?.left ?? 0),lineWidth=Math.max(1,textWidth-(metric?.left ?? 0)-(metric?.right ?? 0));flowHeight+=height+(metric?.after ?? 4);
   return <div className="paragraph-gap rich-flow-paragraph" data-md-kind="p" data-source-start={block.start} data-source-end={block.end} data-editor-code-exit-at={block.codeExitAt} key={index} style={{...style,position:'absolute',left:0,top:start,width,height}}><span className="rich-flow-line" style={{left,top:0,width:lineWidth,height:lineHeight,lineHeight:`${lineHeight}px`}}>{content}</span></div>;
  }
  if(block.tag==='blockquote'){
   const quoteLines=block.quoteLines ?? [block.segments],typography={fontFamily:block.metric?.family,fontSize:block.size,fontWeight:block.metric?.weight,letterSpacing:block.metric?.letterSpacing,lineHeight:`${block.lineHeight}px`};
   if(!wrap)return <blockquote className={`rich-text-paragraph rich-quote-group ${quoteLines.every(line=>line.every(segment=>segment.kind!=='image'))?'rich-text-inset':''}`} data-md-kind="blockquote" data-block-kind="quote" data-block-key={blockKey(block)} data-collapsed="false" key={index} style={{...typography,minHeight:`${quoteLines.length*block.lineHeight}px`}}>{quoteLines.map((line,row)=><div className="rich-quote-line" key={row} style={{minHeight:block.lineHeight,lineHeight:`${block.lineHeight}px`}}>{preservedFlowSegments(line,false).map((segment,i)=>renderSegment(segment,i,undefined,undefined,block.metric))}</div>)}{blockToggle(block)}</blockquote>;
   flowHeight+=block.metric?.before ?? 0;const start=flowHeight,contentLeft=insetX+(block.metric?.left ?? 0),contentWidth=Math.max(1,textWidth-(block.metric?.left ?? 0)-(block.metric?.right ?? 0)),contentFree=free.map(rect=>({...rect,x:rect.x-contentLeft}));
   const rows=quoteLines.map((segments,row)=>{
    const textSegments=preservedFlowSegments(segments),items:RichInlineItem[]=textSegments.map(segment=>{
     const f=font(block,segment,family);if(segment.kind!=='image')return segment.flowWhitespace?whitespaceItem(segment,block,family):{text:segment.text,font:f,letterSpacing:inlineSpacing(block,segment),extraWidth:inlineChrome(block,segment)};
     return {text:'\uFFFC',font:f,break:'never',extraWidth:geometry[segment.index]!.width+8-measureNaturalWidth(prepareWithSegments('\uFFFC',f))};
    });
    const slot=`quote:${index}:${row}`,key=JSON.stringify(items);let cached=preparedCache.current.get(slot);if(cached?.key!==key){cached={key,prepared:prepareRichInline(items)};preparedCache.current.set(slot,cached);}
    const top=flowHeight,result=flowImageText(cached.prepared,Math.max(1,contentWidth-(foldBlocks?24:0)),top,block.lineHeight,contentFree,textSegments.map(segment=>segment.kind==='image'?geometry[segment.index]!.height+(captions[segment.index] ?? 0):block.lineHeight)),emptyIndex=textSegments.findIndex(segment=>segment.kind!=='image'&&segment.start!==undefined&&segment.text===''),emptySegment=emptyIndex<0?undefined:textSegments[emptyIndex];
    if(!result.lines.length){result.lines.push({x:0,y:top,width:contentWidth,height:block.lineHeight,fragments:[]});result.height=top+block.lineHeight;}
    flowHeight=result.height;const sourceCursors=new Map<number,number>();
    return <div className="rich-quote-line" key={row} style={{position:'relative',height:result.height-top,minHeight:block.lineHeight,lineHeight:`${block.lineHeight}px`}}>{result.lines.map((line,lineIndex)=><span className="rich-flow-line" key={lineIndex} style={{left:line.x,top:line.y-top,width:line.width,height:line.height,lineHeight:`${line.height}px`}}>{line.fragments.map((fragment,i)=>{const segment=textSegments[fragment.itemIndex]!,value=segment.kind!=='image'&&segment.flowWhitespace?segment.text:fragment.text;let map:number[]|undefined;if(segment.kind!=='image'&&segment.start!==undefined){const mapped=preformattedSourceMap(segment.text,value,segment.start,sourceCursors.get(fragment.itemIndex) ?? 0);sourceCursors.set(fragment.itemIndex,mapped.next);map=mapped.offsets;}return <span key={i} style={{marginLeft:fragment.gapBefore,...(segment.kind!=='image'&&segment.flowWhitespace?{width:fragment.occupiedWidth}:{})}}>{renderSegment(segment,i,value,map,block.metric)}</span>;})}{emptySegment&&lineIndex===result.lines.length-1&&!line.fragments.some(fragment=>fragment.itemIndex===emptyIndex)&&<span key="empty-source">{renderSegment(emptySegment,emptyIndex,undefined,undefined,block.metric)}</span>}</span>)}</div>;
   });
   const height=flowHeight-start;flowHeight+=block.metric?.after ?? 4;
   return <blockquote className="rich-quote-group rich-quote-flow" data-md-kind="blockquote" data-block-kind="quote" data-block-key={blockKey(block)} data-collapsed="false" key={index} style={{...typography,position:'absolute',left:insetX,top:start-(block.metric?.top ?? 0),width:contentWidth,height}}>{rows}{blockToggle(block)}</blockquote>;
  }
  if(!wrap){const Tag=block.tag==='p' && references.length?'div':block.tag,nativeContent=(block.tag==='pre'?block.segments:preservedFlowSegments(block.segments,false)).map((s,i)=>renderSegment(s,i,undefined,undefined,block.metric,block.tag!=='pre'||i===block.segments.length-1));return <Tag className={`rich-text-paragraph ${!block.segments.some(segment=>segment.kind==='image')?'rich-text-inset':''} ${block.task?'md-task':block.prefix?'md-list':''} ${block.rule?'markdown-rule-revealed':''}`} data-md-kind={block.tag} data-block-kind={block.tag==='pre'?'code':undefined} data-block-key={block.tag==='pre'?blockKey(block):undefined} data-collapsed={block.tag==='pre'?false:undefined} key={index} style={{fontFamily:block.metric?.family,fontSize:block.size,letterSpacing:block.metric?.letterSpacing,lineHeight:`${block.lineHeight}px`,minHeight:`${block.lineHeight*(block.tag==='pre'?Math.max(1,block.codeLines?.length ?? 1):1)}px`}}>{!block.sourcePrefix && block.task && taskCheck(block.task,block.segments.map(segment=>segment.text).join(''))}{!block.sourcePrefix && block.prefix && <span>{block.prefix} </span>}{block.tag==='pre'&&foldBlocks?<span className="markdown-block-content">{nativeContent}</span>:nativeContent}{block.tag==='pre'&&blockToggle(block)}</Tag>;}
  flowHeight+=block.metric?.before ?? 0;
  const contentLeft=insetX+(block.metric?.left ?? 0),contentWidth=Math.max(1,textWidth-(block.metric?.left ?? 0)-(block.metric?.right ?? 0)),contentFree=free.map(rect=>({...rect,x:rect.x-contentLeft}));
  if(block.tag==='pre'){
   const start=flowHeight,lines:{line:ImageTextLine;maps:number[][];syntaxMarker:boolean}[]=[],f=font(block,block.segments[0]!,family);
   block.codeLines!.forEach(({text:source,start:sourceOffset,syntaxMarker=false},lineIndex)=>{const key=JSON.stringify([source,f]),slot=`${index}:${lineIndex}`;let cached=preparedCode.current.get(slot);if(cached?.key!==key){cached={key,prepared:prepareWithSegments(source,f,{whiteSpace:'pre-wrap',letterSpacing:block.metric?.letterSpacing ?? 0})};preparedCode.current.set(slot,cached);}const result=routeCodeLine(cached.prepared,Math.max(1,contentWidth-(foldBlocks?24:0)),flowHeight,block.lineHeight,contentFree);if(!result.lines.length)result.lines.push({x:0,y:flowHeight,width:contentWidth,height:block.lineHeight,fragments:[{itemIndex:0,text:'',gapBefore:0,occupiedWidth:0,start:{segmentIndex:0,graphemeIndex:0},end:{segmentIndex:0,graphemeIndex:0}}]});let from=0;for(const line of result.lines){const maps=line.fragments.map(fragment=>{const mapped=preformattedSourceMap(source,fragment.text,sourceOffset,from);from=mapped.next;return mapped.offsets;});lines.push({line,maps,syntaxMarker});}flowHeight=result.height;});
   const end=flowHeight;flowHeight+=block.metric?.after ?? 4;
   return <pre className="rich-flow-paragraph rich-code-flow" data-md-kind={block.tag} data-block-kind="code" data-block-key={blockKey(block)} data-collapsed="false" key={index} style={{position:'absolute',left:0,top:start,width,height:end-start,fontFamily:block.metric?.family,fontWeight:block.metric?.weight,fontSize:block.size,letterSpacing:block.metric?.letterSpacing,lineHeight:`${block.lineHeight}px`}}>{lines.map(({line,maps,syntaxMarker},i)=><span className="rich-flow-line" key={i} style={{left:line.x+contentLeft,top:line.y-start,width:line.width,height:line.height,lineHeight:`${line.height}px`}}>{line.fragments.map((fragment,j)=>renderSegment({kind:'text',text:fragment.text,start:maps[j]![0]!,end:maps[j]!.at(-1)!,syntaxMarker},j,undefined,maps[j],block.metric))}</span>)}{blockToggle(block)}</pre>;
  }
  const textSegments=preservedFlowSegments(!block.sourcePrefix&&block.task?[{kind:'task',text:'\uFFFC',task:block.task,label:block.segments.map(segment=>segment.text).join('')} as Segment,...block.segments]:!block.sourcePrefix&&block.prefix?[{kind:'text',text:block.prefix+' '} as Segment,...block.segments]:block.segments);
  const items:RichInlineItem[]=textSegments.map(segment=>{
   const f=font(block,segment,family);if(segment.kind==='task')return {text:'\uFFFC',font:f,break:'never',extraWidth:(textMetrics?.taskWidth ?? 20)-measureNaturalWidth(prepareWithSegments('\uFFFC',f))};if(segment.kind!=='image')return segment.flowWhitespace?whitespaceItem(segment,block,family):{text:segment.text,font:f,letterSpacing:inlineSpacing(block,segment),extraWidth:inlineChrome(block,segment)};
   const glyph=measureNaturalWidth(prepareWithSegments('\uFFFC',f));return {text:'\uFFFC',font:f,break:'never',extraWidth:geometry[segment.index]!.width+8-glyph};
  });
  const key=JSON.stringify(items);let cached=preparedCache.current.get(index);if(cached?.key!==key){cached={key,prepared:prepareRichInline(items)};preparedCache.current.set(index,cached);}
  const result=flowImageText(cached.prepared,contentWidth,flowHeight,block.lineHeight,contentFree as ImageExclusion[],textSegments.map(segment=>segment.kind==='image'?geometry[segment.index]!.height+(captions[segment.index] ?? 0):block.lineHeight)),start=flowHeight;
  const emptyIndex=textSegments.findIndex(segment=>segment.kind!=='image'&&segment.start!==undefined&&segment.text===''),emptySegment=emptyIndex<0?undefined:textSegments[emptyIndex];
  if(emptySegment&&!result.lines.length){result.lines.push({x:0,y:flowHeight,width:contentWidth,height:block.lineHeight,fragments:[]});result.height=flowHeight+block.lineHeight;}
  flowHeight=result.height+(block.metric?.after ?? 4);
  const sourceCursors=new Map<number,number>();
  const Tag=block.tag==='p'?'div':block.tag;
  return <Tag className={`rich-flow-paragraph ${block.task?'md-task':block.prefix?'md-list':''} ${block.rule?'markdown-rule-revealed':''}`} data-md-kind={block.tag} key={index} style={{position:'absolute',left:0,top:start,width,height:result.height-start,fontFamily:block.metric?.family,fontWeight:block.metric?.weight,fontSize:block.size,letterSpacing:block.metric?.letterSpacing,lineHeight:`${block.lineHeight}px`}}>{result.lines.map((line:ImageTextLine,lineIndex)=><span className="rich-flow-line" key={lineIndex} style={{left:line.x+contentLeft,top:line.y-start,width:line.width,height:line.height,lineHeight:`${line.height}px`}}>{line.fragments.map((fragment,i)=>{const segment=textSegments[fragment.itemIndex]!,value=segment.kind!=='image'&&segment.flowWhitespace?segment.text:fragment.text;let map:number[]|undefined;if(segment.kind!=='image' && segment.start!==undefined){const mapped=preformattedSourceMap(segment.text,value,segment.start,sourceCursors.get(fragment.itemIndex) ?? 0);sourceCursors.set(fragment.itemIndex,mapped.next);map=mapped.offsets;}return <span key={i} style={{marginLeft:fragment.gapBefore,...(segment.kind!=='image'&&segment.flowWhitespace?{width:fragment.occupiedWidth}:{})}}>{renderSegment(segment,i,value,map,block.metric)}</span>;})}{emptySegment&&lineIndex===result.lines.length-1&&!line.fragments.some(fragment=>fragment.itemIndex===emptyIndex)&&<span key="empty-source">{renderSegment(emptySegment,emptyIndex,undefined,undefined,block.metric)}</span>}</span>)}</Tag>;
 });
 const extent=Math.max(wrap?flowHeight+insetBottom:0,...geometry.filter(g=>floating(g.layout)).map(g=>g.y+g.height+4));
 const hover=(event:{target:EventTarget;clientX:number;clientY:number})=>{
  if(gesture.current){setHovered(null);return;}
  if(event.target instanceof Element && event.target.closest('button,.image-resize-grip')){setHovered(null);return;}
  const target=event.target instanceof Element?event.target.closest<HTMLElement>('.image-placement'):null;let next=target && host.current?.contains(target)?Number(target.dataset.imageIndex):null;
  if(next===null)for(const [index,frame] of [...frames.current].reverse()){if(geometry[index]?.layout!=='underlay')continue;const rect=frame.getBoundingClientRect();if(event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom){next=index;break;}}
  setHovered(current=>next===null?null:current?.index===next?current:{index:next,x:event.clientX,y:event.clientY,name:names[next]!});
 };
 return <><div ref={host} className={`kkb-markdown ${references.length?'markdown-with-images':'markdown'} rich-image-body ${wrap?'has-free-images':''}`} title={hovered?'':undefined} style={{minHeight:Math.max(extent,objectBoundary.height) || undefined,}} onPointerEnter={hover} onPointerMove={hover} onPointerLeave={()=>setHovered(null)} onClick={event=>{
  if(!foldBlocks||!(event.target instanceof Element)||event.target.closest('button,a,.image-placement,.editable-table'))return;
  const element=event.target.closest<HTMLElement>('[data-block-key]');if(!element||element.dataset.collapsed!=='true')return;
  const block=blocks.find((item):item is Paragraph=>item.kind==='paragraph'&&blockKey(item)===element.dataset.blockKey);
  if(block)void setBlock(block,false);
 }}>
  <div ref={fallbackDock} className="table-floating-dock" data-floating-object-tools="true"/>
  {references.length>0 && <div data-body-object-boundary="true" aria-hidden="true" style={{position:'absolute',left:0,top:0,width:objectBoundary.width,height:objectBoundary.height,pointerEvents:'none'}}/>}
  <div className="rich-image-flow">{rendered}</div>
  {geometry.map((rect,index)=>floating(rect.layout)?gallery(index):null)}
  {selected!==null && geometry[selected] && !references[selected]?.table?.collapsed && !foldedImages.has(references[selected]!.displayName) && <div className={`image-edit-controls ${references[selected]?.table?'table-edit-controls':''}`} data-image-controls={selected} style={{position:'absolute',left:floating(geometry[selected]!.layout)?geometry[selected]!.x:actual(selected).x,top:floating(geometry[selected]!.layout)?geometry[selected]!.y:actual(selected).y,width:geometry[selected]!.width,height:geometry[selected]!.height,zIndex:1000001,pointerEvents:'none','--image-height':`${geometry[selected]!.height}px`} as CSSProperties}>{editingControls(selected,true)}</div>}
  <ImageHoverHint point={hovered}/>
  <span ref={insertionLine} className="flow-image-caret" hidden aria-hidden="true"/>
  <MessageNotice text={error}/>
 </div>{tableDock && selected!==null && !references[selected]?.table?.collapsed && createPortal(<div className="table-layout-tools">{editingControls(selected)}</div>,tableDock)}</>;
}
