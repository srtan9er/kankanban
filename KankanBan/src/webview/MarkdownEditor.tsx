import {emptyTableMarkup,nameInsertedTables} from '../core/table-markdown.ts';
import {forwardRef,useContext,useImperativeHandle,useLayoutEffect,useRef,type ClipboardEvent,type DragEvent,type FocusEventHandler,type KeyboardEventHandler,type PointerEventHandler,type ClipboardEventHandler,type DragEventHandler} from 'react';
import {EditMode} from './edit-mode.ts';
import {getMarkdownEditorAtoms,getMarkdownEditorRange,getMarkdownEditorSelection,mapMarkdownEditorOffset,markdownEditorNeedsRender,normalizeMarkdownEditorSelection,readMarkdownEditor,renderMarkdownEditor,setMarkdownEditorSelection,type MarkdownEditorRange} from './markdown-editor-model.ts';
import './markdown-editor.css';
import {nameInsertedImages} from '../core/image-identity.ts';
import {useMarkdownEditorOptions} from './MarkdownEditorPreferences.ts';
import {formatShortcutMark} from './markdown-format-shortcut.ts';
import {autoCloseCodeFence} from './markdown-code-fence.ts';
import {enterMarkdownBlock} from './markdown-block-enter.ts';
import {indentFencedCode} from './markdown-code-indentation.ts';
import {wasTabFocusGuarded} from './tab-focus-guard.ts';
import {toggleMarkdownHeading} from './markdown-heading.ts';
import {normalizeAdjacentMarkdown} from '../core/markdown-adjacent-formatting.ts';
import {createEditorCaretFollower,type EditorCaretFollower} from './editor-caret-visibility.ts';
import {sourceEditorCaretRect} from './body-edit-position.ts';
export {getMarkdownEditorSelection,readMarkdownEditor} from './markdown-editor-model.ts';
export type MarkdownEditorProps={value:string;onChange:(value:string)=>void;onBlur?:FocusEventHandler<HTMLDivElement>|undefined;onPointerDown?:PointerEventHandler<HTMLDivElement>|undefined;onKeyDown?:KeyboardEventHandler<HTMLDivElement>|undefined;onPaste?:ClipboardEventHandler<HTMLDivElement>|undefined;onDrop?:DragEventHandler<HTMLDivElement>|undefined;disabled?:boolean|undefined;readOnly?:boolean|undefined;placeholder?:string|undefined;'aria-label'?:string|undefined;className?:string|undefined;autoFocus?:boolean|undefined};
type HistoryEntry={value:string;selection:MarkdownEditorRange};
const initialRange:MarkdownEditorRange={start:0,end:0,backward:false,inside:false};
const markupInsertions=new WeakMap<HTMLElement,(raw:string)=>boolean>();
const clipboardType='application/x-kankanban-markdown';
/** Inserts through the mounted editor's own naming, selection and undo transaction. */
export function insertMarkdownEditorMarkup(host:HTMLElement,raw:string):boolean{return markupInsertions.get(host)?.(raw) ?? false;}
export const MarkdownEditor=forwardRef<HTMLDivElement,MarkdownEditorProps>(function MarkdownEditor({value,onChange,onBlur,onPointerDown,onKeyDown,onPaste,onDrop,disabled=false,readOnly=false,placeholder,className,autoFocus,...aria},ref){
 const {editable}=useContext(EditMode);
 const options=useMarkdownEditorOptions();
 const locked=disabled||readOnly;
 const caretFollower=useRef<EditorCaretFollower|null>(null),followState=useRef({locked,enabled:options.followCaret});followState.current={locked,enabled:options.followCaret};
 const host=useRef<HTMLDivElement>(null),composing=useRef(false);
 const history=useRef<{entries:HistoryEntry[];index:number}>({entries:[{value,selection:{...initialRange}}],index:0}),beforeRecorded=useRef(false),emitted=useRef<string|null>(null),nativeHistory=useRef<(redo:boolean)=>void>(()=>undefined),nativeFenceInput=useRef<(data:string)=>boolean>(()=>false),nativeEnterInput=useRef<(soft:boolean)=>boolean>(()=>false);
 useImperativeHandle(ref,()=>host.current!,[]);
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;
  const follower=createEditorCaretFollower(element,()=>{const range=getMarkdownEditorRange(element);return range.inside?sourceEditorCaretRect(element,range.backward?range.start:range.end):null;},()=>followState.current.enabled&&!followState.current.locked&&!composing.current);caretFollower.current=follower;
  return()=>{follower.dispose();caretFollower.current=null;};
 },[]);
 useLayoutEffect(()=>{
  const element=host.current;if(!element || composing.current)return;
  const selection=getMarkdownEditorRange(element),before=readMarkdownEditor(element),local=value===emitted.current || value===history.current.entries[history.current.index]!.value;
  const mapped={...selection,start:mapMarkdownEditorOffset(before,value,selection.start),end:mapMarkdownEditorOffset(before,value,selection.end)};
  if(markdownEditorNeedsRender(element,value)){renderMarkdownEditor(element,value);if(selection.inside)setMarkdownEditorSelection(element,mapped.start,mapped.end,mapped.backward);}
  if(!local){history.current={entries:[{value,selection:mapped}],index:0};beforeRecorded.current=false;emitted.current=null;}
 },[value]);
 useLayoutEffect(()=>{const element=host.current;if(!element)return;if(autoFocus){element.focus();setMarkdownEditorSelection(element,value.length);}const normalize=()=>normalizeMarkdownEditorSelection(element);document.addEventListener('selectionchange',normalize);return()=>document.removeEventListener('selectionchange',normalize);},[]);
 const captureBefore=(source:string,selection:MarkdownEditorRange)=>{
  const current=history.current.entries[history.current.index]!;
  if(current.value===source)current.selection={...selection};beforeRecorded.current=true;
 };
 const record=(next:string,selection:MarkdownEditorRange)=>{
  const state=history.current,current=state.entries[state.index]!;
  if(next!==current.value){
   if(!beforeRecorded.current)current.selection={...selection,start:mapMarkdownEditorOffset(next,current.value,selection.start),end:mapMarkdownEditorOffset(next,current.value,selection.end)};
   state.entries=state.entries.slice(0,state.index+1);state.entries.push({value:next,selection:{...selection}});state.index=state.entries.length-1;
   while(state.entries.length>51 || (state.entries.length>2 && state.entries.reduce((size,entry)=>size+entry.value.length*2,0)>8*1024*1024)){state.entries.shift();state.index--;}
  }else current.selection={...selection};beforeRecorded.current=false;
 };
 const emit=(next:string)=>{emitted.current=next;onChange(next);caretFollower.current?.request();};
 const canonical=(before:string,after:string,range:MarkdownEditorRange)=>!composing.current&&options.mergeAdjacentFormatting?normalizeAdjacentMarkdown(before,after,range):{value:after,range};
 const restore=(redo:boolean)=>{
  const element=host.current;if(!element || locked || composing.current)return;const state=history.current,index=state.index+(redo?1:-1);if(index<0 || index>=state.entries.length)return;
  state.entries[state.index]!.selection=getMarkdownEditorRange(element);state.index=index;const entry=state.entries[index]!;renderMarkdownEditor(element,entry.value);setMarkdownEditorSelection(element,entry.selection.start,entry.selection.end,entry.selection.backward);beforeRecorded.current=false;emit(entry.value);
 };
 nativeHistory.current=restore;
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;
  const before=(event:InputEvent)=>{if(locked){event.preventDefault();return;}if(event.inputType==='historyUndo' || event.inputType==='historyRedo'){event.preventDefault();event.stopPropagation();nativeHistory.current(event.inputType==='historyRedo');return;}if(!composing.current){if(!event.defaultPrevented&&!event.isComposing){if(['insertParagraph','insertLineBreak'].includes(event.inputType)&&nativeEnterInput.current(event.inputType==='insertLineBreak')){event.preventDefault();return;}if(event.inputType==='insertText'&&nativeFenceInput.current(event.data??'')){event.preventDefault();return;}}captureBefore(readMarkdownEditor(element),getMarkdownEditorRange(element));}};
  element.addEventListener('beforeinput',before);return()=>element.removeEventListener('beforeinput',before);
 },[locked]);
 const publish=()=>{
  if(locked)return;
  const element=host.current!,raw=readMarkdownEditor(element),result=canonical(history.current.entries[history.current.index]!.value,raw,getMarkdownEditorRange(element)),next=result.value,selection=result.range;
  if(!composing.current && (next!==raw||markdownEditorNeedsRender(element,next))){renderMarkdownEditor(element,next);if(selection.inside)setMarkdownEditorSelection(element,selection.start,selection.end,selection.backward);}
  if(!composing.current)record(next,selection);element.dataset.empty=next.length===0?'true':'false';emit(next);
 };
 const replaceSelection=(replacement:string,previousSelection?:MarkdownEditorRange,afterSelection?:MarkdownEditorRange)=>{
  const element=host.current!,source=readMarkdownEditor(element),selection=getMarkdownEditorRange(element);
  const surrounding=source.slice(0,selection.start)+source.slice(selection.end);
  if(replacement.includes('<image'))replacement=nameInsertedImages(replacement,surrounding);
  if(replacement.includes('<table') || replacement.includes('|'))replacement=nameInsertedTables(replacement,surrounding);
  const raw=source.slice(0,selection.start)+replacement+source.slice(selection.end),at=selection.start+replacement.length,result=canonical(source,raw,afterSelection??{start:at,end:at,backward:false,inside:true}),next=result.value;
  captureBefore(source,previousSelection ?? selection);renderMarkdownEditor(element,next);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(next,getMarkdownEditorRange(element));element.dataset.empty=next.length===0?'true':'false';emit(next);
 };
 nativeFenceInput.current=data=>{
  const element=host.current;if(!element||locked||!options.autoCloseCodeFences)return false;const source=readMarkdownEditor(element),selection=getMarkdownEditorRange(element);if(!selection.inside)return false;
  const completion=autoCloseCodeFence(source,selection.start,selection.end,data);if(!completion)return false;
  const result=canonical(source,completion.value,{start:completion.offset,end:completion.offset,backward:false,inside:true});captureBefore(source,selection);renderMarkdownEditor(element,result.value);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(result.value,getMarkdownEditorRange(element));element.dataset.empty='false';emit(result.value);return true;
 };
 nativeEnterInput.current=soft=>{
  const element=host.current;if(!element||locked||composing.current)return false;const source=readMarkdownEditor(element),selection=getMarkdownEditorRange(element);if(!selection.inside)return false;
  const entered=enterMarkdownBlock(source,selection,options.autoContinueBlocks&&!soft);if(entered.value===source)return true;const result=canonical(source,entered.value,entered.range);
  captureBefore(source,selection);renderMarkdownEditor(element,result.value);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(result.value,getMarkdownEditorRange(element));element.dataset.empty=result.value.length===0?'true':'false';emit(result.value);return true;
 };
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;
  markupInsertions.set(element,raw=>{if(locked || !editable || composing.current)return false;replaceSelection(raw);return true;});
  return()=>{markupInsertions.delete(element);};
 });
 const toggleMark=(mark:string)=>{
  const element=host.current!,source=readMarkdownEditor(element),range=getMarkdownEditorRange(element);if(!range.inside)return;
  const formatted=formatShortcutMark(source,range,mark);if(formatted.value===source){setMarkdownEditorSelection(element,formatted.range.start,formatted.range.end,formatted.range.backward);return;}const result=canonical(source,formatted.value,formatted.range);
  captureBefore(source,range);renderMarkdownEditor(element,result.value);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(result.value,getMarkdownEditorRange(element));element.dataset.empty=result.value.length===0?'true':'false';emit(result.value);
 };
 const indentCode=(outdent:boolean)=>{
  const element=host.current!,source=readMarkdownEditor(element),range=getMarkdownEditorRange(element),indented=indentFencedCode(source,range,options.indentSize,outdent);if(indented.value===source)return;const result=canonical(source,indented.value,indented.range);
  captureBefore(source,range);renderMarkdownEditor(element,result.value);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(result.value,getMarkdownEditorRange(element));element.dataset.empty=result.value.length===0?'true':'false';emit(result.value);
 };
 const heading=(level:1|2|3)=>{
  const element=host.current!,source=readMarkdownEditor(element),range=getMarkdownEditorRange(element),heading=toggleMarkdownHeading(source,range,level);if(heading.value===source)return;const result=canonical(source,heading.value,heading.range);
  captureBefore(source,range);renderMarkdownEditor(element,result.value);setMarkdownEditorSelection(element,result.range.start,result.range.end,result.range.backward);record(result.value,getMarkdownEditorRange(element));element.dataset.empty=result.value.length===0?'true':'false';emit(result.value);
 };
 const paste=(event:ClipboardEvent<HTMLDivElement>)=>{if(disabled){event.preventDefault();return;}onPaste?.(event);if(event.defaultPrevented)return;event.preventDefault();if(!readOnly)replaceSelection(event.clipboardData.getData(clipboardType)||event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));};
 const drop=(event:DragEvent<HTMLDivElement>)=>{if(disabled){event.preventDefault();return;}onDrop?.(event);if(event.defaultPrevented)return;event.preventDefault();if(!readOnly && !event.dataTransfer.files.length)replaceSelection(event.dataTransfer.getData('text/plain').replace(/\r\n?/g,'\n'));};
 const copy=(event:ClipboardEvent<HTMLDivElement>,cut=false)=>{
  const element=host.current!,range=getMarkdownEditorRange(element);if(!range.inside || range.start===range.end)return;
  event.preventDefault();const raw=readMarkdownEditor(element).slice(range.start,range.end);event.clipboardData.setData('text/plain',raw);event.clipboardData.setData(clipboardType,raw);if(cut && !locked)replaceSelection('');
 };
 return <div {...aria} ref={host} className={`markdown-editor ${className ?? ''}`} data-markdown-editor="true" data-empty={value.length===0} data-placeholder={placeholder} role="textbox" aria-multiline="true" aria-disabled={disabled} aria-readonly={readOnly} contentEditable={!locked} suppressContentEditableWarning spellCheck={options.spellcheck} tabIndex={disabled?-1:0} onBlur={onBlur} onPointerDown={event=>{
  onPointerDown?.(event);if(disabled || event.defaultPrevented)return;const element=event.target as Element,atom=element.closest<HTMLElement>('[data-markdown-token]');if(!atom || !host.current?.contains(atom))return;
  event.preventDefault();host.current.focus();const range=document.createRange();range.selectNode(atom);const selection=document.getSelection();selection?.removeAllRanges();selection?.addRange(range);
 }} onInput={publish} onCompositionStart={()=>{if(host.current)captureBefore(readMarkdownEditor(host.current),getMarkdownEditorRange(host.current));composing.current=true;}} onCompositionEnd={()=>{composing.current=false;publish();}} onKeyDown={event=>{
  onKeyDown?.(event);if(event.defaultPrevented&&!(event.key==='Tab'&&wasTabFocusGuarded(event.nativeEvent)) || composing.current || event.nativeEvent.isComposing)return;
  if((event.ctrlKey || event.metaKey) && ['z','y'].includes(event.key.toLowerCase())){event.preventDefault();event.stopPropagation();if(!locked)restore(event.key.toLowerCase()==='y' || event.shiftKey);return;}
  if(locked)return;
  if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&['1','2','3'].includes(event.key)){event.preventDefault();event.stopPropagation();if(options.formatShortcuts)heading(Number(event.key) as 1|2|3);return;}
  if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();event.stopPropagation();indentCode(event.shiftKey);return;}
  if(editable && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='t' && !event.altKey && !event.shiftKey){event.preventDefault();event.stopPropagation();replaceSelection(emptyTableMarkup(readMarkdownEditor(host.current!)));return;}
  if(event.key==='Enter' && !event.ctrlKey && !event.metaKey){event.preventDefault();nativeEnterInput.current(event.shiftKey);return;}
  if((event.ctrlKey || event.metaKey) && !event.altKey){
   const key=event.key.toLowerCase(),mark=!event.shiftKey && key==='b'?'strong':!event.shiftKey && key==='i'?'em':event.shiftKey && key==='x'?'strike':!event.shiftKey&&key==='`'?'code':key==='='||event.shiftKey&&(key==='+'||event.code==='Equal')?(event.shiftKey?'sup':'sub'):null;
   if(mark && editable){event.preventDefault();event.stopPropagation();if(options.formatShortcuts)toggleMark(mark);return;}
   if(key==='u'){event.preventDefault();return;}
  }
  if(event.key!=='Backspace' && event.key!=='Delete')return;
  const element=host.current!,range=getMarkdownEditorRange(element),atoms=getMarkdownEditorAtoms(element);if(!range.inside)return;
  if(range.start!==range.end && atoms.some(atom=>document.getSelection()?.getRangeAt(0).intersectsNode(atom.node))){event.preventDefault();replaceSelection('');return;}
  if(range.start!==range.end)return;
  for(const bounds of atoms){if((event.key==='Backspace' && bounds.end===range.start) || (event.key==='Delete' && bounds.start===range.start)){event.preventDefault();setMarkdownEditorSelection(element,bounds.start,bounds.end);replaceSelection('',range);return;}
  }
 }} onPaste={paste} onDrop={drop} onCopy={event=>copy(event)} onCut={event=>copy(event,true)}/>;
});
