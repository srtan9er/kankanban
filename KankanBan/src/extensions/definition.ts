import {registerTextCatalog,uiText} from '../i18n/text.ts';
import {validExtensionTutorial} from '../core/tutorial-schema.ts';
import {EXTENSION_API_VERSION,type ExtensionDefinition,type ExtensionState} from './contracts.ts';

export function defineExtension(definition:ExtensionDefinition,texts?:{namespace:`extension/${string}`;messages:Readonly<Record<string,string>>}):ExtensionDefinition{
 if(texts){if(texts.namespace!==`extension/${definition.manifest.id}`)throw new Error(uiText('extensions.invalid'));registerTextCatalog(texts.namespace,texts.messages);}
 const m=definition.manifest;
 if(m.apiVersion!==EXTENSION_API_VERSION||!/^[a-z][a-z0-9-]{0,63}$/.test(m.id))throw new Error(uiText('extensions.invalid'));
 if(!validExtensionTutorial(m.tutorial))throw new Error(uiText('extensions.invalidTutorial'));
 uiText(m.nameKey);uiText(m.descriptionKey);
 return definition;
}
/** State is JSON data, not handles/functions. Bound it before changing the authoritative service. */
export function copyExtensionState(state:ExtensionState):ExtensionState{
 if(!state||!Number.isSafeInteger(state.version)||state.version<1||!state.value||typeof state.value!=='object'||Array.isArray(state.value))throw new Error(uiText('extensions.invalidConfig'));
 let json:string;
 try{json=JSON.stringify(state,(_key,value)=>{if(value===undefined||typeof value==='function'||typeof value==='symbol'||typeof value==='number'&&!Number.isFinite(value))throw new Error();return value;});}
 catch{throw new Error(uiText('extensions.invalidConfig'));}
 if(new TextEncoder().encode(json).byteLength>2*1024*1024)throw new Error(uiText('extensions.invalidConfig'));
 return JSON.parse(json) as ExtensionState;
}
