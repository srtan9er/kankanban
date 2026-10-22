import {useLayoutEffect,useRef} from 'react';
import {windowFontScale,wheelFontScale} from '../core/window-font-scale.ts';
import {registerEditor} from './drafts.ts';
/** Capture before canvas/list handlers and suppress WebView's whole-page Ctrl zoom. */
export function useWindowFontScale(identity:string,saved:unknown,save:(scale:number)=>Promise<unknown>,report:(error:string)=>void):void{
 const latest=useRef({save,report});latest.current={save,report};
 const runtime=useRef<{scale:number;dirty:boolean;pending:number}|null>(null);
 useLayoutEffect(()=>{
  const state={scale:windowFontScale(saved),dirty:false,pending:0};runtime.current=state;
  const persist=latest.current.save;
  let timer:ReturnType<typeof setTimeout>|undefined,flight=Promise.resolve();
  const apply=()=>{document.documentElement.style.setProperty('--window-font-scale',String(state.scale));document.documentElement.dispatchEvent(new Event('kkb:theme-change'));};
  const flush=():Promise<void>=>{
   clearTimeout(timer);if(!state.dirty)return flight;
   const value=state.scale;state.dirty=false;++state.pending;
   flight=flight.catch(()=>{}).then(async()=>{await persist(value);}).catch(error=>{if(state.scale===value)state.dirty=true;latest.current.report(String(error));throw error;}).finally(()=>{--state.pending;});
   return flight;
  };
  const wheel=(event:WheelEvent)=>{
   if(!event.ctrlKey)return;event.preventDefault();event.stopImmediatePropagation();
   const next=wheelFontScale(state.scale,event.deltaY,event.deltaMode);if(next===state.scale)return;
   state.scale=next;state.dirty=true;apply();clearTimeout(timer);timer=setTimeout(()=>{void flush().catch(()=>{});},180);
  };
  const prepare=(event:Event)=>registerEditor(event,flush());
  apply();document.addEventListener('wheel',wheel,{capture:true,passive:false});document.addEventListener('kkb:prepare-close',prepare);
  return()=>{clearTimeout(timer);document.removeEventListener('wheel',wheel,true);document.removeEventListener('kkb:prepare-close',prepare);void flush().catch(()=>{});runtime.current=null;document.documentElement.style.removeProperty('--window-font-scale');};
 },[identity]);
 useLayoutEffect(()=>{const state=runtime.current,next=windowFontScale(saved);if(state&&!state.dirty&&!state.pending&&state.scale!==next){state.scale=next;document.documentElement.style.setProperty('--window-font-scale',String(state.scale));document.documentElement.dispatchEvent(new Event('kkb:theme-change'));}},[saved]);
}
