import type {Actor} from '../core/collaboration.ts';
import type {CardEvent} from '../core/types.ts';
import type {CoreState} from '../core/state.ts';
import {parentIndexOf} from '../core/indexes.ts';
import {undoPreview,type UndoPreview} from '../core/undo-preview.ts';
import {uiText} from '../i18n/text.ts';

/** Serializable, transient feedback. It never belongs in snapshots, WALs or AI inboxes. */
export type OperationFeedback={id:string;kind:'info'|'success'|'error'|'clear';text:string;detail?:string;actor?:Actor;timestamp?:number;changes?:UndoPreview[];cardCount?:number};
const visible=(event:CardEvent)=>event.type==='field_set'?!['/prefabBase','/overrides'].includes(event.path):!['child_add','child_remove'].includes(event.type);
export function changedCards(events:readonly CardEvent[]):Set<string>{
 const ids=new Set<string>();for(const event of events.filter(visible)){
  ids.add(event.cardId);if(event.type==='card_delete')for(const id of Object.keys(event.subtree.cards))ids.add(id);
 }return ids;
}
export function changedInstances(state:CoreState,events:readonly CardEvent[]):number{
 const parents=parentIndexOf(state),roots=new Set<string>();
 for(const id of changedCards(events)){
  let current:string|undefined=id,root:string|undefined;
  while(current){if(state.cards.get(current)?.prefabRef)root=current;current=parents.get(current);}
  if(root)roots.add(root);
 }return roots.size;
}
export class OperationFeedbackHub{
 private listeners=new Set<(notice:OperationFeedback)=>void>();
 private progressTokens=new Map<string,string>();
 private bursts=new Map<string,{at:number;ids:Set<string>;changes:Map<string,UndoPreview>}>();
 subscribe=(listener:(notice:OperationFeedback)=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 publish=(notice:OperationFeedback)=>{if(notice.kind!=='info')this.progressTokens.delete(notice.id);for(const listener of this.listeners)listener(notice);};
 beginProgress=(id:string)=>{const token=crypto.randomUUID();this.progressTokens.set(id,token);return token;};
 progress=(token:string,notice:OperationFeedback)=>{if(this.progressTokens.get(notice.id)===token)this.publish(notice);};
 clear=(id:string)=>this.publish({id,kind:'clear',text:''});
 ai(actor:Actor,state:CoreState,events:readonly CardEvent[],timestamp:number,rewound=false):void{
  const ids=changedCards(events);if(!ids.size)return;
  const previous=this.bursts.get(actor.id),burst=previous&&timestamp>=previous.at&&timestamp-previous.at<3000?previous:{at:timestamp,ids:new Set<string>(),changes:new Map<string,UndoPreview>()};
  burst.at=timestamp;for(const id of ids)burst.ids.add(id);
  for(const event of events.filter(visible)){
   const entry=undoPreview(state,[rewound&&event.type==='field_set'?{...event,from:event.to,to:event.from}:event]);if(!entry)continue;
   if(rewound)entry.kind=uiText('undo.done',{arg0:entry.kind});
   const key=`${entry.cardId}:${entry.kind}`;if(burst.changes.has(key)||burst.changes.size<100)burst.changes.set(key,entry);
  }
  this.bursts.delete(actor.id);this.bursts.set(actor.id,burst);if(this.bursts.size>16)this.bursts.delete(this.bursts.keys().next().value!);
  this.publish({id:`ai-changes:${actor.id}`,kind:'success',text:uiText('feedback.aiChanged',{arg0:actor.name,arg1:burst.ids.size}),actor,timestamp,changes:[...burst.changes.values()],cardCount:burst.ids.size});
 }
}
