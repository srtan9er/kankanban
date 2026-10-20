import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {openSession,createCard} from '../src/core/workspace.ts';
import {nodeFsOps} from '../src/node/node-fs-ops.ts';
import {emptyViewState,writeViewState} from '../src/core/view-state.ts';
export function createProfile(parent){
 mkdirSync(parent,{recursive:true});const run=mkdtempSync(join(resolve(parent),'run-')),profile=join(run,'profile'),appData=join(profile,'app-data'),workspaces=[join(profile,'workspaces','first'),join(profile,'workspaces','second')];
 mkdirSync(appData,{recursive:true});mkdirSync(join(appData,'workspace'),{recursive:true});
 writeFileSync(join(profile,'automation-profile.json'),JSON.stringify({kind:'kkb-desktop-test',version:1}));
 const ids=workspaces.map((root,i)=>{
  mkdirSync(root,{recursive:true});const session=openSession(root,{ops:nodeFsOps,clientId:'desktop-test-fixture',builtins:true});
  const a=createCard(session,{parentId:null,title:'Automation-A-'+i,content:'Automation body '+i}),b=createCard(session,{parentId:null,title:'Automation-B-'+i,content:'Second card'});
  writeViewState(root,{...emptyViewState(),userSignature:'Desktop automation',extensions:{git:{installed:false,enabled:false,config:{}}}},nodeFsOps);
  return {a,b};
 });
 writeFileSync(join(appData,'workspace-path.txt'),workspaces[0]);
 return {run,profile,appData,workspaces,ids,treeBefore:workspaces.map(root=>JSON.parse(readFileSync(join(root,'.kkb/tree.json'),'utf8')))};
}
