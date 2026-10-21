import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {WorkspaceController} from '../src/webview/controller.ts';
import {CanvasPresentation} from '../src/core/canvas-view.ts';
import {emptyInk} from '../src/core/drawing.ts';

test('canvas cameras persist independently without content events or AI collaboration records',async()=>{
 const buffer=createBufferedFs(),disk=createMemoryFs(),c=new WorkspaceController(openSession('/canvas',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(disk.ops));
 const {createdId:id}=await c.execute({kind:'create',parent:null,layout:'plane'});
 const before=JSON.stringify(c.session.events),journal=JSON.stringify(c.journal.operations),scene=new CanvasPresentation([],emptyInk('ink'));
 scene.resize({width:800,height:400});scene.setCamera({x:1140,y:-80,zoom:.7});const a=scene.snapshot();scene.setCamera({x:-300,y:40,zoom:2});const b=scene.snapshot();
 await c.execute({kind:'canvas-view',windowId:'first',cardId:id!,view:a});
 await c.execute({kind:'canvas-view',windowId:'second',cardId:id!,view:b});
 assert.equal(JSON.stringify(c.session.events),before);assert.equal(JSON.stringify(c.journal.operations),journal);
 const restored=readViewState('/canvas',disk.ops);assert.deepEqual(restored.canvasViews?.first?.[id!],a);assert.deepEqual(restored.canvasViews?.second?.[id!],b);
 const snapshot=JSON.stringify(c.view);await assert.rejects(c.execute({kind:'canvas-view',windowId:'first',cardId:id!,view:{...a,camera:{...a.camera,zoom:NaN}}}));assert.equal(JSON.stringify(c.view),snapshot);
 // Invalid optional view metadata cannot poison a valid workspace on restart.
 const path='/canvas/.kkb/view-state.json',stored=JSON.parse(disk.ops.readFile(path));stored.canvasViews.first[id!].camera.zoom=null;disk.ops.writeFile(path,JSON.stringify(stored));
 assert.equal(readViewState('/canvas',disk.ops).canvasViews?.first?.[id!],undefined);assert.deepEqual(readViewState('/canvas',disk.ops).canvasViews?.second?.[id!],b);
});
