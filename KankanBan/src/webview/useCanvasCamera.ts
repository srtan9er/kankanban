import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {CanvasPresentation,type CanvasCamera,type CanvasView} from '../core/canvas-view.ts';
/** One displayed camera, one optional animation, and one debounced private save. */
export function useCanvasCamera(scene:CanvasPresentation,host:RefObject<HTMLElement|null>,onView?:((view:CanvasView)=>Promise<unknown>)|undefined){
 const [,render]=useState(0),[error,setError]=useState(''),latest=useRef(onView);latest.current=onView;
 const motion=useRef<{from:CanvasCamera;to:CanvasCamera;start:number;duration:number}|null>(null),frame=useRef<number|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),writes=useRef<Promise<unknown>>(Promise.resolve()),saved=useRef('');
 const paint=()=>render(n=>n+1);
 const save=()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;const value=scene.snapshot(),key=JSON.stringify(value);if(!latest.current||key===saved.current)return writes.current;writes.current=writes.current.catch(()=>undefined).then(()=>latest.current?.(value)).then(()=>{saved.current=key;setError('');}).catch(reason=>{setError(String(reason));throw reason;});void writes.current.catch(()=>undefined);return writes.current;};
 const scheduleSave=()=>{if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{timer.current=null;void save().catch(()=>undefined);},180);};
 const stop=()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;motion.current=null;};
 const tick=(at:number)=>{frame.current=null;const m=motion.current;if(!m)return;const now=at>=m.start?at:performance.now(),t=Math.min(1,Math.max(0,(now-m.start)/m.duration)),f=1-(1-t)**3;scene.setCamera({x:m.from.x+(m.to.x-m.from.x)*f,y:m.from.y+(m.to.y-m.from.y)*f,zoom:m.from.zoom+(m.to.zoom-m.from.zoom)*f});paint();if(t<1)frame.current=requestAnimationFrame(tick);else{motion.current=null;scheduleSave();}};
 const move=(to:CanvasCamera,ease=false)=>{
  stop();const style=host.current?getComputedStyle(host.current):null,raw=style?.getPropertyValue('--canvas-compensation-duration').trim()??'',parsed=Number.parseFloat(raw)*(raw.endsWith('ms')?1:raw.endsWith('s')?1000:1),duration=Number.isFinite(parsed)?Math.max(0,parsed):200;
  if(ease&&duration>0&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){motion.current={from:{...scene.camera},to:{...to},start:performance.now(),duration};frame.current=requestAnimationFrame(tick);}else{scene.setCamera(to);paint();scheduleSave();}
 };
 const target=()=>motion.current?.to??scene.camera;
 useLayoutEffect(()=>{
  const element=host.current;if(!element)return;
  const measure=()=>{const next={width:Math.max(1,element.clientWidth),height:Math.max(1,element.clientHeight)};if(next.width===scene.extent.width&&next.height===scene.extent.height)return;stop();scene.resize(next);paint();scheduleSave();};
  measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);window.addEventListener('resize',measure);return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
 },[]);
 useEffect(()=>()=>{stop();if(timer.current)clearTimeout(timer.current);},[]);
 return {move,target,settle:stop,redraw:paint,flush:()=>{stop();return save();},error};
}
