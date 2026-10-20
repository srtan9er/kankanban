import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {MarkdownEditorSettings} from '../src/webview/MarkdownEditorSettings.tsx';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS,type MarkdownEditorOptions} from '../src/core/markdown-editor-options.ts';
import {uiText} from '../src/i18n/text.ts';
import type {Request} from '../src/webview/controller.ts';

test('editor settings expose all choices, send partial preferences and reset without changing content',async()=>{
  const host=document.createElement('div'),root=createRoot(host),requests:Request[]=[];document.body.append(host);
  let options:MarkdownEditorOptions={...DEFAULT_MARKDOWN_EDITOR_OPTIONS};
  const render=()=>root.render(createElement(MarkdownEditorSettings,{options,send:async request=>{requests.push(request);if(request.kind==='markdown-editor-options')options={...options,...request.options};render();}}));
  try{
    await act(async()=>render());
    assert.equal(host.querySelector('h3')?.textContent,uiText('markdownEditor.title'));
    assert.equal(host.querySelectorAll('select').length,4);
    assert.equal(host.querySelectorAll('input[type=checkbox]').length,8);
    for(const field of ['revealCodeFences','autoCloseCodeFences','autoContinueBlocks','followCaret','mergeAdjacentFormatting'] as const){
      const label=[...host.querySelectorAll('label')].find(item=>item.textContent===uiText(`markdownEditor.${field}`));
      const input=label?.querySelector('input');assert.ok(input);assert.equal(input.checked,true);
      await act(async()=>input.click());
      assert.deepEqual(requests.at(-1),{kind:'markdown-editor-options',options:{[field]:false}});
    }
    const selects=host.querySelectorAll('select');
    assert.deepEqual([...selects[0]!.options].map(option=>option.value),['line','block','all','none']);
    await act(async()=>{selects[0]!.value='all';selects[0]!.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.deepEqual(requests.at(-1),{kind:'markdown-editor-options',options:{revealScope:'all'}});
    assert.equal((host.querySelector('select') as HTMLSelectElement).value,'all');
    const indentLabel=[...host.querySelectorAll('label')].find(label=>label.textContent?.startsWith(uiText('markdownEditor.indentSize'))),indent=indentLabel?.querySelector('select');assert.ok(indent);
    assert.deepEqual([...indent.options].map(option=>option.value),['2','4','8']);assert.equal(indent.value,'4');
    await act(async()=>{indent.value='2';indent.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.deepEqual(requests.at(-1),{kind:'markdown-editor-options',options:{indentSize:2}});
    await act(async()=>host.querySelector('button')!.click());
    assert.deepEqual(options,DEFAULT_MARKDOWN_EDITOR_OPTIONS);
    assert.ok(requests.every(request=>request.kind==='markdown-editor-options'));
  }finally{await act(async()=>root.unmount());host.remove();}
});

test('failed settings persistence is visible and settings controls become available again',async()=>{
  const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
  try{
    await act(async()=>root.render(createElement(MarkdownEditorSettings,{options:DEFAULT_MARKDOWN_EDITOR_OPTIONS,send:async()=>{throw new Error('disk unavailable');}})));
    await act(async()=>host.querySelector('button')!.click());
    assert.equal(host.querySelector('[role=alert]')?.textContent,'Error: disk unavailable');
    assert.equal(host.querySelector('fieldset')!.disabled,false);
  }finally{await act(async()=>root.unmount());host.remove();}
});
