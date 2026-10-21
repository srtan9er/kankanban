import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceController} from '../src/webview/controller.ts';
import {openSession} from '../src/core/workspace.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {emptyViewState} from '../src/core/view-state.ts';
import {emptyInk,type InkStroke} from '../src/core/drawing.ts';
import {undoDescription,undoPreview} from '../src/core/undo-preview.ts';
const stroke=(id:string):InkStroke=>({id,color:'text',width:3,points:[{x:10,y:10},{x:20,y:20}]});
function fixture(){const b=createBufferedFs(),disk=createMemoryFs();return {disk,c:new WorkspaceController(openSession('/undo-info',{ops:b.ops}),emptyViewState(),b,toAsync(disk.ops))};}
test('next undo is immediately accurate in snapshots, uses the whole transaction and survives restart',async()=>{
 const {c,disk}=fixture(),id=(await c.execute({kind:'create',parent:null,title:'Sketch'})).createdId!;
 assert.equal(c.snapshot().undo?.kind,'新建卡片');assert.equal(c.snapshot().undo?.cardId,id);
 const doc={...emptyInk('doodle'),strokes:[stroke('a'),stroke('b')]};await c.execute({kind:'doodle-update',id,document:doc});
 assert.match(undoDescription(c.snapshot().undo!),/绘制.*Sketch.*2/);await c.execute({kind:'doodle-update',id,document:{...doc,strokes:[]},before:doc});
 const next=c.snapshot().undo!;assert.match(undoDescription(next),/擦除.*Sketch.*2/);
 const reopened=openSession('/undo-info',{ops:disk.ops});assert.deepEqual(undoPreview(reopened.state,reopened.events),next);
 await c.execute({kind:'undo',expectedEventId:next.key});assert.equal(c.snapshot().lastUndo?.key,next.key);assert.equal(c.session.state.cards.get(id)!.doodle!.strokes.length,2);
});
test('stale displayed undo is rejected instead of undoing an intervening change',async()=>{
 const {c}=fixture(),id=(await c.execute({kind:'create',parent:null,title:'Original'})).createdId!,expected=c.snapshot().undo!.key;
 await c.execute({kind:'edit',id,field:'title',value:'Another change'});await assert.rejects(c.execute({kind:'undo',expectedEventId:expected}),/撤销目标已变化/);assert.equal(c.session.state.cards.get(id)!.title,'Another change');
});
test('delete descriptions include subtree size and readonly or view-only changes do not replace undo feedback',async()=>{
 const {c}=fixture(),id=(await c.execute({kind:'create',parent:null,title:'Parent'})).createdId!;await c.execute({kind:'create',parent:id,title:'Child'});await c.execute({kind:'delete',id});const next=c.snapshot().undo!;assert.match(undoDescription(next),/删除.*Parent.*2/);await c.execute({kind:'undo'});await c.execute({kind:'window',id,open:true});assert.equal(c.snapshot().lastUndo?.key,next.key);
});
