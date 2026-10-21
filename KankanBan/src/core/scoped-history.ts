import {transact,emitHistoryEvent,type Session} from './workspace.ts';
import type {CardEvent,CardFields} from './types.ts';
import type {CoreState} from './state.ts';
import {fieldKeyOf} from './state.ts';
import {undoPreview,type UndoPreview} from './undo-preview.ts';
import {collectSubtree,stableStringify} from './subtree.ts';
import {locateEntry} from './indexes.ts';
import {uiText} from '../i18n/text.ts';
export type HistoryDirection='undo'|'redo';
export type HistoryNotice={key:string;direction:HistoryDirection;entry:UndoPreview};
type Unit={id:string;scope:string|null;events:CardEvent[];active:boolean;discarded:boolean;preview?:UndoPreview|null};
const equal=(a:unknown,b:unknown)=>stableStringify(a)===stableStringify(b);
const fields=(card:CardFields)=>{const {updatedAt:_updatedAt,...rest}=card;return rest;};
const conflict=():never=>{throw new Error(uiText('undo.conflict'));};
function scopeOf(events:readonly CardEvent[]):string|null|undefined{
 if(events.every(e=>e.type==='field_set'&&e.path==='/layoutSizes'))return undefined;
 if(events.some(e=>e.type==='card_create'&&['000','001','002','003'].includes(e.cardId)))return undefined;
 const edits=events.filter((e):e is Extract<CardEvent,{type:'field_set'}>=>e.type==='field_set'&&['/title','/content','/images','/doodle'].includes(e.path));
 const spatial=events.find(e=>e.type==='card_move'&&e.fromParent!==null&&e.fromParent===e.toParent&&e.addedEntry&&'x'in e.addedEntry);
 const id=edits[0]?.cardId??(spatial?.type==='card_move'?spatial.fromParent:null);if(!id||edits.some(e=>e.cardId!==id))return null;
 const content=events.every(e=>e.type==='field_set'&&e.cardId===id&&['/title','/content','/images','/doodle','/overrides','/prefabBase'].includes(e.path)||e.type==='card_move'&&e.fromParent===id&&e.toParent===id||e.type==='child_update'&&e.parentId===id);
 return content?id:null;
}
/** One index owned by the writer. Windows receive only availability/notification summaries. */
export class ScopedHistory{
 private summaryState:CoreState|undefined;private summaryTail:CardEvent|undefined;private summaryValue:Record<string,{undo:UndoPreview|null;redo:UndoPreview|null}>={};
 private undone=new Map<string|null,Set<Unit>>();
 private units:Unit[]=[];private byId=new Map<string,Unit>();private length=0;private tail:CardEvent|undefined;
 sync(events:readonly CardEvent[]):void{
  if(this.length>events.length||this.length>0&&events[this.length-1]!==this.tail){this.units=[];this.byId.clear();this.undone.clear();this.length=0;}
  for(let at=this.length;at<events.length;){
   const first=events[at]!,group=[first];at++;
   if(first.transactionId)while(at<events.length&&events[at]?.transactionId===first.transactionId)group.push(events[at++]!);
   if(first.history){const unit=this.byId.get(first.history.unitId);if(unit){unit.active=first.history.direction==='redo';const undone=this.undone.get(unit.scope)??new Set<Unit>();if(unit.active)undone.delete(unit);else undone.add(unit);this.undone.set(unit.scope,undone);}continue;}
   const scope=scopeOf(group);if(scope===undefined)continue;
   for(const unit of this.undone.get(scope)??[])unit.discarded=true;this.undone.delete(scope);
   const unit:Unit={id:group.at(-1)!.id,scope,events:group,active:true,discarded:false};this.units.push(unit);this.byId.set(unit.id,unit);
  }
  this.length=events.length;this.tail=events.at(-1);
 }
 private next(s:Session,direction:HistoryDirection,scope:string|null):Unit|undefined{
  this.sync(s.events);const candidates=this.units.filter(u=>u.scope===scope&&!u.discarded&&u.active===(direction==='undo'));
  return direction==='undo'?candidates.at(-1):candidates[0];
 }
 private preview(state:CoreState,unit:Unit):UndoPreview|null{unit.preview??=undoPreview(state,unit.events);const title=state.cards.get(unit.preview!.cardId)?.title.replace(/\s+/g,' ').trim().slice(0,60);return unit.preview?{...unit.preview,...(title?{title}:{})}:null;}
 peek(s:Session,direction:HistoryDirection,scope:string|null):UndoPreview|null{const unit=this.next(s,direction,scope);return unit?this.preview(s.state,unit):null;}
 summaries(s:Session):Record<string,{undo:UndoPreview|null;redo:UndoPreview|null}>{
  this.sync(s.events);if(this.summaryState===s.state&&this.summaryTail===s.events.at(-1))return this.summaryValue;const chosen=new Map<string,{undo?:Unit;redo?:Unit}>();
  for(const u of this.units)if(!u.discarded){const key=u.scope??'$tree',pair=chosen.get(key)??{};if(u.active)pair.undo=u;else pair.redo??=u;chosen.set(key,pair);}
  this.summaryState=s.state;this.summaryTail=s.events.at(-1);return this.summaryValue=Object.fromEntries([...chosen].map(([key,pair])=>[key,{undo:pair.undo?this.preview(s.state,pair.undo):null,redo:pair.redo?this.preview(s.state,pair.redo):null}]));
 }
 run(s:Session,direction:HistoryDirection,scope:string|null,expected?:string):UndoPreview|null{
  const unit=this.next(s,direction,scope);if(expected&&unit?.id!==expected)throw new Error(uiText('undo.changed'));if(!unit)return null;
  const preview=this.preview(s.state,unit)!;
  transact(s,draft=>{for(const original of direction==='undo'?[...unit.events].reverse():unit.events){
   for(const event of compensation(draft.state,original,direction))emitHistoryEvent(draft,event,{unitId:unit.id,direction});
  }});
  this.sync(s.events);return preview;
 }
}
function compensation(state:CoreState,event:CardEvent,direction:HistoryDirection):CardEvent[]{
 const inverse=direction==='undo',card=state.cards.get(event.cardId);
 const one=(payload:Partial<CardEvent>)=>[{...event,...payload} as CardEvent];
 const value=(v:unknown)=>event.type!=='field_set'?v:event.path==='/images'?v??[]:['/layoutSizes','/prefabBase','/doodle'].includes(event.path)?v??null:v;
 switch(event.type){
  case 'field_set':{
   if(!card||card.deleted||!equal(value((card as unknown as Record<string,unknown>)[fieldKeyOf(event.path)]),value(inverse?event.to:event.from)))conflict();
   return one({from:inverse?event.to:event.from,to:inverse?event.from:event.to});
  }
  case 'child_add':case 'child_remove':{
   const remove=event.type==='child_add'?inverse:!inverse,list=state.children.get(event.parentId)??[];
   if(remove&&!equal(list[event.index],event.entry))conflict();
   return one({type:remove?'child_remove':'child_add'});
  }
  case 'child_update':{
   if(!equal(state.children.get(event.parentId)?.[event.index],inverse?event.entry:event.from))conflict();
   return one({from:inverse?event.entry:event.from,entry:inverse?event.from:event.entry});
  }
  case 'card_move':{
   const parent=inverse?event.toParent:event.fromParent,index=inverse?event.index:event.fromIndex,entry=inverse?event.addedEntry:event.removedEntry,located=locateEntry(state,event.cardId);
   if(!card||card.deleted||(parent===null?!!located:located?.parentId!==parent||located?.index!==index||!equal(located?.entry,entry)))conflict();
   return inverse?one({fromParent:event.toParent,toParent:event.fromParent,fromIndex:event.index,index:event.fromIndex,removedEntry:event.addedEntry,addedEntry:event.removedEntry}):one({});
  }
  case 'layout_change':{
   if(!card||card.deleted||card.layout!==(inverse?event.to:event.from)||!equal(state.children.get(event.cardId)??[],inverse?event.after:event.before))conflict();
   return inverse?one({from:event.to,to:event.from,before:event.after,after:event.before}):one({});
  }
  case 'card_create':{
   if(!inverse){if(card&&!card.deleted)conflict();return one({});}
   if(!card||card.deleted||!equal(fields(card),fields(event.fields)))conflict();
   const subtree=collectSubtree(state,event.cardId);if(subtree.ids.length!==1)conflict();
   const located=locateEntry(state,event.cardId);if((located?.parentId??null)!==event.parentId||!equal(located?.entry??null,event.entry))conflict();
   return [{type:'card_delete',cardId:event.cardId,parentId:located?.parentId??null,removedIndex:located?.index??null,removedEntry:located?.entry??null,subtree:subtree.snapshot} as CardEvent];
  }
  case 'card_delete':{
   if(!inverse){
    if(!card||card.deleted)conflict();const subtree=collectSubtree(state,event.cardId);
    if(!equal(Object.fromEntries(Object.entries(subtree.snapshot.cards).map(([id,c])=>[id,fields(c)])),Object.fromEntries(Object.entries(event.subtree.cards).map(([id,c])=>[id,fields(c)])))||!equal(subtree.snapshot.children,event.subtree.children))conflict();
    const located=locateEntry(state,event.cardId);if((located?.parentId??null)!==event.parentId||!equal(located?.entry??null,event.removedEntry))conflict();return one({subtree:subtree.snapshot,parentId:located?.parentId??null,removedIndex:located?.index??null,removedEntry:located?.entry??null});
   }
   if(Object.keys(event.subtree.cards).some(id=>state.cards.get(id)&&!state.cards.get(id)!.deleted))conflict();
   const restored:CardEvent[]=Object.values(event.subtree.cards).map(fields=>({type:'card_create',cardId:fields.id,fields,parentId:null,entry:null} as CardEvent));
   for(const [parentId,list] of Object.entries(event.subtree.children))for(const [index,entry] of list.entries())restored.push({type:'child_add',cardId:parentId,parentId,index,entry} as CardEvent);
   if(event.parentId&&event.removedEntry&&event.removedIndex!==null)restored.push({type:'child_add',cardId:event.parentId,parentId:event.parentId,index:event.removedIndex,entry:event.removedEntry} as CardEvent);
   return restored;
  }
 }
}
