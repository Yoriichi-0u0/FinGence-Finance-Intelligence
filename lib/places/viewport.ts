import type { Viewport } from 'next';

/** The colour of a phone's status bar: the black of the top bar under it, on every page and in both themes (--rail in app/globals.css; tests/design/look.test.ts keeps the two the same). */
export const BAR = '#0a0a12';
export const barViewport: Viewport = { themeColor: BAR };
