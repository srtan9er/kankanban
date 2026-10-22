import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {useMessages} from './MessageCenter.tsx';
import type {OperationFeedback,OperationFeedbackHub} from './operation-feedback.ts';
import {uiText} from '../i18n/text.ts';

export function OperationNotifications({source,manager=false,style}:{source:OperationFeedbackHub;manager?:boolean;style?:CSSProperties}){
 const {store}=useMessages(),focused=useRef(document.hasFocus()),[details,setDetails]=useState<OperationFeedback|null>(null);
 useEffect(()=>{
  const on=()=>{focused.current=true;},off=()=>{focused.current=false;};window.addEventListener('focus',on);window.addEventListener('blur',off);
  const stop=source.subscribe(notice=>{
   if(notice.kind==='clear'){store.remove(notice.id);return;}
   if(!manager&&!focused.current)return;
   store.upsert({id:notice.id,text:notice.text,kind:notice.kind,audience:'history',...(notice.detail?{detail:notice.detail}:{}),...(notice.changes?.length?{action:{label:uiText('feedback.viewChanges'),run:()=>setDetails(notice)}}:{})});
  });
  return()=>{stop();window.removeEventListener('focus',on);window.removeEventListener('blur',off);};
 },[source,store,manager]);
 useEffect(()=>{
  if(!details)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setDetails(null);}};
  document.addEventListener('keydown',escape,true);return()=>document.removeEventListener('keydown',escape,true);
 },[details]);
 if(!details)return null;
 return <div className="modal-backdrop operation-changes-backdrop" style={style} data-no-window-drag onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();if(event.target===event.currentTarget)setDetails(null);}}>
  <section className="edit-dialog operation-changes" role="dialog" aria-modal="true" aria-label={uiText('feedback.changesTitle',{arg0:details.actor?.name??''})}>
   <h2>{uiText('feedback.changesTitle',{arg0:details.actor?.name??''})}</h2>
   {details.timestamp!==undefined&&<time dateTime={new Date(details.timestamp).toISOString()}>{new Date(details.timestamp).toLocaleString('zh-CN')}</time>}
   <p>{uiText('feedback.changesCount',{arg0:details.cardCount??0,arg1:details.changes?.length??0})}</p>
   <ul>{details.changes?.map((change,index)=><li key={`${change.cardId}:${index}`}><strong>{change.kind} · {change.title}</strong>{change.detail&&<p>{change.detail}</p>}</li>)}</ul>
   <div className="dialog-actions"><button type="button" className="toolbar-button" onClick={()=>setDetails(null)}>{uiText('feedback.closeDetails')}</button></div>
  </section>
 </div>;
}
