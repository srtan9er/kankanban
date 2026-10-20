/** Local editor preferences, separate from Markdown content and collaboration records. */
export type MarkdownEditorOptions = {
  revealScope: 'line' | 'block' | 'all' | 'none';
  markerStyle: 'muted' | 'accent';
  revealSelection: boolean;
  revealCodeFences: boolean;
  autoCloseCodeFences: boolean;
  autoContinueBlocks: boolean;
  followCaret: boolean;
  indentSize: 2 | 4 | 8;
  mergeAdjacentFormatting: boolean;
  formatShortcuts: boolean;
  spellcheck: boolean;
  copyFormat: 'markdown' | 'plain';
};

export const DEFAULT_MARKDOWN_EDITOR_OPTIONS: Readonly<MarkdownEditorOptions> = Object.freeze({
  revealScope: 'line', markerStyle: 'muted', revealSelection: true,
  revealCodeFences: true, autoCloseCodeFences: true, autoContinueBlocks: true, followCaret: true,
  indentSize: 4,
  mergeAdjacentFormatting: true,
  formatShortcuts: true, spellcheck: true, copyFormat: 'markdown',
});

export function markdownEditorOptions(value: unknown): MarkdownEditorOptions {
  const defaults = DEFAULT_MARKDOWN_EDITOR_OPTIONS;
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    revealScope: ['line', 'block', 'all', 'none'].includes(raw.revealScope as string) ? raw.revealScope as MarkdownEditorOptions['revealScope'] : defaults.revealScope,
    markerStyle: raw.markerStyle === 'accent' ? 'accent' : defaults.markerStyle,
    revealSelection: typeof raw.revealSelection === 'boolean' ? raw.revealSelection : defaults.revealSelection,
    revealCodeFences: typeof raw.revealCodeFences === 'boolean' ? raw.revealCodeFences : defaults.revealCodeFences,
    autoCloseCodeFences: typeof raw.autoCloseCodeFences === 'boolean' ? raw.autoCloseCodeFences : defaults.autoCloseCodeFences,
    autoContinueBlocks: typeof raw.autoContinueBlocks === 'boolean' ? raw.autoContinueBlocks : defaults.autoContinueBlocks,
    followCaret: typeof raw.followCaret === 'boolean' ? raw.followCaret : defaults.followCaret,
    indentSize: raw.indentSize===2||raw.indentSize===4||raw.indentSize===8 ? raw.indentSize : defaults.indentSize,
    mergeAdjacentFormatting: typeof raw.mergeAdjacentFormatting==='boolean' ? raw.mergeAdjacentFormatting : defaults.mergeAdjacentFormatting,
    formatShortcuts: typeof raw.formatShortcuts === 'boolean' ? raw.formatShortcuts : defaults.formatShortcuts,
    spellcheck: typeof raw.spellcheck === 'boolean' ? raw.spellcheck : defaults.spellcheck,
    copyFormat: raw.copyFormat === 'plain' ? 'plain' : defaults.copyFormat,
  };
}
