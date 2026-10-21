import {glyphs,type IconName} from './glyphs.tsx';
import './icons.css';
export type {IconName} from './glyphs.tsx';

/** Labels belong to the owning button, through uiText; glyphs are decorative. */
export function Icon({name,className,size=16}:{name:IconName;className?:string|undefined;size?:number}){
 const glyph=glyphs[name];
 return <svg className={`ui-icon${className?' '+className:''}`} data-icon={name} width={size} height={size} viewBox={glyph.viewBox} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyph.drawing}</svg>;
}

/** The arrow describes the available action: up to fold, down to unfold. */
export function DisclosureIcon({expanded}:{expanded:boolean}){return <Icon name={expanded?'chevronUp':'chevronDown'}/>;}
