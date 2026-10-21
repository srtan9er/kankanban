import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceController,type Request} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {readCardBlockFolds,rebaseBlockFolds} from '../src/core/block-folds.ts';

test('card block folding persists per card, stays out of content history, and rebases with text edits',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),session=openSession('/folds',{ops:buffer.ops});
 const id=createCard(session,{parentId:null,title:'Quote',content:'> First\n> Second'}),other=createCard(session,{parentId:null,title:'Other',content:'> Other'});
 const c=new WorkspaceController(session,emptyViewState(),buffer,toAsync(disk.ops)),count=session.events.length;
 await c.execute({kind:'view',id,blockFold:{key:'blockquote:0',collapsed:false}} as Request);
 assert.deepEqual(c.view.cardBlockFolds?.[id],{'blockquote:0':false});
 assert.equal(session.events.length,count);assert.equal(session.state.cards.get(id)!.content,'> First\n> Second');
 assert.equal(c.view.cardBlockFolds?.[other],undefined);
 assert.deepEqual(readViewState('/folds',disk.ops).cardBlockFolds?.[id],{'blockquote:0':false});
 await c.execute({kind:'edit',id,field:'content',value:'Before\n> First\n> Second'});
 assert.deepEqual(c.view.cardBlockFolds?.[id],{'blockquote:7':false});
 await c.execute({kind:'view',id,blockFold:{key:'blockquote:7',collapsed:true}} as Request);
 assert.deepEqual(readViewState('/folds',disk.ops).cardBlockFolds?.[id],{'blockquote:7':true});
 await c.execute({kind:'undo'});
 assert.deepEqual(c.view.cardBlockFolds?.[id],{'blockquote:0':true});
});

test('fold metadata rejects malformed keys and drops deleted blocks instead of applying to ordinary text',()=>{
 assert.deepEqual(readCardBlockFolds({a:{'blockquote:0':false,'pre:7':true,'pre:-1':false,'blockquote:5':'false'},b:null}),{a:{'blockquote:0':false,'pre:7':true}});
 assert.deepEqual(rebaseBlockFolds({'blockquote:0':false},'> Quote\n\nText','Text'),{});
 assert.deepEqual(rebaseBlockFolds({'pre:0':false},'```\ncode\n```','Before\n```\ncode\n```'),{'pre:7':false});
});
