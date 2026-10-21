import {createContext} from 'react';

/** Undefined keeps standalone surfaces floating; null waits for a window's slot. */
export const WindowBodyToolbarTarget=createContext<HTMLElement|null|undefined>(undefined);
