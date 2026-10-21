import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OperationJournal,type Actor} from '../src/core/collaboration.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
const user:Actor={kind:'user',id:'user',name:'玩家'},a:Actor={kind:'ai',id:'a',name:'A'},b:Actor={kind:'ai',id:'b',name:'B'};
const fixture=()=>{let time=0;const disk=createMemoryFs();return {disk,j:new OperationJournal('/w',disk.ops,()=>time+=5000,()=>crypto.randomUUID())};};
function edit(j:OperationJournal,id:string,before:string,value:string,actor=user){j.append(actor,'edit',{request:{id,field:'content',before,value},events:[{type:'field_set',cardId:id,path:'/content',from:before,to:value}]});}

test('a whole unread interval compacts interleaved edits before paging, independently per AI',()=>{
 const {j}=fixture();const initial=j.read(a);j.confirm(a,initial.reviewToken);
 for(let i=0;i<250;i++){edit(j,'one',String(i),String(i+1));edit(j,'two',String(i),String(i+1));}
 const first=j.read(a);assert.equal(first.nextCursor,undefined);assert.equal(first.sourceCount,500);assert.equal(first.operations.length,2);
 const delta=(first.operations[0]!.details as any).delta;assert.equal('0'.slice(0,delta.start)+delta.inserted+'0'.slice(delta.start+delta.removed.length),'250');
 j.confirm(a,first.reviewToken);assert.equal(j.read(a).operations.length,0);
 const other=j.read(b);assert.equal(other.sourceCount,500);assert.equal(other.operations.length,2);
 edit(j,'one','250','251');const next=j.read(a);assert.equal(next.sourceCount,1);assert.equal(next.operations.length,1);
 assert.equal(j.operations.length,501,'the archive is not compacted or deleted');
});

test('in-flight pages freeze changes and reconnect replays only unconfirmed batches',()=>{
 const {j,disk}=fixture();for(let i=0;i<105;i++)edit(j,String(i),'','one');
 const first=j.read(a);assert.ok(first.nextCursor);edit(j,'104','one','two');
 const last=j.read(a,undefined,first.nextCursor);assert.equal(last.sourceCount,5);assert.equal((last.operations.at(-1)!.details as any).delta.inserted,'one');
 j.confirm(a,last.reviewToken);assert.throws(()=>j.assertReviewed(a,last.reviewToken));
 const reopened=new OperationJournal('/w',disk.ops,()=>123,()=>crypto.randomUUID());const next=reopened.read(a);assert.equal(next.sourceCount,1);assert.equal((next.operations[0]!.details as any).delta.inserted,'two');
});

test('different authors and deletion/undo barriers preserve attribution and meaning',()=>{
 const {j}=fixture();edit(j,'one','','user');edit(j,'one','user','AI',b);edit(j,'one','AI','user again');
 j.append(user,'delete',{id:'one'});j.append(user,'undo',{undone:[{type:'card_delete',cardId:'one'}]});edit(j,'one','user again','restored');
 const feed=j.read(a);assert.equal(feed.operations.length,6);assert.deepEqual(feed.operations.slice(0,3).map(o=>o.actor.name),['玩家','B','玩家']);
 assert.equal(j.read(b).operations.some(o=>o.actor.id==='b'),false);
});

test('repeated moves and drawing updates report final state while raw detail remains available',()=>{
 const {j}=fixture();for(let i=0;i<10;i++){
  j.append(user,'move',{request:{id:'task',parent:String(i)},events:[{type:'card_move',cardId:'task',fromParent:String(i-1),toParent:String(i),fromIndex:0,index:0}]});
  j.append(user,'doodle-update',{events:[{type:'field_set',cardId:'canvas',path:'/doodle',from:{strokeCount:i},to:{strokeCount:i+1}}]});
 }
 const feed=j.read(a);assert.equal(feed.operations.length,2);assert.equal(feed.sourceCount,20);assert.equal((feed.operations[0]!.details as any).changes[0].toParent,'9');
 assert.equal(j.read(a,undefined,undefined,{all:true,details:true}).operations.length,20);
});

test('moving another sibling is a barrier for movement reduction, and page tokens are actor-bound',()=>{
 const {j}=fixture();
 for(const id of ['a','b','a'])j.append(user,'move',{events:[{type:'card_move',cardId:id,fromParent:'p',toParent:'p',index:0}]});
 assert.equal(j.read(a).operations.length,3);
 for(let i=0;i<105;i++)edit(j,String(i),'','new');
 const page=j.read(a);assert.ok(page.nextCursor);assert.throws(()=>j.read(b,undefined,page.nextCursor));
});
