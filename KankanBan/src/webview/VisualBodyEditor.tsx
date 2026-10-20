import {forwardRef,useImperativeHandle,useLayoutEffect,useRef,useState,type ReactNode,type ClipboardEvent,type FocusEventHandler,type PointerEventHandler,type KeyboardEventHandler,type ClipboardEventHandler,type DragEventHandler} from 'react';
import {Markdown} from './Markdown.tsx';
import {emptyTableMarkup,nameInsertedTables} from '../core/table-markdown.ts';
import {nameInsertedImages} from '../core/image-identity.ts';
import {mapMarkdownEditorOffset} from './markdown-editor-model.ts';
import {formattedDOMRange,formattedSnapshot,sameFormattedSnapshot,setFormattedDOMRange,formattedCaretRect,formattedOffsetAtPoint,formattedExcluded,formattedRangeIncludesSyntax,removeFormattedAnchors,replaceFormattedSource,deleteFormattedSource,selectedFormattedSource,selectedFormattedText,type FormattedRange,type FormattedSnapshot} from './formatted-editor-model.ts';
import {useMarkdownEditorOptions} from './MarkdownEditorPreferences.ts';
import {markdownSyntaxRevealKey,type MarkdownSyntaxReveal} from './markdown-syntax-reveal.ts';
import {autoCloseCodeFence} from './markdown-code-fence.ts';
import {enterMarkdownBlock} from './markdown-block-enter.ts';
import {indentFencedCode} from './markdown-code-indentation.ts';
import {wasTabFocusGuarded} from './tab-focus-guard.ts';
import {toggleMarkdownHeading} from './markdown-heading.ts';
import {formatShortcutMark} from './markdown-format-shortcut.ts';
import {normalizeAdjacentMarkdown} from '../core/markdown-adjacent-formatting.ts';
import {createEditorCaretFollower,type EditorCaretFollower} from './editor-caret-visibility.ts';
import type {CardImage} from '../core/types.ts';
import type {Request} from './controller.ts';
import './visual-body-editor.css';

