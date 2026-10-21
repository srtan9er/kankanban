import {discardLegacyInk} from '../core/drawing.ts';
import type {ReactNode} from 'react';
import type {CardImage} from '../core/types.ts';
import {RichImageBody} from './RichImageBody.tsx';
import type {Request} from './controller.ts';
import type {MarkdownSyntaxReveal} from './markdown-syntax-reveal.ts';
/** Text and image bodies share formatting and source-mapped task editing. */
export function Markdown({text,placeholder,images=[],id,send,prepare,compact=false,syntaxReveal}:{text:string;compact?:boolean;placeholder?:string;images?:CardImage[];id?:string;send?:(request:Request)=>Promise<unknown>;prepare?:(()=>Promise<unknown>)|undefined;syntaxReveal?:MarkdownSyntaxReveal|undefined}):ReactNode {
 text=discardLegacyInk(text);
 if(!text.length && placeholder)return <div className="markdown rich-image-body body-placeholder"><div className="rich-image-flow"><p className="rich-text-paragraph rich-text-inset" data-md-kind="p">{placeholder}</p></div></div>;
 return <RichImageBody text={text} images={images} id={id} send={send} prepare={prepare} compact={compact} syntaxReveal={syntaxReveal}/>;
}
