import type {ComponentType} from 'react';
import type {TextKey} from '../i18n/text.ts';
import type {ExtensionTutorial} from '../core/tutorial-schema.ts';
import type {CardFields,Layout} from '../core/types.ts';
import type {Action} from '../core/actions.ts';
import type {ExtensionTransport} from './desktop-service.ts';

export const EXTENSION_API_VERSION=3;
export type ExtensionState={version:number;value:Record<string,unknown>};
export type ExtensionConfig={installed:boolean;enabled:boolean;config:Record<string,unknown>;state?:ExtensionState};
export type ExtensionManifest={id:string;version:string;apiVersion:number;nameKey:TextKey;descriptionKey:TextKey;capabilities:readonly string[];tutorial:ExtensionTutorial};
export type ExtensionEvent={id:string;kind:'state'|'result';requestId?:string;value:unknown};
export interface ExtensionService {
 initialize(config:Record<string,unknown>,state?:Record<string,unknown>):Promise<void>;
 enable():Promise<void>;disable():Promise<void>;dispose():Promise<void>;
 configure(config:Record<string,unknown>):Promise<void>;
 invoke(method:string,args:Record<string,unknown>):Promise<unknown>;
 status():unknown;
 serialize?():Record<string,unknown>;
 restore?(state:Record<string,unknown>):Promise<void>;
 readonly execution?:'background';
 complete?(reply:unknown,jobId?:number):void;
}
export type ExtensionCardAction=Extract<Action,{kind:'create'|'edit'|'move'|'delete'|'layout'}>;
export type ExtensionCards={
 read(id:string):CardFields;
 list(parent:string|null,limit?:number):CardFields[];
 create(options:{parent:string|null;title?:string;content?:string;layout?:Layout}):Promise<string>;
 edit(id:string,field:'title'|'content',value:string,before?:string):Promise<void>;
 move(id:string,parent:string|null,index:number):Promise<void>;
 delete(id:string):Promise<void>;
 layout(id:string,layout:Layout):Promise<void>;
};
export type ExtensionSnapshot={installed:boolean;enabled:boolean;config:Readonly<Record<string,unknown>>;status:unknown;state:ExtensionState|undefined};
export type ExtensionMessage={id:string;text:string;detail?:string;kind?:'info'|'success'|'error';duration?:number};
/** The only host surface exposed to an extension view. No controller, filesystem or IPC. */
export interface ExtensionContext {
 readonly id:string;readonly windowId:string;readonly workspaceRoot:string;
 getSnapshot():ExtensionSnapshot;
 subscribe(listener:()=>void):()=>void;
 invoke<T=unknown>(method:string,args?:Record<string,unknown>):Promise<T>;
 configure(config:Record<string,unknown>):Promise<void>;
 saveState(state:ExtensionState):Promise<void>;
 readonly cards:ExtensionCards;
 notify(message:ExtensionMessage):void;
 openCard(id:string):Promise<void>;
 close():void;
 readonly canChooseDirectory:boolean;
 chooseDirectory():Promise<string|null>;
 onBeforeClose(flush:()=>void|Promise<unknown>):()=>void;
 onDispose(cleanup:()=>void):()=>void;
}
export type ExtensionViewProps={context:ExtensionContext};
export type ExtensionEnvironment={workspaceRoot:string;transport?:ExtensionTransport};
export type ExtensionDefinition={
 manifest:ExtensionManifest;
 native?:boolean;
 createService(environment:ExtensionEnvironment):ExtensionService|undefined;
 loadView:()=>Promise<{default:ComponentType<ExtensionViewProps>}>;
 defaultConfig?:(workspaceRoot:string)=>Record<string,unknown>;
 restorePreference?:(preference:ExtensionConfig)=>ExtensionConfig;
 stateVersion?:number;
 initialSize?:{width:number;height:number};
 /** Absent means a private operation; an extension supplies its own bounded audit fields. */
 operation?:(method:string,args:Record<string,unknown>,status:unknown)=>Record<string,unknown>|undefined;
};
