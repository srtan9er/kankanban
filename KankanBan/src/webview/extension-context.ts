import type {WorkspaceController,Request} from './controller.ts';
import type {ExtensionContext,ExtensionDefinition,ExtensionSnapshot,ExtensionCardAction,ExtensionMessage} from '../extensions/contracts.ts';
import {readCard,listChildren} from '../core/workspace.ts';
import {newExpansionId} from '../core/window-identity.ts';
import {desktopCards} from '../core/windows.ts';
import {uiText} from '../i18n/text.ts';
import {postMessage} from './messages.ts';
import {registerEditor} from './drafts.ts';

export type ExtensionSend=(request:Request)=>Promise<{createdId?:string;toolResult?:unknown}>;
type Options={controller:WorkspaceController;definition:ExtensionDefinition;send:ExtensionSend;windowId:string;close:()=>void;chooseDirectory?:()=>Promise<string|null>;notify?:(message:ExtensionMessage)=>void};

/** Window-scoped adapter. The main controller remains the only writer in desktop and browser mode. */
export function createExtensionContext({controller:c,definition,send,windowId,close,chooseDirectory,notify=postMessage}:Options):{context:ExtensionContext;dispose:()=>void}{
 const id=definition.manifest.id,cleanup=new Set<()=>void>(),abort=new AbortController();let disposed=false,revision=-1,snapshot:ExtensionSnapshot;
 const assertOpen=()=>{if(disposed)throw new Error(uiText('extensions.closed'));};
 const own=(stop:()=>void)=>{assertOpen();let active=true;const end=()=>{if(!active)return;active=false;cleanup.delete(end);stop();};cleanup.add(end);return end;};
 const write=async(action:ExtensionCardAction)=>{assertOpen();return send({kind:'extension-card',id,action});};
 const delay=()=>new Promise<void>((resolve,reject)=>{
  const stop=()=>{clearTimeout(timer);abort.signal.removeEventListener('abort',stop);reject(new Error(uiText('extensions.closed')));};
  const timer=setTimeout(()=>{abort.signal.removeEventListener('abort',stop);resolve();},150);abort.signal.addEventListener('abort',stop,{once:true});
 });
 const context:ExtensionContext={
  id,windowId,workspaceRoot:c.session.root,canChooseDirectory:!!chooseDirectory,
  getSnapshot(){
   if(revision!==c.getRevision()){
    const preference=c.view.extensions?.[id];
    snapshot=structuredClone({installed:preference?.installed!==false,enabled:preference?.enabled!==false,config:preference?.config??definition.defaultConfig?.(c.session.root)??{},state:preference?.state,status:c.extensionStatus(id)});revision=c.getRevision();
   }
   return snapshot;
  },
  subscribe(listener){assertOpen();return own(c.subscribe(listener));},
  async invoke<T>(method:string,args:Record<string,unknown>={}){
   assertOpen();const start=await send({kind:'extension-invoke',id,method,args});assertOpen();
   const value=start.toolResult;
   if(!definition.native)return value as T;
   const jobId=(value as {jobId:number})?.jobId;if(!Number.isSafeInteger(jobId)||jobId<1)throw new Error(uiText('extensions.invalid'));
   let begin=Date.now();
   while(Date.now()-begin<130000){
    assertOpen();const reply=(await send({kind:'extension-job',jobId})).toolResult as {id?:string;state:string;result?:unknown;error?:string};assertOpen();
    if(reply.id!==undefined&&reply.id!==id)throw new Error(uiText('extensions.invalid'));
    if(reply.state==='done')return reply.result as T;
    if(reply.state==='failed')throw new Error(reply.error??uiText('extensions.failed'));
    if(reply.state==='queued')begin=Date.now();
    await delay();
   }
   throw new Error(uiText('extensions.timeout'));
  },
  async configure(config){assertOpen();await send({kind:'extension-control',id,method:'configure',config});},
  async saveState(state){assertOpen();await send({kind:'extension-state',id,state});},
  cards:{
   read(cardId){assertOpen();c.assertExtensionCapability(id,'cards:read');return structuredClone(readCard(c.session,cardId));},
   list(parent,limit=200){
    assertOpen();c.assertExtensionCapability(id,'cards:read');if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw new Error(uiText('extensions.invalid'));
    const ids=parent===null?desktopCards(c.session.state):listChildren(c.session,parent,{limit}).entries.map(entry=>entry.id);
    return ids.slice(0,limit).map(cardId=>structuredClone(readCard(c.session,cardId)));
   },
   async create(options){const result=await write({kind:'create',...options});return result.createdId!;},
   async edit(cardId,field,value,before){await write({kind:'edit',id:cardId,field,value,...(before===undefined?{}:{before})});},
   async move(cardId,parent,index){await write({kind:'move',id:cardId,parent,index});},
   async delete(cardId){await write({kind:'delete',id:cardId});},
   async layout(cardId,layout){await write({kind:'layout',id:cardId,layout});}
  },
  notify(message){if(!disposed)notify({...message,id:`extension:${id}:${windowId}:${message.id}`});},
  async openCard(cardId){assertOpen();c.assertExtensionCapability(id,'cards:read');readCard(c.session,cardId);await send({kind:'window',id:newExpansionId(cardId),open:true});},
  close(){assertOpen();close();},
  async chooseDirectory(){assertOpen();if(!chooseDirectory)throw new Error(uiText('extensions.noDesktop'));return chooseDirectory();},
  onBeforeClose(flush){
   assertOpen();const prepare=(event:Event)=>registerEditor(event,Promise.resolve().then(flush));
   document.addEventListener('kkb:prepare-close',prepare);return own(()=>document.removeEventListener('kkb:prepare-close',prepare));
  },
  onDispose:own
 };
 return {context,dispose(){if(disposed)return;disposed=true;abort.abort();for(const stop of [...cleanup]){try{stop();}catch(error){notify({id:`extension:${id}:${windowId}:cleanup`,kind:'error',text:uiText('extensions.failed'),detail:String(error)});}}}};
}
