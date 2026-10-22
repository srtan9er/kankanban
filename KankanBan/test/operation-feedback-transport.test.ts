import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {DesktopBus} from '../src/webview/desktop-mirror.ts';
import {connectOperationFeedback} from '../src/webview/operation-feedback-transport.ts';
import {OperationFeedbackHub,type OperationFeedback} from '../src/webview/operation-feedback.ts';

test('feedback reaches mirrored windows without a card snapshot, cross-workspace leak or rebroadcast loop',async()=>{
 const handlers=new Map<string,Set<(event:{payload:any})=>void>>(),sent:string[]=[];
 const bus:DesktopBus={emit:async(channel,payload)=>{sent.push(channel);for(const handler of handlers.get(channel)??[])handler({payload});},listen:async(channel,handler)=>{const group=handlers.get(channel)??new Set();group.add(handler);handlers.set(channel,group);return()=>{group.delete(handler);};}};
 const main=new OperationFeedbackHub(),mirror=new OperationFeedbackHub(),foreign=new OperationFeedbackHub(),received:OperationFeedback[]=[],leaked:OperationFeedback[]=[];
 mirror.subscribe(notice=>received.push(notice));foreign.subscribe(notice=>leaked.push(notice));
 const stops=await Promise.all([connectOperationFeedback(main,bus,true,'C:/workspace',assert.fail),connectOperationFeedback(mirror,bus,false,'C:\\workspace',assert.fail),connectOperationFeedback(foreign,bus,false,'C:/elsewhere',assert.fail)]);
 try{main.publish({id:'progress',text:'Working',kind:'info'});await Promise.resolve();assert.equal(received.length,1);assert.equal(leaked.length,0);assert.deepEqual(sent,['kkb:v1:operation-feedback']);}
 finally{stops.forEach(stop=>stop());}
 main.publish({id:'after-dispose',text:'done',kind:'success'});assert.equal(received.length,1);
});
