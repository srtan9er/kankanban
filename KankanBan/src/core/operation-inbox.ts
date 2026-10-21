import type {Operation} from './collaboration.ts';
import {collaborationRelevant} from './operation-policy.ts';

type Data=Record<string,unknown>;
const object=(value:unknown):Data=>value && typeof value==='object' && !Array.isArray(value)?value as Data:{};
type Row={record:Operation;covered:number};
type Queue={from:number;rows:Row[];slots:Map<string,number>;lastMove?:string};
type Change={key:string;event:Data;request:Data;wrapped:boolean};
function change(record:Operation):Change|undefined {
 const d=object(record.details),request=object(d.request);
 // Multi-event transactions can include prefab/ink ownership effects. Keep them intact.
 const events=Array.isArray(d.events)?d.events:undefined;
 if(events && events.length!==1)return;
 let event=events?object(events[0]):d;
 if(!event.type && ['edit','set_field'].includes(record.operation)){
  const path=request.path ?? (request.field?'/'+request.field:undefined),cardId=request.cardId ?? request.id;
  if(!cardId || !['/title','/content'].includes(String(path)))return;
  event={type:'field_set',cardId,path,from:request.before,to:request.value};
 }
 if(typeof event.cardId!=='string')return;
 if(event.type==='field_set' && ['/title','/content','/doodle','/images'].includes(String(event.path)))return {key:JSON.stringify([event.cardId,event.path]),event,request,wrapped:event!==d};
 if(event.type==='card_move')return {key:JSON.stringify([event.cardId,'move']),event,request,wrapped:event!==d};
 return;
}
function merge(first:Operation,last:Operation,a:Change,b:Change):Operation {
 const event=b.event.type==='card_move'?{...b.event,fromParent:a.event.fromParent,fromIndex:a.event.fromIndex,removedEntry:a.event.removedEntry}:{...b.event,from:a.event.from};
 const request={...b.request,...('before' in a.request?{before:a.request.before}:{})};
 const details=b.wrapped?{request,events:[event]}:event;
 const head=first as Operation & {seqStart?:number;startedAt?:number;count?:number},tail=last as Operation & {count?:number};
 return {...last,details,seqStart:head.seqStart ?? first.seq,seqEnd:last.seq,startedAt:head.startedAt ?? first.timestamp,count:(head.count ?? 1)+(tail.count ?? 1)} as Operation;
}

/** Per-reader pending results, separate from the immutable journal and undo history.
 * Durable reader checkpoints + the journal reconstruct queues after a restart.
 * A delivery detaches its snapshot; later changes enter a fresh queue.
 */
export class OperationInboxes {
 private queues=new Map<string,Queue>();
 private add(queue:Queue,record:Operation):void {
  const next=change(record);
  // Other cards' moves can change sibling indexes. Do not rewrite their ordering.
  if(next?.event.type==='card_move'){
   if(queue.lastMove && queue.lastMove!==next.key)queue.slots.delete(queue.lastMove);
   queue.lastMove=next.key;
  }
  const index=next?queue.slots.get(next.key):undefined,previous=index===undefined?undefined:queue.rows[index];
  if(next && previous && previous.record.actor.kind===record.actor.kind && previous.record.actor.id===record.actor.id && previous.record.actor.name===record.actor.name){
   previous.record=merge(previous.record,record,change(previous.record)!,next);previous.covered++;return;
  }
  if(!next)queue.slots.clear(); // Deletes, undo, creation and compound changes are ordering barriers.
  if(next)queue.slots.set(next.key,queue.rows.length);
  queue.rows.push({record,covered:1});
 }
 append(record:Operation):void {
  if(!collaborationRelevant(record.operation,record.details))return;
  for(const [actor,queue] of this.queues)if(actor!==`${record.actor.kind}:${record.actor.id}`)this.add(queue,record);
 }
 confirm(actor:string,through:number):void {
  const queue=this.queues.get(actor);if(queue && queue.from<through)this.queues.delete(actor);
 }
 take(actor:string,from:number,through:number,source:()=>Iterable<Operation>):Row[] {
  let queue=this.queues.get(actor);
  if(!queue || queue.from!==from){queue={from,rows:[],slots:new Map()};for(const record of source())this.add(queue,record);}
  const rows=queue.rows.slice().sort((a,b)=>a.record.seq-b.record.seq);
  this.queues.set(actor,{from:through,rows:[],slots:new Map()});
  return rows;
 }
}
