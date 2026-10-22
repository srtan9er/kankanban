import {MessageNotice} from './MessageCenter.tsx';
import {PrototypeNote} from './PrototypeNote.tsx';
import {extensionView} from './extension-views.tsx';
import {extensionId} from '../extensions/registry.ts';
import {windowAnchor} from '../core/window-identity.ts';
import {EditMode} from './edit-mode.ts';
import {uiText} from '../i18n/text.ts';
import type {WorkspaceAppProps} from './WorkspaceApp.tsx';
import type {CardFields} from '../core/types.ts';
import {useEffect,useMemo,useRef,useState,Component,Suspense,type ReactNode} from 'react';
import {createExtensionContext,type ExtensionSend} from './extension-context.ts';
import {invoke} from '@tauri-apps/api/core';
import './extensions.css';
import {isTauri} from './tauri-backend.ts';
export function ExtensionWindow({controller:c,windowId,send,close,startDrag}:{controller:import('./controller.ts').WorkspaceController;windowId:string;send:ExtensionSend;close:WorkspaceAppProps['close'];startDrag:WorkspaceAppProps['startDrag']}){
 const [windowError,setWindowError]=useState('');
 const id=extensionId(windowAnchor(windowId))??'',definition=c.extensionDefinitions.find(e=>e.manifest.id===id),manifest=definition?.manifest,View=extensionView(id,c.extensionDefinitions);
 const initialSize=definition?.initialSize??{width:920,height:680};
 useEffect(()=>{let active=true;if(isTauri())void invoke<unknown>('window_preferences').then(value=>{if(active && !value)return invoke('resize_note',{...initialSize,finish:true});}).catch(error=>{if(active)setWindowError(String(error));});return()=>{active=false;};},[]);
 const latest=useRef({send,close});latest.current={send,close};
 const adapter=useMemo(()=>definition?createExtensionContext({controller:c,definition,send:request=>latest.current.send(request),windowId,close:()=>latest.current.close?.(),...(isTauri()?{chooseDirectory:()=>invoke<string|null>('choose_workspace_folder')}:{})}):null,[c,definition,windowId]);
 useEffect(()=>()=>adapter?.dispose(),[adapter]);
 const card:CardFields={id:windowAnchor(windowId),title:uiText(manifest?.nameKey ?? 'extensions.missing'),content:'',layout:'plain',type:null,isPrefab:false,prefabRef:null,overrides:[],createdAt:0,updatedAt:0,createdBy:'extension',editingBy:null,deleted:false};
 return <EditMode.Provider value={{editable:false,busy:false}}><PrototypeNote extension card={card} viewId={windowId} send={send} close={close} startDrag={startDrag} hideBody add={()=>{}} breadcrumb={<span>{uiText('extensions.tab')}</span>}><ExtensionBoundary><MessageNotice text={windowError}/>{View&&adapter?<Suspense fallback={null}><View context={adapter.context}/></Suspense>:<p>{uiText('extensions.missing')}</p>}</ExtensionBoundary></PrototypeNote></EditMode.Provider>;
}
class ExtensionBoundary extends Component<{children:ReactNode},{error:string|null}>{
 override state:{error:string|null}={error:null};
 static getDerivedStateFromError(error:unknown){return {error:String(error)};}
 override render(){return this.state.error?<MessageNotice text={this.state.error} detail={uiText('extensions.failed')} retry={()=>this.setState({error:null})}/>:this.props.children;}
}
