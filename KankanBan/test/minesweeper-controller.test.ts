import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {readGame} from '../src/extensions/minesweeper/game.ts';

test('gameplay persists through the core writer, shares snapshots and creates no background job or AI feed noise',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),session=openSession('/mines',{ops:buffer.ops}),c=new WorkspaceController(session,emptyViewState(),buffer,toAsync(disk.ops));
 await c.attachExtensions();const game=()=>readGame(c.view.extensions!.minesweeper!.state!.value.game),id=game().id,operations=c.journal.operations.length,events=session.events.length;
 await c.execute({kind:'window',id:'ext-minesweeper__one',open:true});await c.execute({kind:'window',id:'ext-minesweeper__two',open:true});
 await c.execute({kind:'extension-invoke',id:'minesweeper',method:'reveal',args:{gameId:id,index:40}});
 assert.ok(game().revealed.length);assert.equal(c.hasExtensionJobs,false);assert.equal(session.events.length,events);assert.equal(c.journal.operations.length,operations);
 const mirror=new WorkspaceController(openSession('/mirror',{ops:createBufferedFs().ops}),emptyViewState(),createBufferedFs(),toAsync(createMemoryFs().ops));mirror.accept(c.snapshot());assert.deepEqual(mirror.view.extensions,c.view.extensions);
 const restored=readViewState('/mines',disk.ops);assert.deepEqual(readGame(restored.extensions!.minesweeper!.state!.value.game),game());
 const reloaded=new WorkspaceController(session,restored,buffer,toAsync(disk.ops));await reloaded.attachExtensions();assert.deepEqual(readGame(reloaded.view.extensions!.minesweeper!.state!.value.game),game());
 await c.execute({kind:'extension-control',id:'minesweeper',method:'disable'});assert.equal(c.view.openWindows.length,0);
 await assert.rejects(c.execute({kind:'extension-invoke',id:'minesweeper',method:'flag',args:{gameId:id,index:0}}));
 await c.execute({kind:'extension-control',id:'minesweeper',method:'enable'});assert.deepEqual(game(),readGame(restored.extensions!.minesweeper!.state!.value.game));
 await c.execute({kind:'extension-control',id:'minesweeper',method:'uninstall'});await c.execute({kind:'extension-control',id:'minesweeper',method:'install'});assert.deepEqual(game(),readGame(restored.extensions!.minesweeper!.state!.value.game));
});

test('a failed game save can be retried without repeating the turn or losing the last saved board',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),backend=toAsync(disk.ops);let failing=false;
 const nativeRename=backend.rename;backend.rename=async(from,to)=>{if(failing&&to.endsWith('view-state.json'))throw new Error('save blocked');return nativeRename(from,to);};
 const c=new WorkspaceController(openSession('/save-game',{ops:buffer.ops}),emptyViewState(),buffer,backend);await c.attachExtensions();
 const initial=readGame(c.view.extensions!.minesweeper!.state!.value.game);failing=true;
 await assert.rejects(c.execute({kind:'extension-invoke',id:'minesweeper',method:'flag',args:{gameId:initial.id,index:0}}),/save blocked/);
 assert.equal(readGame(readViewState('/save-game',disk.ops).extensions!.minesweeper!.state!.value.game).moves,0);
 failing=false;await c.retry();const saved=readGame(readViewState('/save-game',disk.ops).extensions!.minesweeper!.state!.value.game);
 assert.equal(saved.moves,1);assert.deepEqual(saved.flags,[0]);assert.equal(c.hasExtensionJobs,false);
});
