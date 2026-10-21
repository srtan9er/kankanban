import {collaborationRelevant} from '../src/core/operation-policy.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {savedSnapDistance,validSnapDistance} from '../src/core/window-snap.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {WorkspaceController} from '../src/webview/controller.ts';
import {openSession} from '../src/core/workspace.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
test('snap distance defaults, validation, persistence, and native failure use one view preference',async()=>{
 const b=createBufferedFs(),disk=createMemoryFs(),c=new WorkspaceController(openSession('/snap-setting',{ops:b.ops}),emptyViewState(),b,toAsync(disk.ops));assert.equal(savedSnapDistance(undefined),16);
 for(const invalid of [NaN,Infinity,-1,65,'12',null]){assert.equal(validSnapDistance(invalid),false);assert.equal(savedSnapDistance(invalid),16);}
 const native:unknown[]=[];for(const distance of [0,8,64]){await c.execute({kind:'window-snap-distance',distance},undefined,async(tool,args)=>{native.push({tool,args});});assert.equal(readViewState('/snap-setting',disk.ops).windowSnapDistance,distance);assert.equal(c.snapshot().view.windowSnapDistance,distance);}
 assert.equal(native.length,3);assert.equal(collaborationRelevant("window-snap-distance"),false);const events=c.session.events.length;await assert.rejects(c.execute({kind:'window-snap-distance',distance:10},undefined,async()=>{throw new Error('native failed');}),/native failed/);assert.equal(c.view.windowSnapDistance,64);assert.equal(c.session.events.length,events);await assert.rejects(c.execute({kind:'window-snap-distance',distance:100}),/吸附距离/);
});
