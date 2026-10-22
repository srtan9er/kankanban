import {ScopedHistory,type HistoryDirection,type HistoryNotice} from '../core/scoped-history.ts';
import {OperationFeedbackHub,changedCards,changedInstances,type OperationFeedback} from './operation-feedback.ts';
import {validBlockKey,rebaseBlockFolds} from '../core/block-folds.ts';
import {validCanvasView,type CanvasView} from '../core/canvas-view.ts';
import {validSnapDistance} from '../core/window-snap.ts';
import {validWindowFontScale} from '../core/window-font-scale.ts';
import {undoPreview,type UndoPreview} from '../core/undo-preview.ts';
import {callTool,validateToolCall} from '../mcp/tools.ts';
import {readCard,setField} from '../core/workspace.ts';
import {validCardImages,type CardImage} from '../core/card-images.ts';
import {imageRequestSummary,type ImageImportInput} from './image-input.ts';
import {importSharePackage,type SharePackage} from '../core/share-package.ts';
import {OperationJournal,compactChange,eventKey,validateActor,type McpContext,type Actor} from '../core/collaboration.ts';
import {ensureTutorial,TUTORIAL_EDITION} from '../core/tutorial.ts';
import {isSkin,type SkinId} from '../core/skins.ts';
import {validThemeId} from '../core/themes.ts';
import {isInSubtree} from '../core/indexes.ts';
import {uiText} from '../i18n/text.ts';
import {validCanvasBindings,type CanvasDragBindings} from '../core/canvas-drag.ts';
import {markdownEditorOptions,type MarkdownEditorOptions} from '../core/markdown-editor-options.ts';
import {rendererOf} from '../core/renderer.ts';
import {savedChildArea,regionLayout,updatedLayoutSizes,type RegionSize} from '../core/layout-sizes.ts';
import type { Session } from '../core/workspace.ts';
import { executeAction, type Action } from '../core/actions.ts';
import { MAX_CARD_RADIUS, openWindow, closeWindow, writeViewState, windowViewFor, type ViewState } from '../core/view-state.ts';
import {windowAnchor} from '../core/window-identity.ts';
import {freshWindow} from '../core/view-state.ts';
import {WindowPositions} from './window-events.ts';
import {navigationTarget} from './navigation.ts';
import {ExtensionHost,extensionId,type ExtensionService} from '../extensions/registry.ts';
import {BUILTIN_EXTENSIONS} from '../extensions/catalog.ts';
import {copyExtensionState} from '../extensions/definition.ts';
import type {ExtensionDefinition,ExtensionConfig,ExtensionState,ExtensionCardAction} from '../extensions/contracts.ts';
import {type ExtensionTransport} from '../extensions/desktop-service.ts';
import { windowCards } from '../core/windows.ts';
import type { BufferedFs } from '../platform/buffered-fs-ops.ts';
import type { AsyncFsOps } from '../platform/async-fs-ops.ts';

export type Request = {kind:'extension-card';id:string;action:ExtensionCardAction} | {kind:'extension-state';id:string;state:ExtensionState} | {kind:'history';direction:HistoryDirection;scope:string|null;expectedEventId?:string} | {kind:'canvas-view';windowId:string;cardId:string;view:CanvasView} | {kind:'window-snap-distance';distance:number} | {kind:'theme';theme:string} | {kind:"extension-control";id:string;method:"install"|"enable"|"disable"|"uninstall"|"configure";config?:Record<string,unknown>} | {kind:"extension-invoke";id:string;method:string;args:Record<string,unknown>} | {kind:"extension-job";jobId:number} | {kind:"extension-result";id:string;method:string;jobId:number;actor:Actor;result:unknown} | Action | {kind:'images-import';id:string;inputs:ImageImportInput[];offset?:number;beforeContent?:string} | {kind:'share-export';id:string} | {kind:'share-import';parent:string|null} | {kind:'window-state';windowLabel:string;changes:Record<string,unknown>} | {kind:'workspace';path:string|null} | {kind:'mcp';tool:string;args:Record<string,unknown>;context?:McpContext|undefined} | {kind:'signature';name:string} | {kind:'tutorial'} | {kind:'skin';skin:SkinId} | {kind:'interaction';canvasDragBindings:CanvasDragBindings} | { kind: 'appearance'; cardRadius: number } | { kind: 'window'; id: string; open: boolean } | { kind: 'close-all' } | { kind: 'float'; id: string }
  | {kind:'markdown-editor-options';options:Partial<MarkdownEditorOptions>}
  | {kind:'window-font-scale';windowId:string;scale:number}
  | { kind: 'view'; id: string; blockFold?:{key:string;collapsed:boolean}; cardId?:string; layout?:import('../core/types.ts').Layout; focus?: string; contentHeight?: number; childArea?: { width: number; height: number } };
