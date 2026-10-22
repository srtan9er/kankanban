/** Window-local feedback only: never persisted or included in collaboration history. */
export type MessageAction={label:string;run:()=>void|Promise<unknown>};
export type MessageInput={id:string;text:string;detail?:string;kind?:'info'|'success'|'error';duration?:number;action?:MessageAction;audience?:'history'};
export type MessageItem=MessageInput&{expiresAt:number;exitAt?:number};
export const MESSAGE_FADE_MS=200;
export const MESSAGE_DURATION_MS=3000;
export const MESSAGE_EVENT='kkb:message';
export function postMessage(message:MessageInput):void{window.dispatchEvent(new window.CustomEvent(MESSAGE_EVENT,{detail:message}));}

export class MessageStore{
 private items:MessageItem[]=[];
 private listeners=new Set<()=>void>();
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 snapshot=()=>this.items;
 private change(items:MessageItem[]){this.items=items;for(const listener of this.listeners)listener();}
 upsert=(message:MessageInput,now=Date.now())=>{
  const duration=message.kind==='error'?Infinity:message.duration&&message.duration>0?message.duration:MESSAGE_DURATION_MS;
  const next:MessageItem={...message,expiresAt:now+duration};
  const active=this.items.filter(item=>item.exitAt===undefined),index=active.findIndex(item=>item.id===message.id);
  if(index>=0){active[index]=next;this.change([...active,...this.items.filter(item=>item.exitAt!==undefined&&item.id!==message.id)]);return;}
  const previous=active.filter(item=>item.id!==message.id),overflow=previous[2];
  const leaving=overflow?{...overflow,exitAt:now}:this.items.find(item=>item.exitAt!==undefined&&item.id!==message.id);
  this.change([next,...previous.slice(0,2),...(leaving?[leaving]:[])]);
 };
 dismiss=(id:string,now=Date.now())=>{
  const target=this.items.find(item=>item.id===id&&item.exitAt===undefined);if(!target)return;
  this.change([...this.items.filter(item=>item.id!==id&&item.exitAt===undefined),{...target,exitAt:now}]);
 };
 remove=(id:string)=>{if(this.items.some(item=>item.id===id))this.change(this.items.filter(item=>item.id!==id));};
 advance=(now=Date.now())=>{
  this.change(this.items.flatMap(item=>item.exitAt!==undefined?item.exitAt+MESSAGE_FADE_MS<=now?[]:[item]:[item.expiresAt<=now?{...item,exitAt:now}:item]));
 };
}
