/** Stable, small entry point for compiled-in extensions. UI helpers live in ./ui.tsx. */
export {defineExtension} from './definition.ts';
export {EXTENSION_API_VERSION} from './contracts.ts';
export type {ExtensionDefinition,ExtensionService,ExtensionContext,ExtensionViewProps,ExtensionState,ExtensionCards,ExtensionEnvironment} from './contracts.ts';
export {uiText} from '../i18n/text.ts';
