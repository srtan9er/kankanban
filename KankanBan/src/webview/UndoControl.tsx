import {createContext,useEffect,useRef,useState} from 'react';
import type {InkDocument} from '../core/drawing.ts';
import type {HistoryNotice} from '../core/scoped-history.ts';
import {uiText} from '../i18n/text.ts';
export type InkUndoResult={before:InkDocument;after:InkDocument};
export const UndoActions=createContext<{undoInk:(id:string)=>Promise<InkUndoResult|null>;redoInk?:(id:string)=>Promise<InkUndoResult|null>}|null>(null);
/** Ephemeral feedback is outside the document and never takes pointer or keyboard focus. */
export function HistoryNotification({notice,manager=false,duration=3500}:{notice:HistoryNotice|null;manager?:boolean;duration?:number}){
 const [focused,setFocused]=useState(()=>document.hasFocus()),[shown,setShown]=useState<HistoryNotice|null>(null),seen=useRef(new Set(notice?[notice.key]:[]));
 useEffect(()=>{const on=()=>setFocused(true),off=()=>setFocused(false);window.addEventListener('focus',on);window.addEventListener('blur',off);return()=>{window.removeEventListener('focus',on);window.removeEventListener('blur',off);};},[]);
 useEffect(()=>{if(!notice||seen.current.has(notice.key))return;seen.current.add(notice.key);if(seen.current.size>32)seen.current.delete(seen.current.values().next().value!);if(manager||focused)setShown(notice);},[notice?.key,manager,focused]);
 useEffect(()=>{if(!shown)return;const timer=setTimeout(()=>setShown(null),duration);return()=>clearTimeout(timer);},[shown?.key,duration]);
 if(!shown||!manager&&!focused)return null;
 return <div className="history-notification" role="status" aria-live="polite">
  <div className="history-notification-action">{uiText(shown.direction==='undo'?'undo.done':'undo.redone',{arg0:shown.entry.kind})}</div>
  <div className="history-notification-card">{shown.entry.title}</div>
 </div>;
}
