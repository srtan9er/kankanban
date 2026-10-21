import {ScopedHistory} from '../src/core/scoped-history.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {executeAction,type Action} from '../src/core/actions.ts';
import {emptyInk} from '../src/core/drawing.ts';
import type {CanvasFrame} from '../src/core/canvas-frame.ts';
test('drawing connects cards in their displayed frames and undo restores both points and ownership',()=>{
 const s=openSession('/canvas-frame',{ops:createMemoryFs().ops}),parent=createCard(s,{parentId:null,title:'Plane',layout:'plane'}),a=createCard(s,{parentId:parent,title:'A',plane:{x:100,y:100,w:140,h:70,z:0}}),b=createCard(s,{parentId:parent,title:'B',plane:{x:1000,y:100,w:140,h:70,z:1}}),c=createCard(s,{parentId:parent,title:'Unrelated',plane:{x:3000,y:100,w:140,h:70,z:2}});
 const before=JSON.stringify([...s.state.children]),frame:CanvasFrame={offsets:{[`card:${a}`]:{x:0,y:0},[`card:${b}`]:{x:-740,y:0},[`card:${c}`]:{x:-1000,y:0},'stroke:line':{x:0,y:0}}},document={...emptyInk('ink',3500,500),strokes:[{id:'line',color:'text' as const,width:3,points:[{x:90,y:90},{x:410,y:180}]}]};
 executeAction(s,{kind:'doodle-update',id:parent,document,frame} as Action&{frame:CanvasFrame});const group=s.state.cards.get(parent)!.doodle!.groups!.find(g=>g.strokes.includes('line'))!;assert.deepEqual([...group.cards].sort(),[a,b].sort());assert.equal((s.state.children.get(parent)!.find(e=>e.id===c) as {x:number}).x,3000);executeAction(s,{kind:'undo'});assert.equal(JSON.stringify([...s.state.children]),before);assert.equal(s.state.cards.get(parent)!.doodle,null);
});


test('invalid presentation frames reject before changing any content or undo history',()=>{
 const s=openSession('/invalid-frame',{ops:createMemoryFs().ops}),parent=createCard(s,{parentId:null,title:'Plane',layout:'plane'}),before=JSON.stringify(s.events);
 assert.throws(()=>executeAction(s,{kind:'doodle-update',id:parent,document:emptyInk('ink'),frame:{offsets:{'stroke:bad':{x:Infinity,y:0}}}}));
 assert.equal(JSON.stringify(s.events),before);assert.equal(s.state.cards.get(parent)!.doodle,null);
});


test('canvas attachment transactions use the plane card history and restore positions atomically',()=>{
 const s=openSession('/frame-history',{ops:createMemoryFs().ops}),parent=createCard(s,{parentId:null,layout:'plane'}),a=createCard(s,{parentId:parent,plane:{x:100,y:100,w:140,h:70,z:0}}),b=createCard(s,{parentId:parent,plane:{x:1000,y:100,w:140,h:70,z:1}}),h=new ScopedHistory();
 const frame={offsets:{[`card:${a}`]:{x:0,y:0},[`card:${b}`]:{x:-740,y:0},'stroke:s':{x:0,y:0}}},document={...emptyInk('ink',2000,600),strokes:[{id:'s',color:'text' as const,width:3,points:[{x:90,y:90},{x:410,y:180}]}]};
 executeAction(s,{kind:'doodle-update',id:parent,document,frame});assert.equal((s.state.children.get(parent)![1] as {x:number}).x,260);assert.ok(h.peek(s,'undo',parent));h.run(s,'undo',parent);assert.equal((s.state.children.get(parent)![1] as {x:number}).x,1000);assert.equal(s.state.cards.get(parent)!.doodle,null);h.run(s,'redo',parent);assert.equal((s.state.children.get(parent)![1] as {x:number}).x,260);assert.equal(s.state.cards.get(parent)!.doodle!.strokes.length,1);
});
