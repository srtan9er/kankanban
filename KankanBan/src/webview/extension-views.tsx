import {lazy,type LazyExoticComponent,type ComponentType} from 'react';
import {BUILTIN_EXTENSIONS} from '../extensions/catalog.ts';
import type {ExtensionDefinition,ExtensionViewProps} from '../extensions/contracts.ts';
export type {ExtensionViewProps} from '../extensions/contracts.ts';
const views=new WeakMap<ExtensionDefinition,LazyExoticComponent<ComponentType<ExtensionViewProps>>>();
export function extensionView(id:string,definitions:readonly ExtensionDefinition[]=BUILTIN_EXTENSIONS){
 const definition=definitions.find(entry=>entry.manifest.id===id);if(!definition)return;
 let View=views.get(definition);if(!View){View=lazy(definition.loadView);views.set(definition,View);}return View;
}
