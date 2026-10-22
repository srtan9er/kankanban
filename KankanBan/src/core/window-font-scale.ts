export const MIN_WINDOW_FONT_SCALE=.6,MAX_WINDOW_FONT_SCALE=2;
export const validWindowFontScale=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=MIN_WINDOW_FONT_SCALE&&value<=MAX_WINDOW_FONT_SCALE;
export const windowFontScale=(value:unknown):number=>validWindowFontScale(value)?value:1;
export function wheelFontScale(scale:number,delta:number,mode:number):number{
 if(!Number.isFinite(delta)||delta===0)return scale;
 const pixels=delta*(mode===1?16:mode===2?120:1),next=scale*Math.exp(-Math.max(-120,Math.min(120,pixels))*.0008);
 return Math.round(Math.max(MIN_WINDOW_FONT_SCALE,Math.min(MAX_WINDOW_FONT_SCALE,next))*1000)/1000;
}
export function readWindowFontScales(value:unknown):Record<string,number>{
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).slice(0,2000).filter(([id,scale])=>id.length>0&&id.length<=220&&validWindowFontScale(scale)));
}
