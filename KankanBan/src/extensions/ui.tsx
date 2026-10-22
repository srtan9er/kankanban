import type {HTMLAttributes} from 'react';
export {Icon} from '../webview/icons/Icon.tsx';
export {DisclosureIcon} from '../webview/icons/Icon.tsx';
export {MessageNotice} from '../webview/MessageCenter.tsx';

/** Keep extension interaction and shortcuts out of the card/tree window handlers. */
export function ExtensionSurface({interactive=true,onKeyDown,...props}:HTMLAttributes<HTMLDivElement>&{interactive?:boolean}){
 return <div {...props} data-extension-interactive={interactive?true:undefined} onKeyDown={event=>{
  onKeyDown?.(event);
  if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())){
   event.stopPropagation();
   if(!(event.target instanceof Element)||!event.target.closest('input,textarea,[contenteditable="true"]'))event.preventDefault();
  }
 }}/>;
}
