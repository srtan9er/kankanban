import {MessageNotice} from './MessageCenter.tsx';
import {useState} from 'react';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS,type MarkdownEditorOptions} from '../core/markdown-editor-options.ts';
import {uiText} from '../i18n/text.ts';
import type {Request} from './controller.ts';
import './markdown-editor-settings.css';

export function MarkdownEditorSettings({options,send,disabled=false}:{options:Readonly<MarkdownEditorOptions>;send:(request:Request)=>Promise<unknown>;disabled?:boolean}) {
  const [error,setError]=useState(''),[pending,setPending]=useState(false);
  const update=(changes:Partial<MarkdownEditorOptions>)=>{
    setPending(true);setError('');
    void send({kind:'markdown-editor-options',options:changes}).catch(reason=>setError(String(reason))).finally(()=>setPending(false));
  };
  return <section className="settings-card markdown-editor-settings" aria-labelledby="markdown-editor-settings-title">
    <h3 id="markdown-editor-settings-title">{uiText('markdownEditor.title')}</h3>
    <p>{uiText('markdownEditor.help')}</p>
    <fieldset disabled={disabled||pending}>
      <label className="markdown-editor-option">{uiText('markdownEditor.revealScope')}
        <select value={options.revealScope} onChange={event=>update({revealScope:event.target.value as MarkdownEditorOptions['revealScope']})}>
          <option value="line">{uiText('markdownEditor.scopeLine')}</option><option value="block">{uiText('markdownEditor.scopeBlock')}</option>
          <option value="all">{uiText('markdownEditor.scopeAll')}</option><option value="none">{uiText('markdownEditor.scopeNone')}</option>
        </select>
      </label>
      <p>{uiText('markdownEditor.scopeHelp')}</p>
      <label className="markdown-editor-option">{uiText('markdownEditor.markerStyle')}
        <select value={options.markerStyle} onChange={event=>update({markerStyle:event.target.value as MarkdownEditorOptions['markerStyle']})}>
          <option value="muted">{uiText('markdownEditor.styleMuted')}</option><option value="accent">{uiText('markdownEditor.styleAccent')}</option>
        </select>
      </label>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.revealSelection} onChange={event=>update({revealSelection:event.target.checked})}/>{uiText('markdownEditor.revealSelection')}</label>
      <p>{uiText('markdownEditor.selectionHelp')}</p>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.revealCodeFences} onChange={event=>update({revealCodeFences:event.target.checked})}/>{uiText('markdownEditor.revealCodeFences')}</label>
      <p>{uiText('markdownEditor.codeFencesHelp')}</p>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.autoCloseCodeFences} onChange={event=>update({autoCloseCodeFences:event.target.checked})}/>{uiText('markdownEditor.autoCloseCodeFences')}</label>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.autoContinueBlocks} onChange={event=>update({autoContinueBlocks:event.target.checked})}/>{uiText('markdownEditor.autoContinueBlocks')}</label>
      <p>{uiText('markdownEditor.continueBlocksHelp')}</p>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.followCaret} onChange={event=>update({followCaret:event.target.checked})}/>{uiText('markdownEditor.followCaret')}</label>
      <label className="markdown-editor-option">{uiText('markdownEditor.indentSize')}
        <select value={options.indentSize} onChange={event=>update({indentSize:Number(event.target.value) as MarkdownEditorOptions['indentSize']})}>
          {[2,4,8].map(size=><option key={size} value={size}>{uiText('markdownEditor.indentSpaces',{arg0:size})}</option>)}
        </select>
      </label>
      <p>{uiText('markdownEditor.indentHelp')}</p>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.mergeAdjacentFormatting} onChange={event=>update({mergeAdjacentFormatting:event.target.checked})}/>{uiText('markdownEditor.mergeAdjacentFormatting')}</label>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.formatShortcuts} onChange={event=>update({formatShortcuts:event.target.checked})}/>{uiText('markdownEditor.formatShortcuts')}</label>
      <p>{uiText('markdownEditor.shortcutsHelp')}</p>
      <label className="markdown-editor-check"><input type="checkbox" checked={options.spellcheck} onChange={event=>update({spellcheck:event.target.checked})}/>{uiText('markdownEditor.spellcheck')}</label>
      <label className="markdown-editor-option">{uiText('markdownEditor.copyFormat')}
        <select value={options.copyFormat} onChange={event=>update({copyFormat:event.target.value as MarkdownEditorOptions['copyFormat']})}>
          <option value="markdown">{uiText('markdownEditor.copyMarkdown')}</option><option value="plain">{uiText('markdownEditor.copyPlain')}</option>
        </select>
      </label>
      <p>{uiText('markdownEditor.copyHelp')}</p><p>{uiText('markdownEditor.sourceHelp')}</p>
      <button type="button" onClick={()=>update({...DEFAULT_MARKDOWN_EDITOR_OPTIONS})}>{uiText('markdownEditor.reset')}</button>
    </fieldset>
    <MessageNotice text={error}/>
  </section>;
}
