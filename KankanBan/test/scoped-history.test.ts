import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {openSession,createCard,replayedState,setField,transact} from '../src/core/workspace.ts';
import {executeAction} from '../src/core/actions.ts';
import {ScopedHistory} from '../src/core/scoped-history.ts';
import {stableStringify} from '../src/core/subtree.ts';
const fixture=()=>{const disk=createMemoryFs(),s=openSession('/history',{ops:disk.ops}),a=createCard(s,{parentId:null,title:'A'}),b=createCard(s,{parentId:null,title:'B'});return {disk,s,a,b,h:new ScopedHistory()};};
test('card undo/redo ignores edits to another card and survives reopening with append-only history',()=>{
 const {disk,s,a,b,h}=fixture();executeAction(s,{kind:'edit',id:a,field:'content',value:'A1'});executeAction(s,{kind:'edit',id:b,field:'content',value:'B1'});const prefix=JSON.stringify(s.events);
 h.run(s,'undo',a);assert.equal(s.state.cards.get(a)?.content,'');assert.equal(s.state.cards.get(b)?.content,'B1');assert.ok(JSON.stringify(s.events).startsWith(prefix.slice(0,-1)));
 const restored=openSession('/history',{ops:disk.ops}),again=new ScopedHistory();again.run(restored,'redo',a);assert.equal(restored.state.cards.get(a)?.content,'A1');assert.equal(restored.state.cards.get(b)?.content,'B1');
 assert.deepEqual(replayedState(restored),restored.state);
});
test('editing a different card preserves redo; editing the same card clears only its redo',()=>{
 const {s,a,b,h}=fixture();executeAction(s,{kind:'edit',id:a,field:'title',value:'A1'});h.run(s,'undo',a);executeAction(s,{kind:'edit',id:b,field:'title',value:'B1'});assert.ok(h.peek(s,'redo',a));executeAction(s,{kind:'edit',id:a,field:'title',value:'A2'});assert.equal(h.peek(s,'redo',a),null);
});
test('structure history restores a deleted subtree with the same identities and preserves unrelated content',()=>{
 const {s,a,b,h}=fixture();const child=executeAction(s,{kind:'create',parent:a,title:'Child'}).createdId!;executeAction(s,{kind:'delete',id:a});executeAction(s,{kind:'edit',id:b,field:'content',value:'Keep'});
 h.run(s,'undo',null);assert.equal(s.state.cards.get(a)?.deleted,false);assert.equal(s.state.cards.get(child)?.deleted,false);assert.equal(s.state.children.get(a)?.[0]?.id,child);assert.equal(s.state.cards.get(b)?.content,'Keep');assert.deepEqual(replayedState(s),s.state);
 h.run(s,'redo',null);assert.equal(s.state.cards.get(child)?.deleted,true);assert.deepEqual(replayedState(s),s.state);
});
test('a later cross-card change cannot be overwritten by stale card content history',()=>{
 const {s,a,h}=fixture();executeAction(s,{kind:'edit',id:a,field:'content',value:'A1'});h.sync(s.events);
 // Simulate a later structural unit containing this field and another card.
 const b=executeAction(s,{kind:'create',parent:null,title:'Other'}).createdId!;
 executeAction(s,{kind:'edit',id:a,field:'content',value:'Newer'});h.sync(s.events);
 // The latest own edit is undoable; a detached/stale target must be rejected atomically.
 const target=h.peek(s,'undo',a)!;executeAction(s,{kind:'edit',id:b,field:'content',value:'Other'});executeAction(s,{kind:'delete',id:a});const before=stableStringify([...s.state.cards]);
 assert.ok(target);
 assert.throws(()=>h.run(s,'undo',a,target.key));assert.equal(stableStringify([...s.state.cards]),before);
});
test('move, layout, create and whole-board transactions undo and redo through the same reducers',()=>{
 const {disk,s,a,b,h}=fixture();const child=executeAction(s,{kind:'create',parent:a,title:'Child'}).createdId!;
 executeAction(s,{kind:'move',id:child,parent:b,index:0});h.run(s,'undo',null);assert.equal(s.state.children.get(a)?.[0]?.id,child);h.run(s,'redo',null);assert.equal(s.state.children.get(b)?.[0]?.id,child);
 executeAction(s,{kind:'layout',id:b,layout:'ordered'});h.run(s,'undo',null);assert.equal(s.state.cards.get(b)?.layout,'plain');h.run(s,'redo',null);assert.equal(s.state.cards.get(b)?.layout,'ordered');
 const board=executeAction(s,{kind:'create',parent:null,layout:'columns'}).createdId!;assert.equal(s.state.children.get(board)?.length,3);h.run(s,'undo',null);assert.equal(s.state.cards.get(board)?.deleted,true);h.run(s,'redo',null);assert.equal(s.state.children.get(board)?.length,3);assert.deepEqual(replayedState(s),s.state);assert.deepEqual(openSession('/history',{ops:disk.ops}).state,s.state);
});
test('structural undo will not delete a newly created card after its contents have been edited',()=>{
 const {s,h}=fixture();const id=executeAction(s,{kind:'create',parent:null}).createdId!;executeAction(s,{kind:'edit',id,field:'content',value:'Do not lose'});const before=s.events.length;
 assert.throws(()=>h.run(s,'undo',null),/后续操作/);assert.equal(s.events.length,before);assert.equal(s.state.cards.get(id)?.deleted,false);
 h.run(s,'undo',id);h.run(s,'undo',null);assert.equal(s.state.cards.get(id)?.deleted,true);
});
test('restoring a subtree writes each card once rather than embedding the whole subtree in every event',()=>{
 const {disk,s,a,h}=fixture();for(let i=0;i<20;i++)executeAction(s,{kind:'create',parent:a,title:String(i),content:'x'.repeat(200)});
 executeAction(s,{kind:'delete',id:a});const before=disk.ops.readFile('/history/.kkb/events.jsonl'),deletion=JSON.stringify(s.events.at(-1)!);h.run(s,'undo',null);
 const appended=disk.ops.readFile('/history/.kkb/events.jsonl').slice(before.length);assert.ok(appended.length<deletion.length*4,JSON.stringify({appended:appended.length,deletion:deletion.length}));
 assert.ok(s.events.filter(e=>e.history?.direction==='undo').every(e=>!('subtree'in e)||e.type==='card_delete'));
});
test('nullable prefab baselines undo and redo without invalid field values',()=>{
 const {s,a,h}=fixture();transact(s,draft=>setField(draft,a,'/prefabBase','saved baseline'));
 h.run(s,'undo',null);assert.equal(s.state.cards.get(a)?.prefabBase??null,null);h.run(s,'redo',null);assert.equal(s.state.cards.get(a)?.prefabBase,'saved baseline');assert.deepEqual(replayedState(s),s.state);
});
test('a compound content and layout-size change restores a previously absent optional size field',()=>{
 const {s,a,h}=fixture();transact(s,draft=>{setField(draft,a,'/content','Changed');setField(draft,a,'/layoutSizes',{plain:{height:180}});});
 h.run(s,'undo',null);assert.equal(s.state.cards.get(a)?.layoutSizes,undefined);assert.equal(s.state.cards.get(a)?.content,'');h.run(s,'redo',null);assert.deepEqual(s.state.cards.get(a)?.layoutSizes,{plain:{height:180}});assert.deepEqual(replayedState(s),s.state);
});
test('moving a child inside its plane belongs to that plane card, independently of another plane',()=>{
 const {s,h}=fixture(),p=executeAction(s,{kind:'create',parent:null,layout:'plane'}).createdId!,q=executeAction(s,{kind:'create',parent:null,layout:'plane'}).createdId!;
 const a=executeAction(s,{kind:'create',parent:p,x:10,y:10}).createdId!,b=executeAction(s,{kind:'create',parent:q,x:20,y:20}).createdId!;
 executeAction(s,{kind:'canvas-drop',id:a,parent:p,x:100,y:100});executeAction(s,{kind:'canvas-drop',id:b,parent:q,x:200,y:200});h.run(s,'undo',p);
 assert.equal((s.state.children.get(p)![0] as {x:number}).x,10);assert.equal((s.state.children.get(q)![0] as {x:number}).x,200);h.run(s,'redo',p);assert.equal((s.state.children.get(p)![0] as {x:number}).x,100);
});
