import {createContext,useEffect,useState} from 'react';
import type {InkDocument} from '../core/drawing.ts';
import {undoDescription,type UndoPreview} from '../core/undo-preview.ts';
import {uiText} from '../i18n/text.ts';
import {Icon} from './icons/Icon.tsx';
export type InkUndoResult={before:InkDocument;after:InkDocument};
export const UndoActions=createContext<{undoInk:(id:string)=>Promise<InkUndoResult|null>}|null>(null);
export function UndoControl({next,last,busy,run,manager=false}:{next:UndoPreview|null;last:UndoPreview|null;busy:boolean;run:()=>void;manager?:boolean}){
 const [focused,setFocused]=useState(()=>document.hasFocus());
 useEffect(()=>{const on=()=>setFocused(true),off=()=>setFocused(false);window.addEventListener('focus',on);window.addEventListener('blur',off);return()=>{window.removeEventListener('focus',on);window.removeEventListener('blur',off);};},[]);
 if(!manager&&!focused)return null;
 const description=next?uiText('undo.next',{arg0:undoDescription(next)}):uiText('undo.none');
 return <div className="undo-control" onPointerDown={event=>{event.preventDefault();event.stopPropagation();}}>
  <button className="undo-button toolbar-button" type="button" disabled={!next||busy} onClick={run} title={description} aria-label={description}><Icon name="undo"/><span className="undo-description">{description}</span></button>
  {last&&<span className="undo-feedback" role="status" title={undoDescription(last)}>{uiText('undo.done',{arg0:undoDescription(last)})}</span>}
 </div>;
}
