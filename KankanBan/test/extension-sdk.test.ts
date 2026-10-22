import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {newGame} from '../src/extensions/minesweeper/game.ts';
import {createExtensionContext} from '../src/webview/extension-context.ts';
import {counterDefinition} from './fixtures/counter-extension.ts';
import {minesweeperExtension} from '../src/extensions/minesweeper/definition.ts';
import {gitExtension} from '../src/extensions/git/definition.ts';
import {copyExtensionState} from '../src/extensions/definition.ts';

test('extension business state is separate from settings and old games survive migration and configuration',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),view=emptyViewState(),game=newGame('easy',42);
 view.extensions={minesweeper:{installed:true,enabled:true,config:{game}}};
 const c=new WorkspaceController(openSession('/separate',{ops:buffer.ops}),view,buffer,toAsync(disk.ops));
 await c.attachExtensions();
 const preference=c.view.extensions!.minesweeper!;
 assert.equal(preference.config.game,undefined,'a saved game must not be exposed as user configuration');
 assert.deepEqual(preference.state?.value.game,game);
 await c.execute({kind:'extension-control',id:'minesweeper',method:'configure',config:{difficulty:'medium'}});
 assert.deepEqual(c.view.extensions!.minesweeper!.state?.value.game,game,'editing settings must not restart a saved game');
 assert.deepEqual(readViewState('/separate',disk.ops).extensions!.minesweeper!.state,c.view.extensions!.minesweeper!.state);
});

test('two contexts share saved state; snapshots and card reads cannot mutate the writer',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),c=new WorkspaceController(openSession('/contexts',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(disk.ops),[counterDefinition]);await c.attachExtensions();
 const first=createExtensionContext({controller:c,definition:counterDefinition,send:r=>c.execute(r),windowId:'one',close:()=>{}}),second=createExtensionContext({controller:c,definition:counterDefinition,send:r=>c.execute(r),windowId:'two',close:()=>{}});
 let updates=0;second.context.subscribe(()=>{updates++;});
 await first.context.invoke('increment');assert.equal(second.context.getSnapshot().state!.value.count,1);assert.ok(updates>0);
 second.context.getSnapshot().state!.value.count=900;
 assert.equal(c.view.extensions!.counter!.state!.value.count,1);
 await first.context.saveState({version:1,value:{count:5}});assert.equal(second.context.getSnapshot().state!.value.count,5);
 await second.context.invoke('increment');assert.equal(first.context.getSnapshot().state!.value.count,6);
 first.dispose();second.dispose();
});

test('card writes use core history and collaboration; permissions and stale edits are enforced by the writer',async()=>{
 const buffer=createBufferedFs(),c=new WorkspaceController(openSession('/extension-cards',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops),[counterDefinition]);await c.attachExtensions();
 const {context,dispose}=createExtensionContext({controller:c,definition:counterDefinition,send:r=>c.execute(r),windowId:'one',close:()=>{}});
 try{
  const parent=await context.cards.create({parent:null,title:'parent'}),child=await context.cards.create({parent,title:'child'});
  assert.deepEqual(context.cards.list(parent).map(card=>card.id),[child]);assert.ok(!context.cards.list(null).some(card=>card.id===child));
  const card=context.cards.read(child);card.title='cannot write';assert.equal(context.cards.read(child).title,'child');
  await context.cards.edit(child,'content','new','');assert.ok(c.history.summaries(c.session)[child]?.undo);
  await assert.rejects(context.cards.edit(child,'content','stale',''),/修改|冲突|更新/);
  await context.cards.layout(parent,'ordered');await context.cards.move(child,null,0);
  assert.equal(context.cards.list(parent).length,0);assert.ok(context.cards.list(null).some(card=>card.id===child));
  await context.openCard(child);await context.openCard(child);assert.equal(c.view.openWindows.filter(id=>id.startsWith(child)).length,2);
  await context.cards.delete(child);assert.equal(c.session.state.cards.get(child)!.deleted,true);
  assert.ok(c.journal.operations.some(operation=>operation.operation==='edit'));
  await c.execute({kind:'extension-control',id:'counter',method:'disable'});
  assert.throws(()=>context.cards.read(parent),/启用/);await assert.rejects(context.cards.create({parent:null}),/启用/);
 }finally{dispose();}
 const denied=new WorkspaceController(c.session,emptyViewState(),buffer,toAsync(createMemoryFs().ops),[minesweeperExtension]);await denied.attachExtensions();
 await assert.rejects(denied.execute({kind:'extension-card',id:'minesweeper',action:{kind:'create',parent:null}}),/cards:write/);
});

