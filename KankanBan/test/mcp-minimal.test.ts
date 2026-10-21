import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {openSession,readCard} from '../src/core/workspace.ts';
import {callTool} from '../src/mcp/tools.ts';

test('writes return small receipts; reads can select only the fields needed',()=>{
 const s=openSession('/w',{ops:createMemoryFs().ops,builtins:false});
 const created=callTool(s,'create_card',{title:'A',content:'x'.repeat(20000)}) as {id:string};assert.ok(JSON.stringify(created).length<160);
 const updated=callTool(s,'set_field',{cardId:created.id,path:'/title',value:'B'});assert.ok(JSON.stringify(updated).length<160);
 assert.deepEqual(callTool(s,'read_card',{cardId:created.id,fields:['title']}),{id:created.id,title:'B'});
 const ink=callTool(s,'add_doodle_strokes',{cardId:created.id,strokes:[{points:[{x:0,y:0},{x:20,y:20}]}]});assert.equal('document' in (ink as object),false);
 assert.throws(()=>callTool(s,'read_card',{cardId:created.id,fields:['unknown']}));
});

test('content replacement sends one unique fragment and preserves unrelated user edits',()=>{
 const s=openSession('/w',{ops:createMemoryFs().ops,builtins:false});const {id}=callTool(s,'create_card',{title:'A',content:'before\nunique phrase\nafter'}) as {id:string};
 callTool(s,'set_field',{cardId:id,path:'/content',replace:{text:'unique phrase',with:'updated'}});assert.equal(readCard(s,id).content,'before\nupdated\nafter');
 const seq=s.events.length;
 for(const args of [
  {replace:{text:'missing',with:'bad'}},
  {replace:{text:'',with:'bad'}},
  {replace:{text:'e',with:'bad'}},
  {replace:{text:'updated',with:'bad'},value:'bad'},
 ])assert.throws(()=>callTool(s,'set_field',{cardId:id,path:'/content',...args}));
 assert.equal(s.events.length,seq);assert.equal(readCard(s,id).content,'before\nupdated\nafter');
 assert.throws(()=>callTool(s,'set_field',{cardId:id,path:'/images',replace:{text:'x',with:'y'}}));
});