export type Snapshot = { cards: [string, Session['state']['cards'] extends Map<string, infer V> ? V : never][];
  children: [string, Session['state']['children'] extends Map<string, infer V> ? V : never][];
  seq: number; view: ViewState; undoCount: number; revision: number; extensionStatuses?:Record<string,unknown>; undo?:UndoPreview|null; lastUndo?:UndoPreview|null;historyScopes?:Record<string,{undo:UndoPreview|null;redo:UndoPreview|null}>;historyNotice?:HistoryNotice|null };
export const READ_ONLY_MCP_TOOLS=new Set(['read_operations','ack_operations','read_tree','read_card','list_children','search','get_doodle','get_card_location','get_workspace','list_windows','inspect_window','capture_window']);

export class WorkspaceController {
  readonly feedback=new OperationFeedbackHub();
  private pendingFeedback:(()=>void)|null=null;
  private completeFeedback():void{const complete=this.pendingFeedback;this.pendingFeedback=null;complete?.();}
  readonly extensions=new ExtensionHost();
  private extensionServices=new Map<string,ExtensionService>();
  private extensionTransport:ExtensionTransport|undefined;
  private extensionStarting=false;
  private earlyExtensionResults=new Map<number,Record<string,unknown>>();
  private extensionJobs=new Map<number,{actor:Actor;method:string;id:string;operation:Record<string,unknown>|undefined}>();
  private mirroredExtensionStatuses:Record<string,unknown>={};
  extensionStatus(id:string):unknown{return this.extensionServices.get(id)?.status()??this.mirroredExtensionStatuses[id]??null;}
  readonly extensionDefinitions:readonly ExtensionDefinition[];
  get hasExtensionJobs():boolean{return this.extensionJobs.size>0;}
  async queryExtensionJob(jobId:number):Promise<unknown>{
    if(!Number.isSafeInteger(jobId) || jobId<1)throw new Error(uiText('extensions.invalid'));
    if(!this.extensionTransport)throw new Error(uiText('extensions.noDesktop'));
    const reply=await this.extensionTransport('job',{jobId});if(reply.state==='done' || reply.state==='failed')await this.completeExtension(jobId,reply);return reply;
  }
  async refreshExtensionJobs():Promise<void>{
    await this.queue;
    await Promise.all([...this.extensionJobs.keys()].map(jobId=>this.queryExtensionJob(jobId)));
  }
  private extensionDefinition(id:string):ExtensionDefinition{
    const definition=this.extensionDefinitions.find(item=>item.manifest.id===id);
    if(!definition)throw new Error(uiText('extensions.missing'));return definition;
  }
  assertExtensionCapability(id:string,capability?:string):void{
    const definition=this.extensionDefinition(id),preference=this.view.extensions?.[id];
    if(preference?.installed===false||preference?.enabled===false)throw new Error(uiText('extensions.notEnabled'));
    if(capability&&!definition.manifest.capabilities.includes(capability))throw new Error(uiText('extensions.capabilityDenied',{arg0:capability}));
  }
  private extensionPreference(definition:ExtensionDefinition):ExtensionConfig{
    const old=this.view.extensions?.[definition.manifest.id]??{installed:true,enabled:true,config:definition.defaultConfig?.(this.session.root)??{}};
    const preference=definition.restorePreference?.(old)??old;
    if(preference.state&&preference.state.version!==(definition.stateVersion??1))throw new Error(uiText('extensions.unsupported'));
    return preference;
  }
  private saveExtensionState(id:string,preference:ExtensionConfig):void{
    const service=this.extensionServices.get(id),definition=this.extensionDefinition(id);
    const next=service?.serialize?{...preference,state:copyExtensionState({version:definition.stateVersion??1,value:service.serialize()})}:preference;
    this.view={...this.view,extensions:{...this.view.extensions,[id]:next}};
  }
  private async startExtension(definition:ExtensionDefinition,preference:ExtensionConfig):Promise<boolean>{
    const id=definition.manifest.id,transport=this.extensionTransport;
    const service=definition.createService({workspaceRoot:this.session.root,...(transport?{transport}:{})});if(!service)return false;
    this.extensions.register(definition.manifest,service);this.extensionServices.set(id,service);
    try{
      await this.extensions.initialize(id,preference.config,preference.state?.value);
      if(preference.enabled)await this.extensions.enable(id);
      this.saveExtensionState(id,preference);return true;
    }catch(error){
      try{await service.dispose();}catch(cleanupError){throw new Error(uiText('extensions.startFailed',{arg0:String(error),arg1:String(cleanupError)}));}
      finally{this.extensions.forget(id);this.extensionServices.delete(id);}
      throw error;
    }
  }
  async attachExtensions(transport?:ExtensionTransport):Promise<void>{
    this.extensionTransport=transport;this.error='';
    for(const definition of this.extensionDefinitions){
      const id=definition.manifest.id;
      if(this.view.extensions?.[id]?.installed===false||this.extensionServices.has(id))continue;
      try{
        const preference=this.extensionPreference(definition);
        await this.startExtension(definition,preference);
      }catch(error){this.error=String(error);}
    }
    writeViewState(this.session.root,this.view,this.buffer.ops);await this.buffer.flushTo(this.backend);this.changed();
  }
  async disposeExtensions():Promise<void>{
    if(this.hasExtensionJobs)throw new Error(uiText('extensions.busy'));
    for(const entry of this.extensions.list()){await this.extensions.uninstall(entry.id);this.extensionServices.delete(entry.id);}
  }
  async completeExtension(jobId:number,reply:Record<string,unknown>):Promise<void>{
    const job=this.extensionJobs.get(jobId);if(!job){if(this.extensionStarting && this.earlyExtensionResults.size<64)this.earlyExtensionResults.set(jobId,reply);return;}
    this.extensionJobs.delete(jobId);this.extensionServices.get(job.id)?.complete?.(reply,jobId);
    this.extensions.publish({id:job.id,kind:'result',requestId:String(jobId),value:reply});this.changed();
    if(job.operation)await this.execute({kind:'extension-result',id:job.id,method:job.method,jobId,actor:job.actor,result:{...job.operation,state:reply.state,...(reply.error!==undefined?{error:reply.error}:{})}});
  }
  readonly windowPositions=new WindowPositions();
  private queue: Promise<unknown> = Promise.resolve();
  private revision = 0;
  private listeners = new Set<() => void>();
  status = uiText("webview/controller.text001");
  error = '';
  busy = false;
  undoCount = 0;
  readonly history=new ScopedHistory();
  historyScopes:Record<string,{undo:UndoPreview|null;redo:UndoPreview|null}>={};
  historyNotice:HistoryNotice|null=null;
  private pendingHistoryNotice:HistoryNotice|null=null;
  nextUndo:UndoPreview|null=null;
  lastUndo:UndoPreview|null=null;
  session: Session;
  desktopDiagnostics?:{incoming:number;replied:number;failed:number;requests:{from:string;kind:string;stage:string;error?:string}[]};
  view: ViewState;
  private buffer: BufferedFs;
  private backend: AsyncFsOps;
  journal:OperationJournal;
  prepareTutorialAssets?:()=>Promise<void>;
  constructor(session: Session, view: ViewState, buffer: BufferedFs, backend: AsyncFsOps,definitions:readonly ExtensionDefinition[]=BUILTIN_EXTENSIONS) {
    this.extensionDefinitions=definitions;
    if(new Set(definitions.map(definition=>definition.manifest.id)).size!==definitions.length)throw new Error(uiText('extensions.duplicate'));
    this.session = session; this.view = view; this.buffer = buffer; this.backend = backend;
    this.normalizeWindowFocus();
    this.undoCount = session.events.length;
    this.nextUndo=undoPreview(session.state,session.events);
    this.historyScopes=this.history.summaries(session);
    this.journal=new OperationJournal(session.root,buffer.ops,session.clock,session.newId);
    this.journal.importEvents(session.events);
  }
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private normalizeWindowFocus():void {
    const windows={...this.view.windows};
    for(const [windowId,view] of Object.entries(windows)){
      const anchor=windowAnchor(windowId),allowedAnchor=navigationTarget(this.session.state,anchor,anchor);
      if(extensionId(anchor))continue;
      let focus=navigationTarget(this.session.state,view.focusId,view.focusId);
      if(!this.session.state.cards.get(focus) || this.session.state.cards.get(focus)!.deleted || !isInSubtree(this.session.state,allowedAnchor,focus))focus=allowedAnchor;
      if(focus!==view.focusId)windows[windowId]={...view,focusId:focus};
    }
    this.view={...this.view,windows};
  }
  private changed(): void { this.revision++; for (const fn of this.listeners) fn(); }
  getRevision = (): number => this.revision;
  showHistoryNotice(notice:HistoryNotice):void{this.historyNotice=notice;this.changed();}
  snapshot(): Snapshot { return { cards: [...this.session.state.cards], children: [...this.session.state.children],
    seq: this.session.state.lastAppliedSeq, view: this.view, undoCount: this.session.events.length, revision: this.revision,extensionStatuses:Object.fromEntries(this.extensions.list().map(entry=>[entry.id,entry.status])),undo:this.nextUndo,lastUndo:this.lastUndo,historyScopes:this.historyScopes,historyNotice:this.historyNotice }; }
  accept(snapshot: Snapshot): void {
    this.session.state = { cards: new Map(snapshot.cards), children: new Map(snapshot.children), lastAppliedSeq: snapshot.seq };
    this.view = snapshot.view;this.mirroredExtensionStatuses=snapshot.extensionStatuses??{};
    this.undoCount = snapshot.undoCount;
    this.nextUndo=snapshot.undo??null;this.lastUndo=snapshot.lastUndo??null;this.historyScopes=snapshot.historyScopes??{};this.historyNotice=snapshot.historyNotice??null;
    this.changed();
  }
  execute(request: Request,beforeExecute?:()=>Promise<void>,desktopExecute?:(tool:string,args:Record<string,unknown>)=>Promise<unknown>): Promise<{ createdId?: string; createdWindowId?:string; toolResult?:unknown }> {
    if(request.kind==='extension-job')return this.queryExtensionJob(request.jobId).then(toolResult=>({toolResult}));
    let feedbackId:string|undefined;
    const task = this.queue.then(async () => {
      if(request.kind==='extension-job')return {toolResult:await this.queryExtensionJob(request.jobId)};
      if(request.kind==='extension-card'){
        this.assertExtensionCapability(request.id,'cards:write');
        if(!request.action||!['create','edit','move','delete','layout'].includes(request.action.kind))throw new Error(uiText('extensions.invalid'));
        request=request.action;
      }
      // A previous failed write is retried before accepting a new mutation.
      await this.buffer.flushTo(this.backend);
      this.completeFeedback();
      await beforeExecute?.();
      const eventCount=this.session.events.length;
      const previousEvents=[...this.session.events];
      const undoing=undoPreview(this.session.state,previousEvents);
      if(request.kind==='undo'&&request.expectedEventId&&request.expectedEventId!==undoing?.key)throw new Error(uiText('undo.changed'));
      let actor:Actor={kind:'user',id:'user',name:this.view.userSignature || uiText('collaboration.defaultUser')};
      if(request.kind==='mcp'){
        actor=validateActor(request.context?.actor,'ai');
        validateToolCall(request.tool,request.args);
        if(request.tool==='read_operations'){
          this.journal.importEvents(this.session.events);
          if(request.context?.reviewToken)this.journal.confirm(actor,request.context.reviewToken,true);
          const value=this.journal.read(actor,request.context?.reviewToken,request.args.cursor as string|undefined,{all:request.args.all===true,details:request.args.details===true});
          await this.buffer.flushTo(this.backend);return {toolResult:value};
        }
        if(request.tool==='ack_operations'){const value=this.journal.confirm(actor,request.context?.reviewToken);await this.buffer.flushTo(this.backend);return {toolResult:value};}
        this.journal.assertReviewed(actor,request.context?.reviewToken);
        this.journal.confirm(actor,request.context?.reviewToken);
      }
      if(request.kind!=='signature')actor=validateActor(actor);
      this.session.actor=actor;
      const readOnly=request.kind==='mcp' && READ_ONLY_MCP_TOOLS.has(request.tool);
      this.error='';if(!readOnly){this.busy=true;this.status=uiText('webview/controller.text002');this.changed();}
      let result: { createdId?: string; createdWindowId?:string; toolResult?:unknown } = {};
      let completed:OperationFeedback|undefined;
      const sync=request.kind==='prefab-sync'?{id:request.id,target:request.target}:request.kind==='mcp'&&request.tool==='sync_prefab'?{id:request.args.cardId as string,target:request.args.target as 'prefab'|'all'}:undefined;
      if(sync){feedbackId=`prefab-sync:${sync.id}`;this.feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.syncPreparing')});}
      const previousLayouts = request.kind === 'layout' || request.kind === 'presentation' || request.kind==='prefab-sync' || (request.kind==='mcp' && ['set_layout','use_presentation','sync_prefab'].includes(request.tool))
        ? new Map([...this.session.state.cards.keys()].map(id=>[id,rendererOf(this.session.state,id)])) : null;
      const legacyAreas=new Map<string,RegionSize>();
      if(previousLayouts)for(const view of Object.values(this.view.windows))if(view.childArea&&!this.session.state.cards.get(view.focusId)?.layoutSizes&&!legacyAreas.has(view.focusId))legacyAreas.set(view.focusId,view.childArea);

      if(request.kind==='extension-control'){
        const id=request.id,definition=this.extensionDefinition(id),old=this.extensionPreference(definition);
        let next={...old};
        if(request.method==='install'){
          if(this.extensionServices.has(id))throw new Error(uiText('extensions.duplicate'));
          next={...old,installed:true,enabled:true};
          if(!await this.startExtension(definition,next))throw new Error(uiText('extensions.noDesktop'));
        }else if(request.method==='enable'){if(this.extensionServices.has(id))await this.extensions.enable(id);else if(!await this.startExtension(definition,{...old,enabled:true}))throw new Error(uiText('extensions.noDesktop'));next.enabled=true;}
        else if(request.method==='disable'){await this.extensions.disable(id);next.enabled=false;}
        else if(request.method==='uninstall'){await this.extensions.uninstall(id);this.extensionServices.delete(id);next={...old,enabled:false,installed:false};}
        else if(request.method==='configure'){next.config=request.config??{};if(this.extensionServices.has(id)){await this.extensions.configure(id,next.config);if(old.enabled)await this.extensions.enable(id);}else if(!await this.startExtension(definition,next))throw new Error(uiText('extensions.noDesktop'));}
        else throw new Error(uiText('extensions.invalid'));
        this.saveExtensionState(id,next);
      }else if(request.kind==='extension-state'){
        this.assertExtensionCapability(request.id);
        const state=copyExtensionState(request.state),definition=this.extensionDefinition(request.id),old=this.extensionPreference(definition),service=this.extensionServices.get(request.id);
        if(state.version!==(definition.stateVersion??1)||service?.serialize&&!service.restore)throw new Error(uiText('extensions.unsupported'));
        await service?.restore?.(state.value);this.saveExtensionState(request.id,{...old,state});
      }else if(request.kind==='extension-invoke'){
        const service=this.extensionServices.get(request.id),definition=this.extensionDefinition(request.id);
        this.assertExtensionCapability(request.id);
        const operation=definition.operation?.(request.method,request.args,service?.status());
        if(service?.execution==='background'){
          this.extensionStarting=true;let value:unknown;try{value=await this.extensions.invoke(request.id,request.method,request.args);}finally{this.extensionStarting=false;}
          const jobId=(value as {jobId:number}).jobId;if(!Number.isSafeInteger(jobId)||jobId<1)throw new Error(uiText('extensions.invalid'));
          this.extensionJobs.set(jobId,{actor,method:request.method,id:request.id,operation:operation?compactChange(operation) as Record<string,unknown>:undefined});result={toolResult:value};
          const early=this.earlyExtensionResults.get(jobId);this.earlyExtensionResults.clear();if(early)void this.completeExtension(jobId,early).catch(error=>{this.error=String(error);this.changed();});
        }else{
          result={toolResult:await this.extensions.invoke(request.id,request.method,request.args)};
          this.saveExtensionState(request.id,this.extensionPreference(definition));
          if(operation)this.journal.record(actor,'extension-result',{request:{kind:'extension-result',id:request.id,method:request.method,result:compactChange(operation)}},this.session.events);
        }
      }else if(request.kind==='extension-result'){
        actor=validateActor(request.actor);this.session.actor=actor;
      }else if(request.kind==='mcp'){
        if(request.tool==='undo' && this.session.events.at(-1)?.type==='card_create' && ['000','001','002','003'].includes(this.session.events.at(-1)!.cardId))throw new Error(uiText('webview/controller.text006'));
        const previousClient=this.session.clientId;
        try{this.session.clientId=actor.id;const tool=validateToolCall(request.tool,request.args);if(request.tool==='set_field' && request.args.path==='/images'){
          if(!validCardImages(request.args.value))throw new Error(uiText('images.invalid'));
          if(!desktopExecute)throw new Error(uiText('images.desktopOnly'));
          await desktopExecute('verify-images',{images:request.args.value});
          executeAction(this.session,{kind:'images-update',id:request.args.cardId as string,images:request.args.value});result={toolResult:{id:request.args.cardId,updated:true}};
        }else if(tool.execution==='desktop'){if(!desktopExecute)throw new Error(uiText('mcp/extended.desktopOnly'));result={toolResult:await desktopExecute(request.tool,request.args)};}else result={toolResult:callTool(this.session,request.tool,request.args)};}
        finally{this.session.clientId=previousClient;}

      } else if(request.kind==='images-import'){
        const card=readCard(this.session,request.id);
        if(request.inputs.length>64)throw new Error(uiText('images.tooLarge'));
        if(request.beforeContent!==undefined && request.beforeContent!==card.content)throw new Error(uiText('images.editConflict'));
        if(!desktopExecute)throw new Error(uiText('images.desktopOnly'));
        feedbackId=`images-import:${request.id}`;this.feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.imagesProgress',{arg0:0,arg1:request.inputs.length})});
        const progressToken=this.feedback.beginProgress(feedbackId);
        const batch=await desktopExecute('images-import',{inputs:request.inputs,feedbackId,progressToken}) as Omit<CardImage,'id'>[]|{images:Omit<CardImage,'id'>[];failures:string[]};
        const imported=Array.isArray(batch)?batch:batch.images,failures=Array.isArray(batch)?[]:batch.failures;
        const images=imported.map(image=>({...image,id:this.session.newId()}));
        if(images.length)executeAction(this.session,{kind:'images-append',id:request.id,images,...(request.offset===undefined?{}:{offset:request.offset}),...(request.beforeContent===undefined?{}:{beforeContent:request.beforeContent})});
        completed={id:feedbackId,kind:failures.length?'error':'success',text:uiText('feedback.imagesDone',{arg0:images.length,arg1:failures.length}),...(failures.length?{detail:failures.join('\n')}: {})};
      } else if(request.kind==='share-export'){
        readCard(this.session,request.id);if(!desktopExecute)throw new Error(uiText('share.desktopOnly'));
        feedbackId=`share-export:${request.id}`;this.feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.exportPreparing')});
        const exported=await desktopExecute('share-export',{id:request.id,feedbackId}) as {path:string;cards:number;assets:number}|null;
        if(exported)completed={id:feedbackId,kind:'success',text:uiText('feedback.exportDone',{arg0:exported.cards,arg1:exported.assets}),detail:exported.path};
        else this.feedback.clear(feedbackId);
      } else if(request.kind==='share-import'){
        if(!desktopExecute)throw new Error(uiText('share.desktopOnly'));
        feedbackId='share-import';this.feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.importPreparing')});
        const pkg=await desktopExecute('share-import',{feedbackId}) as SharePackage|null;
        if(pkg){const imported=importSharePackage(this.session,pkg,request.parent);result={createdId:imported.rootId};completed={id:feedbackId,kind:'success',text:uiText('feedback.importDone',{arg0:pkg.cards.length,arg1:pkg.assets.length})};}
        else this.feedback.clear(feedbackId);
      } else if(request.kind==='images-update'){
        if(!validCardImages(request.images))throw new Error(uiText('images.invalid'));
        if(desktopExecute)await desktopExecute('verify-images',{images:request.images});
        result=executeAction(this.session,request);
      } else if(request.kind==='window-state'){
        // Native effect has already completed; retain the completed gesture in the feed.
      } else if(request.kind==='workspace'){
        if(!desktopExecute)throw new Error(uiText('mcp/extended.desktopOnly'));await desktopExecute('switch_workspace',{path:request.path});
      } else if(request.kind==='signature'){
        actor=validateActor({kind:'user',id:'user',name:request.name});this.session.actor=actor;this.view={...this.view,userSignature:actor.name};
      } else if(request.kind==='tutorial'){
        const existing=this.view.tutorialCardId ? this.session.state.cards.get(this.view.tutorialCardId) : undefined;
        if(this.view.tutorialEdition!==TUTORIAL_EDITION || !existing || existing.deleted)await this.prepareTutorialAssets?.();
        const id=ensureTutorial(this.session,this.view.tutorialCardId,this.view.tutorialEdition ?? 0);
        const opened=freshWindow(this.view,id);
        this.view={...opened.view,tutorialCardId:id,tutorialEdition:TUTORIAL_EDITION,windows:{...opened.view.windows,[opened.windowId]:{...windowViewFor(opened.view,opened.windowId),childArea:{width:260,height:160}}}};
        result={createdId:id,createdWindowId:opened.windowId};
      } else if(request.kind==='history'){
        if(!['undo','redo'].includes(request.direction)||(request.scope!==null&&typeof request.scope!=='string'))throw new Error(uiText('undo.changed'));
        const entry=this.history.run(this.session,request.direction,request.scope,request.expectedEventId);
        if(entry)this.pendingHistoryNotice={key:this.session.events.at(-1)!.id,direction:request.direction,entry};
      } else if(request.kind==='canvas-view'){
        const card=this.session.state.cards.get(request.cardId);
        if(!card||card.deleted||rendererOf(this.session.state,request.cardId)!=='plane'||typeof request.windowId!=='string'||request.windowId.length>220||!validCanvasView(request.view))throw new Error(uiText('drawing.invalid'));
        const views=this.view.canvasViews??{};this.view={...this.view,canvasViews:{...views,[request.windowId]:{...views[request.windowId],[request.cardId]:structuredClone(request.view)}}};
      } else if(request.kind==='window-font-scale'){
        if(typeof request.windowId!=='string'||!request.windowId.length||request.windowId.length>220||!validWindowFontScale(request.scale))throw new Error(uiText('windowControls.invalidFontScale'));
        this.view={...this.view,windowFontScales:{...this.view.windowFontScales,[request.windowId]:request.scale}};
      } else if(request.kind==='window-snap-distance'){
        if(!validSnapDistance(request.distance))throw new Error(uiText('windowSnap.invalid'));
        if(desktopExecute)await desktopExecute('window-snap-distance',{distance:request.distance});
        this.view={...this.view,windowSnapDistance:request.distance};
      } else if(request.kind==='markdown-editor-options') {
        this.view={...this.view,markdownEditor:markdownEditorOptions({...markdownEditorOptions(this.view.markdownEditor),...request.options})};
      } else if(request.kind==='theme') {
        if(!validThemeId(request.theme))throw new Error(uiText('themes.invalid'));
        this.view={...this.view,theme:request.theme};
      } else if(request.kind==='skin') {
        if(!isSkin(request.skin))throw new Error(uiText('webview/controller.invalidSkin'));
        this.view={...this.view,skin:request.skin};
      } else if(request.kind==='interaction') {
        if(!validCanvasBindings(request.canvasDragBindings))throw new Error(uiText("webview/controller.text003"));
        this.view={...this.view,canvasDragBindings:request.canvasDragBindings};
      } else if (request.kind === 'appearance') {
        if(!Number.isFinite(request.cardRadius) || request.cardRadius<0 || request.cardRadius>MAX_CARD_RADIUS) throw new Error(uiText("webview/controller.text004"));
        this.view={...this.view,cardRadius:request.cardRadius};
      } else if (request.kind === 'close-all') {
        this.view = { ...this.view, openWindows: [] };
      } else if (request.kind === 'view') {
        if(request.blockFold){
          const card=this.session.state.cards.get(request.id);
          if(!card||card.deleted||!validBlockKey(request.blockFold.key)||typeof request.blockFold.collapsed!=='boolean')throw new Error(uiText('markdown.invalidFold'));
          this.view={...this.view,cardBlockFolds:{...this.view.cardBlockFolds,[request.id]:{...this.view.cardBlockFolds?.[request.id],[request.blockFold.key]:request.blockFold.collapsed}}};
        }else{
        if (request.childArea && (!Number.isFinite(request.childArea.width) || !Number.isFinite(request.childArea.height) || request.childArea.width < 0 || request.childArea.height < 0)) throw new Error(uiText("webview/controller.text005"));
        const old = this.view.windows[request.id] ?? { focusId: windowAnchor(request.id), bounds: null,
          regions: { breadcrumb: 32, content: 200, children: 240 }, collapsed: { breadcrumb: false, content: false, children: false } };
        const focus=request.focus ?? old.focusId;
        if(focus!==old.focusId&&old.childArea){
          const previous=this.session.state.cards.get(old.focusId);
          if(previous&&!previous.deleted&&previous.layoutSizes===undefined&&regionLayout(rendererOf(this.session.state,previous.id)))setField(this.session,previous.id,'/layoutSizes',updatedLayoutSizes(undefined,rendererOf(this.session.state,previous.id),old.childArea));
        }
        const target=this.session.state.cards.get(request.cardId ?? focus);
        if(request.childArea&&target&&!target.deleted){
          const layout=request.layout ?? rendererOf(this.session.state,target.id);
          if(regionLayout(layout))setField(this.session,target.id,'/layoutSizes',updatedLayoutSizes(target.layoutSizes,layout,request.childArea));
        }
        const focused=this.session.state.cards.get(focus);
        const requestedIsCurrent=request.childArea&&target?.id===focus&&(!request.layout||request.layout===rendererOf(this.session.state,focus));
        const area=requestedIsCurrent?request.childArea:focused&&(focus!==old.focusId||request.childArea)?savedChildArea(focused,rendererOf(this.session.state,focus)):undefined;
        this.view = { ...this.view, windows: { ...this.view.windows, [request.id]: { ...old,
          focusId: focus,
          ...(area ? { childArea: area } : {}),
          regions: { ...old.regions, content: request.contentHeight ?? old.regions.content } } } };
        }
      } else if (request.kind === 'window') {
        this.view = request.open ? openWindow(this.view, request.id) : closeWindow(this.view, request.id);
        if(request.open)this.view={...this.view,windows:{...this.view.windows,[request.id]:{...windowViewFor(this.view,request.id),focusId:windowAnchor(request.id)}}};
      } else if (request.kind === 'float') {
        const card = this.session.state.cards.get(request.id);
        if (card?.isPrefab && card.prefabRef===null) result = executeAction(this.session, { kind: 'instantiate', id: request.id, parent: null });
        else executeAction(this.session, { kind: 'move', id: request.id, parent: null, index: 0 });
        const opened=freshWindow(this.view,result.createdId ?? request.id);
        this.view=opened.view;result={...result,createdWindowId:opened.windowId};
      } else {
        if (request.kind === 'undo' && this.session.events.at(-1)?.type === 'card_create' && ['000','001','002','003'].includes(this.session.events.at(-1)!.cardId)) throw new Error(uiText("webview/controller.text006"));
        result = executeAction(this.session, request);

      }
      if(previousLayouts) {
        const windows = {...this.view.windows};
        for(const [id,before] of previousLayouts) {
          const after = rendererOf(this.session.state,id);
          if(after === before)continue;
          const card=this.session.state.cards.get(id)!,legacy=legacyAreas.get(id);
          if(card.layoutSizes===undefined&&legacy&&regionLayout(before))setField(this.session,id,'/layoutSizes',updatedLayoutSizes(undefined,before,legacy));
          if(!regionLayout(after))continue;
          for(const windowId of new Set([id,...Object.keys(windows).filter(key=>windows[key]?.focusId===id)])){
            windows[windowId]={...windowViewFor(this.view,windowId),childArea:savedChildArea(this.session.state.cards.get(id)!,after)!};
          }
        }
        this.view = {...this.view,windows};
      }
      const rewound=this.session.events.length<eventCount;
      const foldEvents=rewound?previousEvents.slice(this.session.events.length).reverse():this.session.events.slice(eventCount);
      for(const event of foldEvents)if(event.type==='field_set'&&event.path==='/content'&&typeof event.from==='string'&&typeof event.to==='string'){
        const folds=this.view.cardBlockFolds?.[event.cardId];if(folds)this.view={...this.view,cardBlockFolds:{...this.view.cardBlockFolds,[event.cardId]:rebaseBlockFolds(folds,rewound?event.to:event.from,rewound?event.from:event.to)}};
      }
      this.normalizeWindowFocus();
      const roots = new Set(windowCards(this.session.state));
      this.view = { ...this.view, openWindows: this.view.openWindows.filter(id => roots.has(windowAnchor(id)) || this.extensionDefinitions.some(e=>e.manifest.id===extensionId(windowAnchor(id))) && (this.view.extensions?.[extensionId(windowAnchor(id))!]?.enabled??true) && (this.view.extensions?.[extensionId(windowAnchor(id))!]?.installed??true)) };
      if(!readOnly)writeViewState(this.session.root, this.view, this.buffer.ops);
      if(!readOnly || this.session.events.length!==eventCount){
        const events=this.session.events.slice(eventCount);
        const undone=this.session.events.length<eventCount?previousEvents.slice(this.session.events.length):[];
        this.journal.record(actor,request.kind==='mcp'?request.tool:request.kind,{request:compactChange(request.kind==='mcp'?request.args:request.kind==='images-import'?imageRequestSummary(request):request),events:compactChange(events),undone:compactChange(undone),eventKeys:events.map(eventKey)},this.session.events);
      }
      const feedbackEvents=rewound?previousEvents.slice(this.session.events.length):this.session.events.slice(eventCount);
      if(sync){const count=changedCards(feedbackEvents).size;completed={id:feedbackId!,kind:'success',text:count?sync.target==='all'?uiText('feedback.syncAll',{arg0:changedInstances(this.session.state,feedbackEvents),arg1:count}):uiText('feedback.syncTemplate',{arg0:count}):uiText('feedback.syncUnchanged')};}
      if(completed||actor.kind==='ai'&&feedbackEvents.length){
        const outcome=completed,timestamp=rewound?this.session.clock():feedbackEvents.at(-1)?.timestamp??this.session.clock();
        this.pendingFeedback=()=>{if(outcome)this.feedback.publish(outcome);if(actor.kind==='ai')this.feedback.ai(actor,this.session.state,feedbackEvents,timestamp,rewound);};
      }
      await this.buffer.flushTo(this.backend);
      this.completeFeedback();
      if(this.pendingHistoryNotice){this.historyNotice=this.pendingHistoryNotice;this.pendingHistoryNotice=null;}
      if(this.session.events.length<eventCount){this.lastUndo=undoing;if(undoing)this.historyNotice={key:this.session.newId(),direction:'undo',entry:undoing};}
      else if(this.session.events.length>eventCount)this.lastUndo=null;
      this.status = uiText("webview/controller.text001");
      this.undoCount = this.session.events.length;
      this.nextUndo=undoPreview(this.session.state,this.session.events);
      this.historyScopes=this.history.summaries(this.session);
      return result;
    });
    this.queue = task.catch(error => { if(feedbackId)this.feedback.clear(feedbackId);this.error = error instanceof Error ? error.message : String(error); this.status = uiText("webview/controller.text007"); })
      .finally(() => { this.busy = false; this.nextUndo=undoPreview(this.session.state,this.session.events);this.historyScopes=this.history.summaries(this.session);this.changed(); });
    return task;
  }
  async flush(): Promise<void> { await this.queue; this.journal.sealPending();await this.buffer.flushTo(this.backend);this.completeFeedback(); }
  async retry(): Promise<void> { await this.flush();if(this.pendingHistoryNotice){this.historyNotice=this.pendingHistoryNotice;this.pendingHistoryNotice=null;} this.error = ''; this.status = uiText("webview/controller.text001"); this.changed(); }
}
