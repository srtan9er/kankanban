const guarded=new WeakSet<Event>(),installed=new WeakMap<Document,()=>void>();
/** Permanently cancel browser Tab traversal; editor commands still receive the key. */
export function installTabFocusGuard(doc:Document):()=>void{
 const previous=installed.get(doc);if(previous)return previous;
 const target:EventTarget=doc.defaultView??doc;
 const cancel=(event:Event)=>{
  if((event as KeyboardEvent).key!=='Tab')return;
  const alreadyPrevented=event.defaultPrevented;event.preventDefault();
  if(!alreadyPrevented&&event.defaultPrevented)guarded.add(event);
 };
 target.addEventListener('keydown',cancel,true);
 const dispose=()=>{target.removeEventListener('keydown',cancel,true);installed.delete(doc);};installed.set(doc,dispose);return dispose;
}
/** Allows Tab commands past their editor's normal defaultPrevented guard. */
export function wasTabFocusGuarded(event:Event):boolean{return guarded.has(event);}
