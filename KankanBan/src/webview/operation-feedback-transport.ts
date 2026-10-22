import type {DesktopBus} from './desktop-mirror.ts';
import {DESKTOP_CHANNEL} from './desktop-mirror.ts';
import type {OperationFeedback,OperationFeedbackHub} from './operation-feedback.ts';
/** Lightweight feedback travels independently of the card snapshot. Main alone broadcasts. */
export async function connectOperationFeedback(source:OperationFeedbackHub,bus:DesktopBus,main:boolean,workspace:string,report:(error:string)=>void):Promise<()=>void>{
 const channel=`${DESKTOP_CHANNEL}:operation-feedback`;
 if(main)return source.subscribe(notice=>{void bus.emit(channel,{workspace,notice}).catch(error=>report(String(error)));});
 return bus.listen<{workspace:string;notice:OperationFeedback}>(channel,event=>{if(event.payload.workspace.replaceAll('\\','/')===workspace.replaceAll('\\','/'))source.publish(event.payload.notice);});
}
