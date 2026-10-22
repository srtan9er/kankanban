import {uiText} from '../i18n/text.ts';
import {postMessage} from './messages.ts';
import {isTauri} from './tauri-backend.ts';
/** Report CSS viewport size, not physical screen pixels or saved expanded-window bounds. */
export function reportPageSize(scale:number):void{
 const root=document.documentElement,fallbackScale=isTauri()?1:scale;
 const width=Math.round(root.clientWidth||window.innerWidth/fallbackScale),height=Math.round(root.clientHeight||window.innerHeight/fallbackScale);
 postMessage({id:'page-view',text:uiText('messages.pageScale',{arg0:Math.round(scale*100),arg1:width,arg2:height}),detail:uiText('messages.cssPixels')});
}
