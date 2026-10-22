import {defineExtension} from '../../src/extensions/definition.ts';
import {EXTENSION_API_VERSION,type ExtensionService} from '../../src/extensions/contracts.ts';

/** Acceptance fixture: only this directory and a catalog entry are needed by the host. */
export const counterDefinition=defineExtension({
 manifest:{id:'counter',version:'1.0.0',apiVersion:EXTENSION_API_VERSION,nameKey:'extension/counter.title',descriptionKey:'extension/counter.description',capabilities:['cards:read','cards:write'],tutorial:{root:'start',cards:[{key:'start',parent:null,role:'level',title:'extension/counter.title',content:'extension/counter.description'}]}},
 loadView:()=>import('./counter-view.tsx'),stateVersion:1,
 createService:():ExtensionService=>{
  let count=0,enabled=false;
  return {
   async initialize(_config,state){count=Number(state?.count??0);},
   async configure(){},async enable(){enabled=true;},async disable(){enabled=false;},async dispose(){enabled=false;},
   status:()=>({enabled,count}),serialize:()=>({count}),async restore(state){count=Number(state.count);},
   async invoke(method){if(!enabled||method!=='increment')throw new Error('test request');return {count:++count};}
  };
 }
},{namespace:'extension/counter',messages:{title:'Counter',description:'Test-only extension'}});
