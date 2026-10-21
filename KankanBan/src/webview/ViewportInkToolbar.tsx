import {useContext,useEffect,useRef,type ReactNode,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {WindowBodyToolbarTarget} from './WindowBodyToolbar.ts';
import './window-body-toolbar.css';
/** A window supplies its toolbar slot. Standalone surfaces retain their body
 * border-box anchor, whose client width cannot shift controls with scrollbars. */
export function ViewportInkToolbar({anchor,children}:{anchor:RefObject<HTMLElement|null>;children:ReactNode}){
 const target=useContext(WindowBodyToolbarTarget);
 const toolbar=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(target!==undefined)return;
  const element=anchor.current,control=toolbar.current;if(!element || !control)return;
  const pane=element.closest<HTMLElement>('.canvas-viewport') ?? element.closest<HTMLElement>('.ordinary-content') ?? element.closest<HTMLElement>('.card-body-region') ?? element.closest<HTMLElement>('.preview') ?? element;
  const measure=()=>{
   const rect=pane.getBoundingClientRect(),left=Math.max(0,rect.left),top=Math.max(0,rect.top),right=Math.min(window.innerWidth,rect.right),bottom=Math.min(window.innerHeight,rect.bottom),width=Math.max(0,right-left),height=Math.max(0,bottom-top);
   control.style.left=`${right-24}px`;control.style.top=`${bottom-24}px`;
   control.style.maxWidth=`${Math.max(0,width-32)}px`;control.style.maxHeight=`${Math.max(0,height-32)}px`;control.style.visibility=width>32 && height>32?'visible':'hidden';
  };
  measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(pane);
  window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
  return()=>{observer?.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
 },[anchor,target]);
 if(target===null)return null;
 return createPortal(<div ref={toolbar} className={`viewport-ink-toolbar${target?' window-body-toolbar':''}`} style={target?undefined:{position:'fixed',transform:'translate(-100%, -100%)',overflow:'hidden',visibility:'hidden',zIndex:1000003,pointerEvents:'auto'}}>{children}</div>,target ?? document.getElementById('root') ?? document.body);
}
