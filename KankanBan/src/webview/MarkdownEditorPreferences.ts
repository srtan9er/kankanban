import {createContext, useContext} from 'react';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS, type MarkdownEditorOptions} from '../core/markdown-editor-options.ts';

export const MarkdownEditorPreferences = createContext<Readonly<MarkdownEditorOptions>>(DEFAULT_MARKDOWN_EDITOR_OPTIONS);
export const useMarkdownEditorOptions = (): Readonly<MarkdownEditorOptions> => useContext(MarkdownEditorPreferences);
