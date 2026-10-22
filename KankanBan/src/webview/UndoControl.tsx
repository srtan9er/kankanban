import {createContext,useEffect,useRef,useState} from 'react';
import type {InkDocument} from '../core/drawing.ts';
import type {HistoryNotice} from '../core/scoped-history.ts';
import {uiText} from '../i18n/text.ts';
import {MessageCenter,useMessages} from './MessageCenter.tsx';
export type InkUndoResult={before:InkDocument;after:InkDocument};
export const UndoActions=createContext<{undoInk:(id:string)=>Promise<InkUndoResult|null>;redoInk?:(id:string)=>Promise<InkUndoResult|null>}|null>(null);
/** History shares the window-local queue with errors, progress and page feedback. */
export function HistoryNotification({notice,manager=false,duration}:{notice:HistoryNotice|null;manager?:boolean;duration?:number}){
 const {store,standalone}=useMessages(),seen=useRef(new Set(notice?[notice.key]:[]));
 const [focused,setFocused]=useState(()=>document.hasFocus());
 useEffect(()=>{const on=()=>setFocused(true),off=()=>setFocused(false);window.addEventListener('focus',on);window.addEventListener('blur',off);return()=>{window.removeEventListener('focus',on);window.removeEventListener('blur',off);};},[]);
 useEffect(()=>{
  if(!notice||seen.current.has(notice.key))return;
  seen.current.add(notice.key);if(seen.current.size>32)seen.current.delete(seen.current.values().next().value!);
  if(manager||focused)store.upsert({id:`history:${notice.key}`,text:uiText(notice.direction==='undo'?'undo.done':'undo.redone',{arg0:notice.entry.kind}),detail:notice.entry.title,audience:'history',...(duration===undefined?{}:{duration})});
 },[notice?.key,manager,focused,store,duration]);
 return standalone?<MessageCenter store={store} manager={manager}/>:null;
}
