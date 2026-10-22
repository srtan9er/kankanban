import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {openSession,createCard} from '../src/core/workspace.ts';
import {executeAction} from '../src/core/actions.ts';
import {buildSharePackage} from '../src/core/share-package.ts';
import {exportShare,importShare} from '../src/webview/share-operations.ts';
import {OperationFeedbackHub,type OperationFeedback} from '../src/webview/operation-feedback.ts';

const descriptor={id:'image',assetId:'a'.repeat(64)+'.png',mime:'image/png' as const,width:2,height:2,name:'shot.png'};
function fixture(){const s=openSession('/share',{ops:createMemoryFs().ops}),id=createCard(s,{parentId:null,title:'Export'});executeAction(s,{kind:'images-append',id,images:[descriptor]});return {s,id};}
test('share packing reports one keyed progress stream and returns the saved path and exact counts',async()=>{
 const {s,id}=fixture(),hub=new OperationFeedbackHub(),notices:OperationFeedback[]=[],calls:string[]=[];hub.subscribe(n=>notices.push(n));
 const result=await exportShare(s,id,'export',hub,async(command,args)=>{calls.push(command);if(command==='verify_image_assets')return [descriptor];if(command==='read_image_asset')return 'data:image/png;base64,aW1hZ2U=';if(command==='save_share_package'){const pkg=JSON.parse(args.data as string);assert.equal(pkg.cards.length,1);assert.equal(pkg.assets.length,1);return 'C:/Saved/export.kkbpack';}throw new Error(command);});
 assert.deepEqual(result,{path:'C:/Saved/export.kkbpack',cards:1,assets:1});assert.equal(new Set(notices.map(n=>n.id)).size,1);assert.equal(calls.at(-1),'save_share_package');
});
test('cancelled share dialogs do not fabricate completion and mismatched imported assets are rejected',async()=>{
 const {s,id}=fixture(),hub=new OperationFeedbackHub();
 assert.equal(await importShare('import',hub,async()=>null),null);
 const pkg=buildSharePackage(s.state,id,new Map([[descriptor.assetId,'aW1hZ2U=']]));
 await assert.rejects(importShare('import',hub,async(command)=>command==='pick_share_package'?JSON.stringify(pkg):[{...descriptor,width:99}]),/尺寸|图片|资源|一致/);
 const exported=await exportShare(s,id,'export',hub,async command=>command==='verify_image_assets'?[descriptor]:command==='read_image_asset'?'data:image/png;base64,aW1hZ2U=':null);assert.equal(exported,null);
});
