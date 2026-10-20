/** Local editor preferences, separate from Markdown content and collaboration records. */
export type MarkdownEditorOptions = {
  revealScope: 'line' | 'block' | 'all' | 'none';
  markerStyle: 'muted' | 'accent';
  revealSelection: boolean;
  formatShortcuts: boolean;
  spellcheck: boolean;
  copyFormat: 'markdown' | 'plain';
};

export const DEFAULT_MARKDOWN_EDITOR_OPTIONS: Readonly<MarkdownEditorOptions> = Object.freeze({
  revealScope: 'line', markerStyle: 'muted', revealSelection: true,
  formatShortcuts: true, spellcheck: true, copyFormat: 'markdown',
});

export function markdownEditorOptions(value: unknown): MarkdownEditorOptions {
  const defaults = DEFAULT_MARKDOWN_EDITOR_OPTIONS;
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    revealScope: ['line', 'block', 'all', 'none'].includes(raw.revealScope as string) ? raw.revealScope as MarkdownEditorOptions['revealScope'] : defaults.revealScope,
    markerStyle: raw.markerStyle === 'accent' ? 'accent' : defaults.markerStyle,
    revealSelection: typeof raw.revealSelection === 'boolean' ? raw.revealSelection : defaults.revealSelection,
    formatShortcuts: typeof raw.formatShortcuts === 'boolean' ? raw.formatShortcuts : defaults.formatShortcuts,
    spellcheck: typeof raw.spellcheck === 'boolean' ? raw.spellcheck : defaults.spellcheck,
    copyFormat: raw.copyFormat === 'plain' ? 'plain' : defaults.copyFormat,
  };
}
