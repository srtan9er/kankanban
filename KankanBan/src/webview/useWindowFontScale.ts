import {useLayoutEffect,useRef} from 'react';
import {windowFontScale,wheelFontScale} from '../core/window-font-scale.ts';
import {registerEditor} from './drafts.ts';
import {applyWindowScale,clearWindowScale} from './window-scale.ts';
import {reportPageSize} from './page-message.ts';
/** The legacy stored font-scale preference now controls one whole-page scale. */
export function useWindowFontScale(identity:string,saved:unknown,save:(scale:number)=>Promise<unknown>,report:(error:string)=>void):void{
 const latest=useRef({save,report});latest.current={save,report};
 const runtime=useRef<{scale:number;dirty:boolean;pending:number}|null>(null);
 useLayoutEffect(()=>{
  const state={scale:windowFontScale(saved),dirty:false,pending:0};runtime.current=state;
  const persist=latest.current.save;
  let timer:ReturnType<typeof setTimeout>|undefined,flight=Promise.resolve(),disposed=false,initialized=false;
  const apply=(notify=false)=>{const scale=state.scale;void applyWindowScale(scale).then(()=>{if(disposed||state.scale!==scale)return;initialized=true;if(notify)reportPageSize(scale);}).catch(error=>latest.current.report(String(error)));};
  const resize=()=>{if(initialized&&!disposed&&document.documentElement.classList.contains('resizing-note'))reportPageSize(state.scale);};
  // Native resize events also occur on expansion, restoration and automatic layout changes.
  // Only the user's resize grip reports progress; its completion event supplies the final size.
  const operation=(event:Event)=>{if(initialized&&!disposed&&(event as CustomEvent<{operation?:string}>).detail?.operation==='resize')reportPageSize(state.scale);};
  const flush=():Promise<void>=>{
   clearTimeout(timer);if(!state.dirty)return Promise.all([flight,applyWindowScale(state.scale)]).then(()=>{});
   const value=state.scale;state.dirty=false;++state.pending;
   flight=flight.catch(()=>{}).then(async()=>{if(state.scale===value)await applyWindowScale(value);await persist(value);}).catch(error=>{if(state.scale===value)state.dirty=true;latest.current.report(String(error));throw error;}).finally(()=>{--state.pending;});
   return flight;
  };
  const wheel=(event:WheelEvent)=>{
   if(!event.ctrlKey)return;event.preventDefault();event.stopImmediatePropagation();
   const next=wheelFontScale(state.scale,event.deltaY,event.deltaMode);if(next===state.scale)return;
   state.scale=next;state.dirty=true;apply(true);clearTimeout(timer);timer=setTimeout(()=>{void flush().catch(()=>{});},180);
  };
  const prepare=(event:Event)=>registerEditor(event,flush());
  apply();window.addEventListener('resize',resize);document.addEventListener('kkb:window-operation',operation);document.addEventListener('wheel',wheel,{capture:true,passive:false});document.addEventListener('kkb:prepare-close',prepare);
  return()=>{disposed=true;clearTimeout(timer);window.removeEventListener('resize',resize);document.removeEventListener('kkb:window-operation',operation);document.removeEventListener('wheel',wheel,true);document.removeEventListener('kkb:prepare-close',prepare);if(state.dirty){const value=state.scale;void flight.catch(()=>{}).then(()=>persist(value)).catch(error=>latest.current.report(String(error)));}runtime.current=null;clearWindowScale();};
 },[identity]);
 useLayoutEffect(()=>{const state=runtime.current,next=windowFontScale(saved);if(state&&!state.dirty&&!state.pending&&state.scale!==next){state.scale=next;void applyWindowScale(next).catch(error=>latest.current.report(String(error)));}},[saved]);
}
