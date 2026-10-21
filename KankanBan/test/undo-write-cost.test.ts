import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {openSession,createCard,setField,transact,undoLast} from '../src/core/workspace.ts';

test('undoing one card writes only its changed card file',()=>{
 const disk=createMemoryFs(),writes:string[]=[],ops={...disk.ops,writeFile:(path:string,data:string)=>{writes.push(path);disk.ops.writeFile(path,data);}};
 const s=openSession('/undo-cost',{ops});let id='';transact(s,draft=>{for(let i=0;i<200;i++)id=createCard(draft,{parentId:null,title:String(i)});});
 transact(s,draft=>setField(draft,id,'/content','changed'));writes.length=0;
 const start=performance.now();undoLast(s);const cardWrites=writes.filter(p=>p.includes('/cards/')&&p.includes('.md'));
 console.log(JSON.stringify({stage:'undo-cost',cards:s.state.cards.size,cardWrites:cardWrites.length,elapsedMs:performance.now()-start}));
 assert.equal(cardWrites.length,1,'unrelated card files must not be rewritten during undo');
 assert.equal(openSession('/undo-cost',{ops:disk.ops}).state.cards.get(id)?.content,'');
});