test('state validation rejects malformed, oversized and future data before changing a service',async()=>{
 const buffer=createBufferedFs(),c=new WorkspaceController(openSession('/validation',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops),[counterDefinition]);await c.attachExtensions();
 for(const state of [{version:0,value:{}},{version:1,value:{x:NaN}},{version:1,value:{x:()=>0}},{version:1,value:{x:'x'.repeat(2*1024*1024)}}])assert.throws(()=>copyExtensionState(state));
 await assert.rejects(c.execute({kind:'extension-state',id:'counter',state:{version:2,value:{count:7}}}));
 assert.equal(c.view.extensions!.counter!.state!.value.count,0);
});

test('background completion is hidden from extension views and private reads never become collaboration events',async()=>{
 const buffer=createBufferedFs(),c=new WorkspaceController(openSession('/native-context',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops));let next=0;
 await c.attachExtensions(async(channel)=>channel==='start'?{jobId:++next}:channel==='job'?{id:'git',state:'done',result:{root:'/repo'}}:{root:'/repo'});
 const {context,dispose}=createExtensionContext({controller:c,definition:gitExtension,send:r=>c.execute(r),windowId:'native',close:()=>{}});
 try{
  const before=c.journal.operations.length;assert.deepEqual(await context.invoke('status'),{root:'/repo'});assert.equal(c.journal.operations.length,before);assert.equal(c.hasExtensionJobs,false);
  await context.invoke('fetch');assert.equal(c.journal.operations.filter(entry=>entry.operation==='extension-result').length,1);
 }finally{dispose();}
});

test('one definition supplies service, resources, tutorial and view without adding another dispatch branch',async()=>{
 const {counterDefinition}=await import('./fixtures/counter-extension.ts');
 const buffer=createBufferedFs(),disk=createMemoryFs(),backend=toAsync(disk.ops);
 const c=new WorkspaceController(openSession('/counter',{ops:buffer.ops}),emptyViewState(),buffer,backend,[counterDefinition]);
 await c.attachExtensions();const operations=c.journal.operations.length;
 await c.execute({kind:'extension-invoke',id:'counter',method:'increment',args:{}});
 assert.equal(c.view.extensions!.counter!.state?.value.count,1);
 assert.equal(c.journal.operations.length,operations);
 await c.execute({kind:'extension-control',id:'counter',method:'uninstall'});
 await c.execute({kind:'extension-control',id:'counter',method:'install'});
 assert.equal(c.view.extensions!.counter!.state?.value.count,1);
 const restored=new WorkspaceController(c.session,readViewState('/counter',disk.ops),buffer,backend,[counterDefinition]);
 await restored.attachExtensions();assert.equal(restored.view.extensions!.counter!.state?.value.count,1);
});

test('failed initialization disposes the partial service and a retry is not stuck behind a duplicate registration',async()=>{
 let starts=0,disposed=0;
 const definition={...counterDefinition,createService:()=>({...counterDefinition.createService({workspaceRoot:'/retry'})!,async initialize(){if(++starts===1)throw new Error('boot failure');},async dispose(){disposed++;}})};
 const buffer=createBufferedFs(),c=new WorkspaceController(openSession('/retry',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(createMemoryFs().ops),[definition]);
 await c.attachExtensions();assert.match(c.error,/boot failure/);assert.equal(c.extensions.list().length,0);assert.equal(disposed,1);
 await c.execute({kind:'extension-control',id:'counter',method:'enable'});assert.equal(c.error,'');assert.equal(c.extensions.list().length,1);
 await c.disposeExtensions();assert.equal(disposed,2);assert.equal(c.extensions.list().length,0);
});
