import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import './hover-hint.css';

export type HoverPoint={x:number;y:number};
/** Render immediately outside clipped surfaces; pointer movement only updates position. */
export function HoverHint({point,children,className='',id}:{point:HoverPoint|null;children:ReactNode;className?:string;id?:string}){
 const host=useRef<HTMLSpanElement>(null);
 useLayoutEffect(()=>{
  const element=host.current;if(!element || !point)return;
  const width=element.offsetWidth || 80,height=element.offsetHeight || 22;
  const place=({x,y}:HoverPoint)=>{
   const viewportWidth=document.documentElement.clientWidth || window.innerWidth,viewportHeight=document.documentElement.clientHeight || window.innerHeight;
   const left=x+12+width<=viewportWidth?x+12:x-width-12,top=y+16+height<=viewportHeight?y+16:y-height-12;
   element.style.left=`${Math.max(4,Math.min(left,viewportWidth-width-4))}px`;
   element.style.top=`${Math.max(4,Math.min(top,viewportHeight-height-4))}px`;
  };
  place(point);
  const move=(event:PointerEvent)=>place({x:event.clientX,y:event.clientY});
  window.addEventListener('pointermove',move,true);return()=>window.removeEventListener('pointermove',move,true);
 },[point,children]);
 return point?createPortal(<span ref={host} id={id} className={`hover-hint ${className}`} role="tooltip">{children}</span>,document.body):null;
}
