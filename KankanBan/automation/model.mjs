import {uiText} from '../src/i18n/text.ts';
export const SCENARIOS=['multiwindow','snap','chain','workspace'];
export const CAPABILITY='KKB_DESKTOP_AUTOMATION_PROTOCOL_1';
export function clickGestureDelay(lastAt,now,doubleClickMs){return lastAt===undefined?0:Math.max(0,lastAt+doubleClickMs+20-now);}
export function executableSupportsIsolation(bytes){return bytes.subarray(0,2).toString()==='MZ'&&[Buffer.from(CAPABILITY),Buffer.from(CAPABILITY,'utf16le')].some(marker=>bytes.includes(marker));}
export function validateRunOptions(options){
 if(!options.app || options.workspace!==undefined || options.attach!==undefined || options.scenario && options.scenario!=='all'&&!SCENARIOS.includes(options.scenario))throw new Error(uiText('automation.arguments'));
}
export function dragPath(from,to,duration=600){
 const steps=Math.max(30,Math.ceil(duration/16));return Array.from({length:steps+1},(_,i)=>{const t=i/steps,e=t*t*(3-2*t);return {x:Math.round(from.x+(to.x-from.x)*e),y:Math.round(from.y+(to.y-from.y)*e)};});
}
export function screenPoint(window,box){const scale=window.dpi/96;return {x:Math.round(window.clientX+(box.x+box.width/2)*scale),y:Math.round(window.clientY+(box.y+box.height/2)*scale)};}
export function chainSettled(before,after,delta,tolerance=8){
 return before.length===after.length&&after.every((w,i)=>Math.abs(w.x-before[i].x-delta.x)<=tolerance&&Math.abs(w.y-before[i].y-delta.y)<=tolerance&&(!i || Math.abs(w.x-after[i-1].x)<=tolerance&&Math.abs(w.y-(after[i-1].y+after[i-1].height))<=tolerance));
}
