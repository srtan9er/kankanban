import texts from './zh-CN.json' with {type:'json'};
import {defineExtension} from '../definition.ts';
import {EXTENSION_API_VERSION} from '../contracts.ts';
import {DesktopExtensionService} from '../desktop-service.ts';
import {gitTutorial} from './tutorial.ts';

export const gitExtension=defineExtension({
 manifest:{id:'git',version:'0.2.0',apiVersion:EXTENSION_API_VERSION,nameKey:'extension/git.title',descriptionKey:'extension/git.description',capabilities:['project-git'],tutorial:gitTutorial},
 native:true,createService:({transport})=>transport?new DesktopExtensionService('git',transport):undefined,
 loadView:()=>import('./GitPanel.tsx').then(module=>({default:module.GitPanel})),
 defaultConfig:root=>({root}),initialSize:{width:920,height:680},
 operation:(method,args,status)=>{
  if(['status','graph','diff','compare','commitDetail','openFile'].includes(method))return;
  return {repository:String((status as Record<string,unknown>)?.root??''),arguments:Object.fromEntries(Object.entries(args).filter(([key])=>['paths','ref','name','message','remote','side','confirmed'].includes(key)))};
 }
},{namespace:'extension/git',messages:texts});
