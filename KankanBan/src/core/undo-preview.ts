import type {CardEvent} from './types.ts';
import type {CoreState} from './state.ts';
import {uiText} from '../i18n/text.ts';
import {validInk} from './drawing.ts';

export type UndoPreview={key:string;cardId:string;kind:string;title:string;detail:string};
const excerpt=(value:unknown)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,60);
/** Summarize exactly the transaction undoLast will remove, including historical WALs. */
export function undoPreview(state:CoreState,events:readonly CardEvent[]):UndoPreview|null{
 const last=events.at(-1);if(!last)return null;
 let first=events.length-1;
 if(last.transactionId)while(first>0&&events[first-1]?.transactionId===last.transactionId)first--;
 const group=events.slice(first),primary=group[0]!;
 if(group.some(e=>e.type==='card_create'&&['000','001','002','003'].includes(e.cardId)))return null;
 const deletion=group.find(e=>e.type==='card_delete'),creation=group.find(e=>e.type==='card_create'),layout=group.find(e=>e.type==='layout_change'),move=group.find(e=>e.type==='card_move');
 const ink=group.find(e=>e.type==='field_set'&&e.path==='/doodle'),text=group.find(e=>e.type==='field_set'&&['/title','/content'].includes(e.path));
 const event=deletion??creation??layout??text??ink??move??primary;
 const cardId=event.cardId,title=excerpt(state.cards.get(cardId)?.title??(event.type==='card_delete'?event.subtree.fields.title:event.type==='card_create'?event.fields.title:cardId))||cardId;
 let kind:string=uiText('undo.change'),detail='';
 if(deletion?.type==='card_delete'){kind=uiText('undo.delete');detail=uiText('undo.cards',{arg0:Object.keys(deletion.subtree.cards).length});}
 else if(creation){kind=uiText('undo.create');detail=uiText('undo.cards',{arg0:group.filter(e=>e.type==='card_create').length});}
 else if(layout?.type==='layout_change'){kind=uiText('undo.layout');detail=uiText('undo.transition',{arg0:uiText(`undo.layout_${layout.from}`),arg1:uiText(`undo.layout_${layout.to}`)});}
 else if(text?.type==='field_set'){kind=uiText(text.path==='/title'?'undo.title':'undo.content');detail=uiText('undo.transition',{arg0:excerpt(text.from)||uiText('undo.empty'),arg1:excerpt(text.to)||uiText('undo.empty')});}
 else if(ink?.type==='field_set'){
  const before=validInk(ink.from)?ink.from.strokes:[],after=validInk(ink.to)?ink.to.strokes:[],old=new Set(before.map(s=>s.id)),next=new Set(after.map(s=>s.id));
  const added=after.filter(s=>!old.has(s.id)).length,removed=before.filter(s=>!next.has(s.id)).length;
  kind=uiText(removed&&!added?'undo.erase':added&&!removed?'undo.draw':'undo.ink');detail=uiText('undo.strokes',{arg0:added||removed||after.length});
 }
 else if(move?.type==='card_move'){kind=uiText('undo.move');detail=uiText('undo.transition',{arg0:move.fromParent?excerpt(state.cards.get(move.fromParent)?.title)||move.fromParent:uiText('undo.root'),arg1:move.toParent?excerpt(state.cards.get(move.toParent)?.title)||move.toParent:uiText('undo.root')});}
 else if(primary.type==='field_set'){kind=uiText('undo.property');detail=primary.path;}
 else if('parentId'in primary){kind=uiText('undo.order');}
 return {key:last.id,cardId,kind,title,detail};
}
export const undoDescription=(entry:UndoPreview)=>uiText('undo.description',{arg0:entry.kind,arg1:entry.title,arg2:entry.detail});
