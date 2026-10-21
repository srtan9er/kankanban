import {createContext,useEffect,useRef,useState} from 'react';
import type {CSSProperties} from 'react';
import type {InkDocument} from '../core/drawing.ts';
import type {HistoryNotice} from '../core/scoped-history.ts';
import {uiText} from '../i18n/text.ts';
export type InkUndoResult={before:InkDocument;after:InkDocument};
export const UndoActions=createContext<{undoInk:(id:string)=>Promise<InkUndoResult|null>;redoInk?:(id:string)=>Promise<InkUndoResult|null>}|null>(null);
const NOTICE_FADE_MS=200;
type Toast={notice:HistoryNotice;expiresAt:number;exitAt?:number};
/** Ephemeral feedback is outside the document and never takes pointer or keyboard focus. */
export function HistoryNotification({notice,manager=false,duration=3500}:{notice:HistoryNotice|null;manager?:boolean;duration?:number}){
 const [focused,setFocused]=useState(()=>document.hasFocus()),[shown,setShown]=useState<Toast[]>([]),seen=useRef(new Set(notice?[notice.key]:[]));
 useEffect(()=>{const on=()=>setFocused(true),off=()=>setFocused(false);window.addEventListener('focus',on);window.addEventListener('blur',off);return()=>{window.removeEventListener('focus',on);window.removeEventListener('blur',off);};},[]);
 useEffect(()=>{
  if(!notice||seen.current.has(notice.key))return;
  seen.current.add(notice.key);if(seen.current.size>32)seen.current.delete(seen.current.values().next().value!);
  if(manager||focused){
   const now=Date.now();
   setShown(previous=>[{notice,expiresAt:now+duration},...previous.filter(item=>item.exitAt===undefined).slice(0,3)]
    .map((item,index)=>index<3?item:{...item,exitAt:now}));
  }
 },[notice?.key,manager,focused]);
 // Keep absolute deadlines: newer messages and focus changes never prolong older ones.
 useEffect(()=>{
  if(!shown.length)return;
  const deadline=Math.min(...shown.map(item=>item.exitAt===undefined?item.expiresAt:item.exitAt+NOTICE_FADE_MS));
  const timer=setTimeout(()=>{
   const now=Date.now();
   setShown(previous=>previous.flatMap(item=>item.exitAt!==undefined
    ?item.exitAt+NOTICE_FADE_MS<=now?[]:[item]
    :[{...item,...(item.expiresAt<=now?{exitAt:now}:{})}]));
  },Math.max(0,deadline-Date.now()));
  return()=>clearTimeout(timer);
 },[shown]);
 if(!shown.length||!manager&&!focused)return null;
 return <div className="history-notifications">
  {shown.map((item,index)=><div key={item.notice.key} className={`history-notification${item.exitAt===undefined?'':' is-leaving'}`} role="status" aria-live="polite" aria-hidden={item.exitAt!==undefined||undefined} style={{'--notification-offset':index} as CSSProperties}>
   <div className="history-notification-action">{uiText(item.notice.direction==='undo'?'undo.done':'undo.redone',{arg0:item.notice.entry.kind})}</div>
   <div className="history-notification-card">{item.notice.entry.title}</div>
  </div>)}
 </div>;
}
