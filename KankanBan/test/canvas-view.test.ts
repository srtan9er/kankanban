import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CanvasPresentation,validCanvasView} from '../src/core/canvas-view.ts';
import {emptyInk} from '../src/core/drawing.ts';
const entries=[{id:'a',x:100,y:100,w:140,h:70,z:0}];
const center=(p:CanvasPresentation)=>{const copy=p.copies().find(c=>c.group.cards.some(e=>e.id==='a'))!,e=copy.group.cards[0]!;return {x:p.camera.x+(e.x+copy.offset.x+e.w/2)*p.camera.zoom,y:p.camera.y+(e.y+copy.offset.y+e.h/2)*p.camera.zoom};};
test('period changes preserve the visible world copy and the zoom anchor after wrapping',()=>{
 const source=JSON.stringify(entries),p=new CanvasPresentation(entries,emptyInk('ink'));p.resize({width:800,height:400});p.setCamera({x:p.period.width+70,y:40,zoom:1});const anchor=center(p),world={x:(anchor.x-p.camera.x),y:(anchor.y-p.camera.y)};
 for(const zoom of [.95,.9,.8,.786627861,.6,.4,.25,.4,.8,1,1.5,2,3]){p.setCamera({x:anchor.x-world.x*zoom,y:anchor.y-world.y*zoom,zoom});const at=center(p);assert.ok(Math.abs(at.x-anchor.x)<1e-7,JSON.stringify({zoom,at,anchor}));assert.ok(Math.abs(at.y-anchor.y)<1e-7);assert.ok(p.period.width>=800/zoom+140);}
 assert.equal(JSON.stringify(entries),source);
});
test('intersecting cards and strokes share a single copy transform through pan, resize and zoom',()=>{
 const ink={...emptyInk('ink'),strokes:[{id:'s',color:'text' as const,width:3,points:[{x:90,y:90},{x:260,y:180}]}],groups:[{cards:['a'],strokes:['s']}]},p=new CanvasPresentation(entries,ink);p.resize({width:800,height:400});
 for(let i=0;i<60;i++){p.setCamera({x:i*90,y:-i*45,zoom:.25+(i%10)*.25});const copies=p.copies();assert.equal(copies.length,1);assert.deepEqual(copies[0]!.group.members,['card:a','stroke:s']);const offsets=p.entityOffsets();assert.deepEqual(offsets['card:a'],offsets['stroke:s']);p.resize({width:600+i*3,height:400+i});}
});
test('two windows retain independent camera and wrapping state; restore and validation are view-only',()=>{
 const a=new CanvasPresentation(entries,emptyInk('ink')),b=new CanvasPresentation(entries,emptyInk('ink'));a.resize({width:800,height:400});a.setCamera({x:3500,y:-2000,zoom:.5});const snapshot=a.snapshot();assert.ok(validCanvasView(snapshot));const restored=new CanvasPresentation(entries,emptyInk('ink'),snapshot);assert.deepEqual(center(restored),center(a));assert.deepEqual(b.camera,{x:0,y:0,zoom:1});assert.equal(validCanvasView({...snapshot,camera:{...snapshot.camera,zoom:0}}),false);assert.equal(validCanvasView({...snapshot,offsets:{'card:a':{x:Infinity,y:0}}}),false);
});

test('an untouched scene keeps the authored position at the initial camera',()=>{const p=new CanvasPresentation(entries,emptyInk('ink'));p.resize({width:800,height:400});assert.deepEqual(center(p),{x:170,y:135});});