export type VisualBodyObject={raw:string;kind:'image'|'table'|'unknown';name:string};
export type VisualObjectPointer=VisualBodyObject & {start:number;end:number;event:PointerEvent};
export type VisualBodyEditorProps={value:string;onChange:(value:string)=>void;active?:boolean|undefined;id?:string|undefined;send?:((request:Request)=>Promise<unknown>)|undefined;prepare?:(()=>Promise<unknown>)|undefined;onBlur?:FocusEventHandler<HTMLDivElement>|undefined;onPointerDown?:PointerEventHandler<HTMLDivElement>|undefined;onKeyDown?:KeyboardEventHandler<HTMLDivElement>|undefined;onPaste?:ClipboardEventHandler<HTMLDivElement>|undefined;onDrop?:DragEventHandler<HTMLDivElement>|undefined;disabled?:boolean|undefined;placeholder?:string|undefined;'aria-label'?:string|undefined;className?:string|undefined;autoFocus?:boolean|undefined;initialSourceOffset?:number|undefined;images?:CardImage[]|undefined;renderObject?:((object:VisualBodyObject)=>ReactNode)|undefined;onObjectPointerDown?:((object:VisualObjectPointer)=>void)|undefined};
type Adapter={source:string;range:FormattedRange;snapshot:FormattedSnapshot;editable:boolean;restore:()=>void;selectionChanged:()=>void;insert:(raw:string)=>void};
const adapters=new WeakMap<HTMLElement,Adapter>(),clipboardType='application/x-kankanban-markdown';
const emptyRange:FormattedRange={start:0,end:0,backward:false,inside:false};
export function getVisualEditorSelection(host:HTMLElement):{beforeContent:string;offset:number;end:number;backward:boolean;inside:boolean}{
 const adapter=adapters.get(host);if(!adapter)return {beforeContent:'',offset:0,end:0,backward:false,inside:false};
 const current=formattedSnapshot(host);if(!sameFormattedSnapshot(current,adapter.snapshot)){const range=formattedDOMRange(host,adapter.range);if(range.inside){adapter.range=range;adapter.snapshot=current;}}
 const {range}=adapter;return {beforeContent:adapter.source,offset:range.start,end:range.end,backward:range.backward,inside:range.inside};
}
export function setVisualEditorSelection(host:HTMLElement,start:number,end=start,backward=false):void{const adapter=adapters.get(host);if(!adapter)return;const clamp=(value:number)=>Math.max(0,Math.min(adapter.source.length,Number.isFinite(value)?value:0));adapter.range={start:clamp(Math.min(start,end)),end:clamp(Math.max(start,end)),backward,inside:true};adapter.restore();adapter.selectionChanged();}
export function focusVisualEditor(host:HTMLElement,offset?:number):void{if(offset!==undefined)setVisualEditorSelection(host,offset);host.focus({preventScroll:true});}
export const visualEditorCaretRect=(host:HTMLElement,offset:number):DOMRect|null=>{const adapter=adapters.get(host);return adapter?formattedCaretRect(host,adapter.source,offset):null;};
export function visualEditorCaretFromPoint(host:HTMLElement,x:number,y:number):{offset:number;rect:DOMRect}|null{const doc=host.ownerDocument as Document & {caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null;caretRangeFromPoint?:(x:number,y:number)=>Range|null},caret=doc.caretPositionFromPoint?.(x,y),range=caret?null:doc.caretRangeFromPoint?.(x,y),node=caret?.offsetNode??range?.startContainer;if(!node)return null;const offset=formattedOffsetAtPoint(host,node,caret?.offset??range?.startOffset??0);if(offset===null)return null;const rect=visualEditorCaretRect(host,offset);return rect?{offset,rect}:null;}
export function insertVisualEditorMarkup(host:HTMLElement,raw:string):void{const adapter=adapters.get(host);if(adapter?.editable)adapter.insert(raw);}
type HistoryEntry={source:string;range:FormattedRange};
type Composition={source:string;range:FormattedRange;element:HTMLElement;text:string;version:number};
const targetExcluded=(event:Event,host:HTMLElement)=>event.target instanceof Element&&event.target!==host&&!!event.target.closest(formattedExcluded);
/** Reading and editing share the Markdown/RichImageBody layout and object flow. */
export const VisualBodyEditor=forwardRef<HTMLDivElement,VisualBodyEditorProps>(function VisualBodyEditor(props,ref){
 const options=useMarkdownEditorOptions(),latestOptions=useRef(options);latestOptions.current=options;
 const caretFollower=useRef<EditorCaretFollower|null>(null);
 const latest=useRef(props),host=useRef<HTMLDivElement>(null),[shown,setShown]=useState(props.value),[generation,setGeneration]=useState(0),[syntaxReveal,setSyntaxReveal]=useState<MarkdownSyntaxReveal|undefined>(undefined),presentationKey=useRef(''),pointerSelecting=useRef(false),revealSync=useRef<()=>void>(()=>{}),emitted=useRef<string|null>(null),version=useRef(0),composing=useRef<Composition|null>(null),deferred=useRef<{source:string;version:number}|null>(null),pending=useRef(false),adapter=useRef<Adapter|null>(null),mounted=useRef(false);
 const history=useRef<{entries:HistoryEntry[];index:number}>({entries:[{source:props.value,range:{...emptyRange}}],index:0});latest.current=props;useImperativeHandle(ref,()=>host.current!,[]);
 const currentRange=():FormattedRange=>{const element=host.current;if(element){getVisualEditorSelection(element);return {...adapter.current!.range};}return {...emptyRange};};
 const syncPresentation=()=>{
  const current=adapter.current;if(!current||composing.current||pointerSelecting.current)return;
  const settings=latestOptions.current,next=latest.current.active!==false&&!latest.current.disabled&&current.range.inside?{start:current.range.start,end:current.range.end,backward:current.range.backward,scope:settings.revealScope,selection:settings.revealSelection,markerStyle:settings.markerStyle,revealCodeFences:settings.revealCodeFences}:undefined;
  const key=markdownSyntaxRevealKey(current.source,next);if(key===presentationKey.current)return;
  presentationKey.current=key;if(host.current&&formattedDOMRange(host.current,current.range).inside)pending.current=true;setSyntaxReveal(next);
 };
 revealSync.current=syncPresentation;
 const publish=(source:string,range:FormattedRange,record=true,normalize=true)=>{
  const current=adapter.current,element=host.current;if(!current||!element)return;
  if(record&&normalize&&latestOptions.current.mergeAdjacentFormatting&&!composing.current){const normalized=normalizeAdjacentMarkdown(current.source,source,range);source=normalized.value;range=normalized.range;}
  const same=source===current.source;
  if(record){const state=history.current;state.entries[state.index]!.range=currentRange();if(state.entries[state.index]!.source!==source){state.entries=state.entries.slice(0,state.index+1);state.entries.push({source,range:{...range}});state.index=state.entries.length-1;while(state.entries.length>101||state.entries.length>2&&state.entries.reduce((sum,entry)=>sum+entry.source.length*2,0)>8*1024*1024){state.entries.shift();state.index--;}}}
  removeFormattedAnchors(element);current.source=source;current.range={...range};pending.current=true;setShown(source);syncPresentation();if(same)queueMicrotask(()=>{if(mounted.current&&adapter.current){adapter.current.restore();pending.current=false;}});
  if(source!==latest.current.value){emitted.current=source;version.current++;latest.current.onChange(source);}
  caretFollower.current?.request();
 };
 const replace=(inserted:string,range=currentRange())=>{
  const current=adapter.current;if(!current?.editable)return;
  const result=replaceFormattedSource(current.source,range,inserted,!host.current||!formattedRangeIncludesSyntax(host.current,range));publish(result.value,result.range);
 };
 const insert=(raw:string)=>{const current=adapter.current;if(!current?.editable)return;const range=currentRange(),surrounding=current.source.slice(0,range.start)+current.source.slice(range.end);if(raw.includes('<image'))raw=nameInsertedImages(raw,surrounding);if(raw.includes('<table')||raw.includes('|'))raw=nameInsertedTables(raw,surrounding);replace(raw,range);};
 const restoreHistory=(redo:boolean)=>{if(!adapter.current?.editable||composing.current)return;const state=history.current,index=state.index+(redo?1:-1);if(index<0||index>=state.entries.length)return;state.entries[state.index]!.range=currentRange();state.index=index;const entry=state.entries[index]!;publish(entry.source,entry.range,false);};
 const format=(mark:string)=>{const current=adapter.current;if(!current?.editable)return;const result=formatShortcutMark(current.source,currentRange(),mark);if(result.value!==current.source)publish(result.value,result.range);else{current.range=result.range;current.restore();syncPresentation();}};
 const heading=(level:1|2|3)=>{const current=adapter.current;if(!current?.editable)return;const result=toggleMarkdownHeading(current.source,currentRange(),level);if(result.value!==current.source)publish(result.value,result.range);};
 const deletion=(back:boolean)=>{const current=adapter.current,element=host.current;if(!current?.editable||!element)return;const result=deleteFormattedSource(element,current.source,currentRange(),back,latestOptions.current.revealScope==='none');if(result.value!==current.source)publish(result.value,result.range,true,!result.hiddenUnwrapped);};
 const enter=(soft=false)=>{const current=adapter.current;if(!current?.editable)return;const result=enterMarkdownBlock(current.source,currentRange(),latestOptions.current.autoContinueBlocks&&!soft);if(result.value!==current.source)publish(result.value,result.range);};
 const keydown=useRef<(event:KeyboardEvent)=>void>(()=>{});keydown.current=event=>{
  const element=host.current,current=adapter.current;if(!element||!current?.editable||targetExcluded(event,element)||composing.current||event.isComposing||event.defaultPrevented&&!(event.key==='Tab'&&wasTabFocusGuarded(event)))return;const modifier=event.ctrlKey||event.metaKey,key=event.key.toLowerCase();
  if(event.key==='Tab'&&!modifier&&!event.altKey){event.preventDefault();event.stopPropagation();const result=indentFencedCode(current.source,currentRange(),latestOptions.current.indentSize,event.shiftKey);if(result.value!==current.source)publish(result.value,result.range);return;}
  if(modifier&&!event.altKey&&!event.shiftKey&&['1','2','3'].includes(key)){event.preventDefault();event.stopPropagation();if(latestOptions.current.formatShortcuts)heading(Number(key) as 1|2|3);return;}
  if(modifier&&!event.altKey&&(!event.shiftKey&&['b','i','`'].includes(key)||event.shiftKey&&key==='x'||key==='='||event.shiftKey&&(key==='+'||event.code==='Equal'))){event.preventDefault();event.stopPropagation();if(latestOptions.current.formatShortcuts)format(key==='b'?'strong':key==='i'?'em':key==='x'?'strike':key==='`'?'code':event.shiftKey?'sup':'sub');return;}
  if(modifier&&['z','y'].includes(key)){event.preventDefault();event.stopPropagation();restoreHistory(key==='y'||event.shiftKey);return;}
  if(modifier&&key==='a'){event.preventDefault();setVisualEditorSelection(element,0,current.source.length);return;}
  if(modifier&&key==='t'&&!event.shiftKey&&!event.altKey){event.preventDefault();event.stopPropagation();insert(emptyTableMarkup(current.source));return;}
  if(event.key==='Enter'&&!modifier&&!event.altKey){event.preventDefault();enter(event.shiftKey);return;}if(event.key==='Backspace'||event.key==='Delete'){event.preventDefault();deletion(event.key==='Backspace');}
 };
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;mounted.current=true;
  const current:Adapter={source:latest.current.value,range:{...emptyRange},snapshot:formattedSnapshot(element),editable:latest.current.active!==false&&!latest.current.disabled,restore(){current.snapshot=setFormattedDOMRange(element,current.source,current.range);},selectionChanged:()=>revealSync.current(),insert:raw=>insert(raw)};adapter.current=current;adapters.set(element,current);
  const follower=createEditorCaretFollower(element,()=>formattedCaretRect(element,current.source,current.range.backward?current.range.start:current.range.end),()=>latestOptions.current.followCaret&&current.editable&&!composing.current);caretFollower.current=follower;
  const before=(event:InputEvent)=>{if(!current.editable||targetExcluded(event,element)||event.defaultPrevented||composing.current||event.isComposing)return;if(event.inputType==='historyUndo'||event.inputType==='historyRedo'){event.preventDefault();restoreHistory(event.inputType==='historyRedo');return;}if(['insertText','insertReplacementText','insertFromPaste'].includes(event.inputType)){
   event.preventDefault();const range=currentRange(),completion=event.inputType==='insertText'&&latestOptions.current.autoCloseCodeFences?autoCloseCodeFence(current.source,range.start,range.end,event.data??''):null;
   if(completion)publish(completion.value,{...range,start:completion.offset,end:completion.offset,backward:false});else replace(event.data??'',range);return;
  }if(['insertParagraph','insertLineBreak'].includes(event.inputType)){event.preventDefault();enter(event.inputType==='insertLineBreak');return;}if(event.inputType.startsWith('delete')){event.preventDefault();deletion(event.inputType.includes('Backward'));}};
  const start=(event:CompositionEvent)=>{if(!current.editable||targetExcluded(event,element))return;const selection=element.ownerDocument.getSelection(),parent=selection?.anchorNode?.nodeType===1?selection.anchorNode as Element:selection?.anchorNode?.parentElement,fragment=parent?.closest<HTMLElement>('[data-source-start]')??element;composing.current={source:current.source,range:currentRange(),element:fragment,text:fragment.textContent??'',version:version.current};};
  const end=(event:CompositionEvent)=>{const composition=composing.current;if(!composition)return;composing.current=null;let data=event.data;if(!data&&composition.element.textContent!==composition.text){const before=composition.text,after=composition.element.textContent??'';let from=0;while(from<before.length&&from<after.length&&before[from]===after[from])from++;let oldEnd=before.length,newEnd=after.length;while(oldEnd>from&&newEnd>from&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}data=after.slice(from,newEnd);}
   setGeneration(old=>old+1);if(data){const result=replaceFormattedSource(composition.source,composition.range,data);publish(result.value,result.range);}else if(deferred.current&&deferred.current.version===version.current){current.source=deferred.current.source;setShown(current.source);pending.current=true;}else{setShown(current.source);pending.current=true;}deferred.current=null;revealSync.current();
  };
  const selectionChanged=()=>{if(pending.current||composing.current)return;const range=formattedDOMRange(element,current.range);if(range.inside){current.range=range;current.snapshot=formattedSnapshot(element);revealSync.current();}};
  const pointerStart=(event:PointerEvent)=>{if(current.editable&&!targetExcluded(event,element))pointerSelecting.current=true;};
  const pointerEnd=()=>{if(!pointerSelecting.current)return;pointerSelecting.current=false;selectionChanged();};
  const key=(event:KeyboardEvent)=>keydown.current(event);element.addEventListener('beforeinput',before,true);element.addEventListener('compositionstart',start);element.addEventListener('compositionend',end);element.addEventListener('keydown',key);element.addEventListener('pointerdown',pointerStart);element.ownerDocument.addEventListener('selectionchange',selectionChanged);element.ownerDocument.addEventListener('pointerup',pointerEnd);element.ownerDocument.addEventListener('pointercancel',pointerEnd);element.ownerDocument.defaultView?.addEventListener('blur',pointerEnd);
  if(latest.current.initialSourceOffset!==undefined)setVisualEditorSelection(element,latest.current.initialSourceOffset);if(latest.current.autoFocus&&current.editable)element.focus({preventScroll:true});
  return()=>{follower.dispose();caretFollower.current=null;mounted.current=false;adapters.delete(element);adapter.current=null;element.removeEventListener('beforeinput',before,true);element.removeEventListener('compositionstart',start);element.removeEventListener('compositionend',end);element.removeEventListener('keydown',key);element.removeEventListener('pointerdown',pointerStart);element.ownerDocument.removeEventListener('selectionchange',selectionChanged);element.ownerDocument.removeEventListener('pointerup',pointerEnd);element.ownerDocument.removeEventListener('pointercancel',pointerEnd);element.ownerDocument.defaultView?.removeEventListener('blur',pointerEnd);};
 },[]);
 useLayoutEffect(()=>{const current=adapter.current;if(!current)return;current.editable=props.active!==false&&!props.disabled;current.insert=raw=>insert(raw);if(pending.current&&!composing.current){current.restore();pending.current=false;}revealSync.current();},[shown,generation,syntaxReveal,props.active,props.disabled,options]);
 useLayoutEffect(()=>{const current=adapter.current;if(!current)return;if(props.value===emitted.current||props.value===current.source)return;if(composing.current){deferred.current={source:props.value,version:version.current};return;}const previous=current.source,range=currentRange();current.source=props.value;current.range={...range,start:mapMarkdownEditorOffset(previous,props.value,range.start),end:mapMarkdownEditorOffset(previous,props.value,range.end)};history.current={entries:[{source:props.value,range:{...current.range}}],index:0};emitted.current=null;setShown(props.value);pending.current=range.inside;revealSync.current();},[props.value]);
 const copy=(event:ClipboardEvent<HTMLDivElement>,cut=false)=>{const current=adapter.current;if(!current||targetExcluded(event.nativeEvent,host.current!))return;const range=currentRange();if(range.start===range.end)return;event.preventDefault();const raw=formattedRangeIncludesSyntax(host.current!,range)?current.source.slice(range.start,range.end):selectedFormattedSource(current.source,range);event.clipboardData.setData('text/plain',options.copyFormat==='plain'?selectedFormattedText(host.current!,current.source,range):raw);event.clipboardData.setData(clipboardType,raw);if(cut&&current.editable)replace('',range);};
 return <div ref={host} className={`visual-body-editor ${props.className??''}`} data-markdown-editor="true" data-visual-editor="true" data-visual-active={props.active!==false} data-empty={shown.length===0} role={props.active!==false?'textbox':undefined} aria-label={props['aria-label']} aria-multiline={props.active!==false?true:undefined} aria-disabled={props.disabled} contentEditable={props.active===false?undefined:!props.disabled} suppressContentEditableWarning spellCheck={options.spellcheck} tabIndex={props.disabled?-1:0} onBlur={props.onBlur} onPointerDown={props.onPointerDown} onKeyDownCapture={props.onKeyDown} onClickCapture={event=>{if(props.active!==false&&!event.ctrlKey&&!event.metaKey&&event.target instanceof Element&&event.target.closest('a')){event.preventDefault();event.stopPropagation();}}} onPaste={event=>{props.onPaste?.(event);if(event.defaultPrevented||!adapter.current?.editable||targetExcluded(event.nativeEvent,host.current!))return;event.preventDefault();const internal=event.clipboardData.getData(clipboardType);if(internal)insert(internal);else replace(event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));}} onDrop={event=>{props.onDrop?.(event);if(event.defaultPrevented||!adapter.current?.editable||event.dataTransfer.files.length||targetExcluded(event.nativeEvent,host.current!))return;event.preventDefault();const caret=visualEditorCaretFromPoint(host.current!,event.clientX,event.clientY);if(caret)setVisualEditorSelection(host.current!,caret.offset);replace(event.dataTransfer.getData('text/plain'));}} onCopy={event=>copy(event)} onCut={event=>copy(event,true)}>
  <Markdown key={generation} text={shown} images={props.images??[]} {...(props.active!==false&&!props.disabled&&syntaxReveal?{syntaxReveal}:{})} {...(props.placeholder===undefined?{}:{placeholder:props.placeholder})} {...(props.id===undefined?{}:{id:props.id})} {...(props.send===undefined?{}:{send:props.send})} prepare={props.prepare}/>
 </div>;
});
