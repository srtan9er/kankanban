import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {executeAction} from '../src/core/actions.ts';
import {emptyViewState} from '../src/core/view-state.ts';
import type {McpContext} from '../src/core/collaboration.ts';

const descriptor={assetId:'b'.repeat(64)+'.png',name:'shot.png',mime:'image/png',width:20,height:20};
function fixture(){
 const buffer=createBufferedFs(),disk=createMemoryFs(),s=openSession('/feedback',{ops:buffer.ops,builtins:true}),id=createCard(s,{parentId:null,title:'Card'}),backend=toAsync(disk.ops);
 const c=new WorkspaceController(s,{...emptyViewState(),userSignature:'Tester'},buffer,backend);return {c,id,s,disk,backend};
}

test('share export reports saved location after completion and never claims success on cancellation',async()=>{
 const {c,id}=fixture(),notices:any[]=[];c.feedback.subscribe(notice=>notices.push(notice));
 await c.execute({kind:'share-export',id},undefined,async()=>null);
 assert.equal(notices.filter(n=>n.kind==='success').length,0);assert.equal(notices.at(-1).kind,'clear');
 await c.execute({kind:'share-export',id},undefined,async()=>({path:'C:/out.kkbpack',cards:1,assets:0}));
 assert.equal(notices.at(-1).kind,'success');assert.match(notices.at(-1).detail,/C:\/out.kkbpack/);assert.equal(new Set(notices.map(n=>n.id)).size,1);
});

test('partial image import preserves valid images and reports truthful success/failure counts',async()=>{
 const {c,id}=fixture(),notices:any[]=[];c.feedback.subscribe(notice=>notices.push(notice));
 await c.execute({kind:'images-import',id,inputs:[{name:'ok.png',base64:'ok'},{name:'bad.png',base64:'bad'}]},undefined,async()=>({images:[descriptor],failures:['bad.png: invalid image']}));
 assert.equal(c.session.state.cards.get(id)?.images?.length,1);assert.equal(notices.at(-1).kind,'error');assert.match(notices.at(-1).text,/成功 1.*失败 1/);assert.match(notices.at(-1).detail,/bad.png/);
});

test('save failure does not announce success; retry announces it exactly once after the save succeeds',async()=>{
 const {c,id,backend}=fixture(),notices:any[]=[];await c.flush();c.feedback.subscribe(notice=>notices.push(notice));
 let fail=false;const write=backend.writeFile;backend.writeFile=async(path,value)=>{if(fail)throw new Error('disk unavailable');await write(path,value);};
 await assert.rejects(c.execute({kind:'images-import',id,inputs:[{name:'ok.png',base64:'ok'}]},undefined,async()=>{fail=true;return [descriptor];}),/disk unavailable/);
 assert.equal(notices.filter(n=>n.kind==='success').length,0);fail=false;await c.retry();await c.retry();assert.equal(notices.filter(n=>n.kind==='success').length,1);
});

test('prefab feedback counts changed instances and ignores bookkeeping-only synchronization',async()=>{
 const {c,s}=fixture();const prefab=executeAction(s,{kind:'create',parent:'003',title:'Template',prefab:true}).createdId!;
 const a=executeAction(s,{kind:'instantiate',id:prefab,parent:null}).createdId!,b=executeAction(s,{kind:'instantiate',id:prefab,parent:null}).createdId!;
 await c.execute({kind:'edit',id:prefab,field:'content',value:'Updated'});
 const notices:any[]=[];c.feedback.subscribe(notice=>notices.push(notice));await c.execute({kind:'prefab-sync',id:prefab,target:'all'});
 assert.equal(s.state.cards.get(a)?.content,'Updated');assert.equal(s.state.cards.get(b)?.content,'Updated');assert.match(notices.at(-1).text,/2 个实例/);
 await c.execute({kind:'prefab-sync',id:prefab,target:'all'});assert.match(notices.at(-1).text,/没有.*修改/);
});

test('AI mutation feedback carries signature and timestamp, coalesces a burst and ignores reads/no-ops',async()=>{
 const {c,id}=fixture(),notices:any[]=[];c.feedback.subscribe(notice=>notices.push(notice));
 let context:McpContext={actor:{kind:'ai',id:'test-ai',name:'AI Signature'}};
 const feed=await c.execute({kind:'mcp',tool:'read_operations',args:{},context});context={...context,reviewToken:(feed.toolResult as {reviewToken:string}).reviewToken};assert.equal(notices.length,0);
 for(const value of ['First','Second'])await c.execute({kind:'mcp',tool:'set_field',args:{cardId:id,path:'/content',value},context});
 assert.equal(notices.length,2);assert.equal(notices[0].id,notices[1].id);assert.match(notices[1].text,/AI Signature.*1 张卡片/);assert.ok(notices[1].timestamp);assert.equal(notices[1].changes.length,1);
 assert.ok(!JSON.stringify(notices[1]).includes('base64'));
 await c.execute({kind:'mcp',tool:'set_field',args:{cardId:id,path:'/content',value:'Second'},context});assert.equal(notices.length,2);
});

test('AI undo also reports its affected cards with an undo description',async()=>{
 const {c,id}=fixture(),notices:any[]=[];let context:McpContext={actor:{kind:'ai',id:'undo-ai',name:'AI Undo'}};
 const read=await c.execute({kind:'mcp',tool:'read_operations',args:{},context});context={...context,reviewToken:(read.toolResult as {reviewToken:string}).reviewToken};
 await c.execute({kind:'mcp',tool:'set_field',args:{cardId:id,path:'/content',value:'AI text'},context});c.feedback.subscribe(n=>notices.push(n));
 await c.execute({kind:'mcp',tool:'undo',args:{},context});assert.equal(c.session.state.cards.get(id)?.content,'');assert.equal(notices.length,1);assert.ok(notices[0].changes.some((change:{kind:string})=>change.kind.includes('撤销')));
});

test('AI detaching an instance is a visible change rather than ignored synchronization metadata',async()=>{
 const {c,s}=fixture(),notices:any[]=[];
 const template=executeAction(s,{kind:'create',parent:'003',prefab:true,title:'Template'}).createdId!,instance=executeAction(s,{kind:'instantiate',id:template,parent:null}).createdId!;
 let context:McpContext={actor:{kind:'ai',id:'detach-ai',name:'AI Detach'}};const read=await c.execute({kind:'mcp',tool:'read_operations',args:{},context});context={...context,reviewToken:(read.toolResult as {reviewToken:string}).reviewToken};c.feedback.subscribe(n=>notices.push(n));
 await c.execute({kind:'mcp',tool:'detach_prefab',args:{cardId:instance},context});assert.equal(s.state.cards.get(instance)?.prefabRef,null);assert.equal(notices.length,1);assert.equal(notices[0].cardCount,1);
});

test('late native progress cannot replace completion or update a newer import',()=>{
 const {c}=fixture(),notices:any[]=[];c.feedback.subscribe(n=>notices.push(n));
 const old=c.feedback.beginProgress('images');const current=c.feedback.beginProgress('images');
 c.feedback.progress(old,{id:'images',kind:'info',text:'stale'});assert.equal(notices.length,0);
 c.feedback.progress(current,{id:'images',kind:'info',text:'working'});assert.equal(notices.length,1);
 c.feedback.publish({id:'images',kind:'success',text:'done'});
 c.feedback.progress(current,{id:'images',kind:'info',text:'late'});assert.equal(notices.length,2);assert.equal(notices.at(-1).kind,'success');
});
