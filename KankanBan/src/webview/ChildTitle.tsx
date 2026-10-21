import {useEffect,useId,useState} from 'react';
import {HoverHint,type HoverPoint} from './HoverHint.tsx';

export function ChildTitle({title}:{title:string}){
 const [point,setPoint]=useState<HoverPoint|null>(null),hintId=useId();
 useEffect(()=>{
  if(!point)return;
  const dismiss=()=>setPoint(null);
  window.addEventListener('blur',dismiss);window.addEventListener('scroll',dismiss,true);
  return()=>{window.removeEventListener('blur',dismiss);window.removeEventListener('scroll',dismiss,true);};
 },[point]);
 return <><h3 aria-describedby={point?hintId:undefined} onPointerEnter={event=>{
  const heading=event.currentTarget;
  setPoint(heading.scrollWidth>heading.clientWidth?{x:event.clientX,y:event.clientY}:null);
 }} onPointerLeave={()=>setPoint(null)} onPointerDown={()=>setPoint(null)}>{title}</h3><HoverHint point={point} id={hintId} className="child-title-hint">{title}</HoverHint></>;
}
