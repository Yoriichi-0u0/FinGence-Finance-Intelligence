import type { Viewport } from 'next';
import type { Place } from './index';

/**
 * The colour of a phone's status bar on each place's pages: the same as the top bar under it, which is dyed in the colour of
 * the place (--place-… in app/globals.css; tests/design/look.test.ts keeps the two the same). `none` is every other page.
 */
type Dyed = Place['id'] | 'none';
const COLOR: Record<Dyed, [light: string, dark: string]> = {
    today: ['#2b34c4', '#2b34c4'], documents: ['#04585c', '#04585c'], books: ['#7900a7', '#7900a7'],
    outlook: ['#960157', '#960157'], reports: ['#2c2c35', '#3d3d49'], none: ['#111116', '#202026'],
};
export const PLACE_IDS = Object.keys(COLOR) as Dyed[];
export const placeViewport = (id: Dyed): Viewport => ({
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: COLOR[id][0] },
        { media: '(prefers-color-scheme: dark)', color: COLOR[id][1] },
    ],
});

/** The public page (/welcome) has no top bar: it opens on the canvas, so its status bar is the canvas (--canvas). */
export const plainViewport: Viewport = {
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#ffffff' },
        { media: '(prefers-color-scheme: dark)', color: '#0b0b0f' },
    ],
};
