import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CAPABILITY,executableSupportsIsolation,dragPath,screenPoint,chainSettled,validateRunOptions,SCENARIOS,clickGestureDelay} from '../automation/model.mjs';
import {createProfile} from '../automation/profile.mjs';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,relative} from 'node:path';

test('desktop automation refuses older executables before launching them',()=>{
 assert.equal(executableSupportsIsolation(Buffer.from('MZ old KankanBan')),false);
 assert.equal(executableSupportsIsolation(Buffer.from('MZ '+CAPABILITY)),true);
 assert.equal(executableSupportsIsolation(Buffer.from(CAPABILITY)),false);
 assert.equal(executableSupportsIsolation(Buffer.concat([Buffer.from('MZ'),Buffer.from(CAPABILITY,'utf16le')])),true);
});
test('native drag paths include both endpoints with a gradual monotonic movement',()=>{
 const points=dragPath({x:-100,y:50},{x:500,y:350},600);
 assert.deepEqual(points[0],{x:-100,y:50});assert.deepEqual(points.at(-1),{x:500,y:350});assert.ok(points.length>=30);
 assert.ok(points.every((p,i)=>!i || p.x>=points[i-1].x&&p.y>=points[i-1].y));
});
test('separate double-click gestures honor the Windows multi-click interval',()=>{
 assert.equal(clickGestureDelay(undefined,1000,500),0);
 assert.equal(clickGestureDelay(1000,1200,500),320);
 assert.equal(clickGestureDelay(1000,1520,500),0);
 assert.equal(clickGestureDelay(1000,1100,900),820);
});
test('DOM coordinates convert through each native client origin and monitor DPI',()=>{
 assert.deepEqual(screenPoint({clientX:-900,clientY:80,dpi:144},{x:10,y:20,width:100,height:40}),{x:-810,y:140});
});
test('chain checks reject a stationary follower and only accept adjacent settled windows',()=>{
 const start=[{x:0,y:0,width:400,height:300},{x:0,y:300,width:400,height:300}];
 assert.equal(chainSettled(start,[{...start[0],x:100,y:100},start[1]],{x:100,y:100}),false);
 assert.equal(chainSettled(start,[{...start[0],x:100,y:100},{...start[1],x:100,y:400}],{x:100,y:100}),true);
});
test('runner cannot silently use an existing workspace or attach to another running app',()=>{
 assert.throws(()=>validateRunOptions({app:'KankanBan.exe',workspace:'C:/real-workspace'}));
 assert.throws(()=>validateRunOptions({app:'KankanBan.exe',attach:true}));
 assert.doesNotThrow(()=>validateRunOptions({app:'KankanBan.exe',scenario:'all'}));
});
test('first desktop suite includes native multiwindow, snap, chain and workspace scenarios',()=>{
 assert.deepEqual(SCENARIOS,['multiwindow','snap','chain','workspace']);
});
test('each run creates marked, independent real workspaces without reusing application data',()=>{
 const parent=mkdtempSync(join(tmpdir(),'kkb-automation-fixtures-'));
 try{
  const a=createProfile(parent),b=createProfile(parent);assert.notEqual(a.profile,b.profile);
  assert.deepEqual(JSON.parse(readFileSync(join(a.profile,'automation-profile.json'),'utf8')),{kind:'kkb-desktop-test',version:1});
  for(const root of a.workspaces){assert.ok(!relative(a.profile,root).startsWith('..'));assert.ok(readFileSync(join(root,'.kkb/tree.json'),'utf8').length>0);}
  assert.equal(readFileSync(join(a.appData,'workspace-path.txt'),'utf8'),a.workspaces[0]);
 }finally{rmSync(parent,{recursive:true,force:true});}
});
