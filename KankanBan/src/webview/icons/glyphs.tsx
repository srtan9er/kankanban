import type {ReactNode} from 'react';

const glyph=(drawing:ReactNode,viewBox='0 0 24 24')=>({drawing,viewBox});

/** Static interface artwork only; document drawings and commit graphs are data. */
export const glyphs={
 chevronUp:glyph(<path d="m7 14.5 5-5 5 5" strokeLinejoin="miter"/>),
 chevronDown:glyph(<path d="m7 9.5 5 5 5-5" strokeLinejoin="miter"/>),
 add:glyph(<path d="M12 5v14M5 12h14"/>),
 trash:glyph(<path d="M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7"/>),
 close:glyph(<path d="m6 6 8 8m0-8-8 8"/>,'0 0 20 20'),
 minimize:glyph(<path d="M5 10h10"/>,'0 0 20 20'),
 pencil:glyph(<path d="M4 13 13 4l3 3-9 9-4 1zM11 6l3 3"/>,'0 0 20 20'),
 eraser:glyph(<path d="m4 12 7-8 6 5-7 8H7zM8 8l6 5M10 17h7"/>,'0 0 20 20'),
 image:glyph(<><rect x="2" y="3" width="16" height="14" rx="1"/><circle cx="6.5" cy="7.5" r="1.5"/><path d="m3 15 5-5 3 3 2-2 4 4"/></>,'0 0 20 20'),
 table:glyph(<><rect x="2" y="2" width="16" height="16" rx="1"/><path d="M2 8h16M8 2v16"/></>,'0 0 20 20'),
 source:glyph(<path d="m6 5-4 5 4 5m8-10 4 5-4 5M12 3 8 17"/>,'0 0 20 20'),
 text:glyph(<path d="M3 5h14M3 10h11M3 15h14"/>,'0 0 20 20'),
 mergeCells:glyph(<><rect x="3" y="5" width="18" height="14"/><path d="M8 12h8m-3-3 3 3-3 3"/></>),
 splitCells:glyph(<><rect x="3" y="5" width="18" height="14"/><path d="M12 5v14M3 12h18"/></>),
 addRow:glyph(<><rect x="3" y="3" width="18" height="11"/><path d="M12 17v6m-3-3h6M3 8h18"/></>),
 addColumn:glyph(<><rect x="3" y="3" width="11" height="18"/><path d="M20 9v6m-3-3h6M8 3v18"/></>),
 layoutInline:glyph(<><path d="M3 5h18M3 15h5m8 0h5"/><rect x="9" y="10" width="6" height="9"/></>),
 layoutFloat:glyph(<><rect x="3" y="4" width="8" height="10"/><path d="M15 4h6m-6 5h6m-6 5h6M3 20h18"/></>),
 layoutOverlay:glyph(<><path d="M3 4h18M3 9h18M3 15h18M3 20h18"/><rect x="8" y="7" width="9" height="10" fill="var(--surface)"/></>),
 layoutUnderlay:glyph(<><rect x="8" y="7" width="9" height="10"/><path d="M3 4h18M3 9h18M3 15h18M3 20h18"/></>),
 layerUp:glyph(<><path d="m3 12 9 5 9-5M3 17l9 5 9-5M3 7l9 5 9-5-9-5z"/><path d="M12 9V3m-3 3 3-3 3 3" fill="var(--surface)"/></>),
 layerDown:glyph(<><path d="m3 12 9 5 9-5M3 17l9 5 9-5M3 7l9 5 9-5-9-5z"/><path d="M12 3v6m-3-3 3 3 3-3" fill="var(--surface)"/></>),
 gitRepo:glyph(<path d="M4 3h13v16H4z M7 3v16 M10 7h4 M10 11h4"/>,'0 0 22 22'),
 gitBranch:glyph(<><path d="M6 6v9 M6 10c8 0 10-1 10-4"/><circle cx="6" cy="4" r="2"/><circle cx="16" cy="4" r="2"/><circle cx="6" cy="17" r="2"/></>,'0 0 22 22'),
 gitSync:glyph(<path d="M4 8a7 7 0 0 1 13-2l2 2 M19 3v5h-5 M18 14a7 7 0 0 1-13 2l-2-2 M3 19v-5h5"/>,'0 0 22 22'),
 refresh:glyph(<path d="M18 8a7 7 0 1 0 0 7 M18 3v5h-5"/>,'0 0 22 22'),
 more:glyph(<><circle cx="5" cy="11" r=".8" fill="currentColor"/><circle cx="11" cy="11" r=".8" fill="currentColor"/><circle cx="17" cy="11" r=".8" fill="currentColor"/></>,'0 0 22 22'),
 gitGraph:glyph(<><path d="M5 4v14 M5 8c8 0 11 3 11 10"/><circle cx="5" cy="4" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="16" cy="18" r="2"/></>,'0 0 22 22'),
 file:glyph(<path d="M5 3h8l4 4v12H5z M13 3v5h4 M8 12h6 M8 15h5"/>,'0 0 22 22'),
 compare:glyph(<path d="M7 3v15 M3 7l4-4 4 4 M15 19V4 M11 15l4 4 4-4"/>,'0 0 22 22'),
} as const;
export type IconName=keyof typeof glyphs;
