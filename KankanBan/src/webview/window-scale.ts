import {invoke} from '@tauri-apps/api/core';
import {isTauri} from './tauri-backend.ts';
import {windowFontScale} from '../core/window-font-scale.ts';
let queue=Promise.resolve(),revision=0,active:number|null=null,pending:Promise<void>|null=null,requested:number|null=null;
export const currentWindowScale=()=>windowFontScale(Number(document.documentElement.style.getPropertyValue('--window-scale')));
/** Native page zoom keeps CSS coordinates coherent for text, objects and pointer events. */
export function applyWindowScale(scale:number):Promise<void>{
 if(pending&&requested===scale)return pending;
 if(!pending&&active===scale)return Promise.resolve();
 const token=++revision;requested=scale;
 const task=queue.catch(()=>{}).then(async()=>{
  if(token!==revision)return;
  const root=document.documentElement;
  if(isTauri())await invoke('set_window_scale',{scale});
  else {root.style.zoom=String(scale);root.style.width=`${100/scale}%`;root.style.height=`${100/scale}%`;}
  if(token!==revision)return;
  active=scale;root.style.setProperty('--window-scale',String(scale));root.dispatchEvent(new Event('kkb:theme-change'));
 });
 queue=task;pending=task;void task.then(()=>{if(pending===task)pending=null;},()=>{if(pending===task)pending=null;});return task;
}
export function clearWindowScale():void{
 ++revision;active=null;requested=null;pending=null;
 const root=document.documentElement;root.style.removeProperty('--window-scale');root.style.removeProperty('zoom');root.style.removeProperty('width');root.style.removeProperty('height');
}
