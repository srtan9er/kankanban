import {createContext,useContext,useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {uiText} from '../i18n/text.ts';
import {MESSAGE_EVENT,MESSAGE_FADE_MS,MessageStore,type MessageInput,type MessageItem} from './messages.ts';

const Messages=createContext<MessageStore|null>(null);
const MessageVisibility=createContext<((hidden:boolean)=>void)|null>(null);
/** Folding hides feedback without pausing expiry or discarding retained errors. */
export function useMessageVisibility(hidden:boolean){
 const setHidden=useContext(MessageVisibility);
 useLayoutEffect(()=>{setHidden?.(hidden);return()=>setHidden?.(false);},[setHidden,hidden]);
}
export function useMessages(){const shared=useContext(Messages),[local]=useState(()=>new MessageStore());return {store:shared??local,standalone:!shared};}
export function MessageProvider({children,manager=false,hidden=false}:{children:ReactNode;manager?:boolean;hidden?:boolean}){
 const [store]=useState(()=>new MessageStore()),[childHidden,setChildHidden]=useState(false);
 useEffect(()=>{const receive=(event:Event)=>store.upsert((event as CustomEvent<MessageInput>).detail);window.addEventListener(MESSAGE_EVENT,receive);return()=>window.removeEventListener(MESSAGE_EVENT,receive);},[store]);
 return <Messages.Provider value={store}><MessageVisibility.Provider value={setChildHidden}>{children}<MessageCenter store={store} manager={manager} hidden={hidden||childHidden}/></MessageVisibility.Provider></Messages.Provider>;
}
/** Existing error/status state feeds one queue; unchanged dismissed errors stay dismissed. */
export function MessageNotice({id,text,detail,kind='error',retry}:{id?:string;text:string|null|undefined;detail?:string;kind?:MessageInput['kind'];retry?:()=>void|Promise<unknown>}){
 const unique=useId(),key=id??unique,{store,standalone}=useMessages(),latest=useRef(retry);latest.current=retry;
 useEffect(()=>{
  if(!text){store.remove(key);return;}
  store.upsert({id:key,text,kind,...(detail?{detail}:{}),...(retry?{action:{label:uiText('messages.retry'),run:()=>latest.current?.()}}:{})});
 },[store,key,text,detail,kind,!!retry]);
 useEffect(()=>()=>store.remove(key),[store,key]);
 return standalone?<MessageCenter store={store}/>:null;
}
function MessageCard({item,index,store}:{item:MessageItem;index:number;store:MessageStore}){
 const [busy,setBusy]=useState(false),leaving=item.exitAt!==undefined;
 return <div className={`history-notification app-message${leaving?' is-leaving':''}`} data-message-id={item.id} data-kind={item.kind??'info'} role={leaving?undefined:item.kind==='error'?'alert':'status'} aria-live={item.kind==='error'?'assertive':'polite'} aria-hidden={leaving||undefined} style={{'--notification-offset':index} as CSSProperties}
  title={uiText('messages.close')} tabIndex={leaving?-1:0} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();store.dismiss(item.id);}}}
  onPointerDown={event=>{event.stopPropagation();event.preventDefault();}} onPointerUp={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();store.dismiss(item.id);}} onContextMenu={event=>event.preventDefault()}>
  <div className="history-notification-action">{item.text}</div>
  {item.detail&&<div className="history-notification-card">{item.detail}</div>}
  {item.action&&<button type="button" className="message-action" disabled={busy||leaving} onClick={event=>{event.stopPropagation();
   setBusy(true);const current=()=>store.snapshot().find(message=>message.id===item.id)===item;
   void Promise.resolve().then(()=>item.action!.run()).then(()=>{if(current())store.remove(item.id);}).catch(error=>{if(current())store.upsert({...item,text:String(error)});}).finally(()=>setBusy(false));
  }}>{item.action.label}</button>}
 </div>;
}
export function MessageCenter({store,manager=false,hidden=false}:{store:MessageStore;manager?:boolean;hidden?:boolean}){
 const shown=useSyncExternalStore(store.subscribe,store.snapshot,store.snapshot),[focused,setFocused]=useState(()=>document.hasFocus());
 const container=useRef<HTMLDivElement>(null);
 useEffect(()=>{const on=()=>setFocused(true),off=()=>setFocused(false);window.addEventListener('focus',on);window.addEventListener('blur',off);return()=>{window.removeEventListener('focus',on);window.removeEventListener('blur',off);};},[]);
 useEffect(()=>{
  const deadline=Math.min(...shown.map(item=>item.exitAt===undefined?item.expiresAt:item.exitAt+MESSAGE_FADE_MS));
  if(!Number.isFinite(deadline))return;
  const timer=setTimeout(()=>store.advance(),Math.max(0,deadline-Date.now()));return()=>clearTimeout(timer);
 },[store,shown]);
 const visible=shown.filter(item=>item.audience!=='history'||manager||focused);
 useLayoutEffect(()=>{
  const parent=container.current;if(!parent)return;
  const place=()=>{let offset=0;for(const child of Array.from(parent.children) as HTMLElement[]){child.style.setProperty('--message-y',`${offset}px`);offset+=child.offsetHeight+6;}};
  place();if(typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(place);for(const child of parent.children)observer.observe(child);return()=>observer.disconnect();
 },[shown,manager,focused,hidden]);
 if(hidden||!visible.length)return null;
 return <div ref={container} className="history-notifications app-messages" data-no-window-drag>{visible.map((item,index)=><MessageCard key={item.id} item={item} index={index} store={store}/>)}</div>;
}
