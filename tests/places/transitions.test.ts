import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { direction } from '../../lib/places';

/**
 * Moving between places slides the page the way the places are laid out: further along the bar slides left, back slides
 * right. The bar, the phone tabs and Fin stay still, and nothing slides for people who ask for less motion
 * (Chrome's Modern Web Guidance, directional navigation transitions; Next's view transition guide).
 */
const strip = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip('app/globals.css');

describe('which way a move between places goes', () => {
    it('goes forward along the bar and the tabs, and back the other way', () => {
        expect(direction('/', '/data')).toBe('nav-forward');
        expect(direction('/reports', '/')).toBe('nav-back');
        expect(direction('/reconciliation', '/transactions')).toBe('nav-forward');
        expect(direction('/anomalies', '/forecasting')).toBe('nav-back');
        expect(direction('/history', '/reports')).toBe('nav-back');
        expect(direction('/data/c1', '/reconciliation')).toBe('nav-forward');
    });
    it('has no direction for the page one is on, or from a page outside the places', () => {
        expect(direction('/data', '/data')).toBeUndefined();
        expect(direction('/team', '/data')).toBeUndefined();
        expect(direction('/', '/team')).toBeUndefined();
    });
});

describe('the slide', () => {
    it('is asked for by every link in the bar, the phone tabs and the tabs inside a place', () => {
        expect(readFileSync('components/places.tsx', 'utf8').match(/transitionTypes=\{/g)).toHaveLength(3);
    });
    it('wraps each page, by its address, so the old page leaves and the new one enters', () => {
        const shell = readFileSync('components/app-shell.tsx', 'utf8');
        expect(shell).toMatch(/<Turn key=\{pathname\}/);
        expect(shell).toMatch(/'nav-forward': 'nav-forward'/);
        expect(shell).toMatch(/default="none"/);
    });
    it('moves a short way with a fade, in a third of a second or so, easing rather than at a constant speed', () => {
        for (const kind of ['nav-forward', 'nav-back']) for (const side of ['old', 'new']) {
            const rule = new RegExp(`::view-transition-${side}\\(\\.${kind}\\)\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
            expect(rule, `${side} ${kind}`).toMatch(/vt-slide/);
            const ms = [...rule.matchAll(/(\d+)ms/g)].map(m => +m[1]);
            expect(Math.max(...ms)).toBeGreaterThanOrEqual(200); expect(Math.max(...ms)).toBeLessThanOrEqual(600);
            expect(rule).not.toMatch(/\blinear\b/);
        }
        expect(css).toMatch(/@keyframes vt-slide\s*\{\s*from\s*\{\s*translate:/);
    });
    it('never leaves the dyed band white between two places: the new page shows before the old one is gone', () => {
        for (const kind of ['nav-forward', 'nav-back']) {
            const rule = (side: string) => new RegExp(`::view-transition-${side}\\(\\.${kind}\\)\\s*\\{([^}]*)\\}`).exec(css)![1];
            const gone = Number(/(\d+)ms ease-in both vt-fade/.exec(rule('old'))![1]), starts = Number(/ease-out (\d+)ms both vt-fade/.exec(rule('new'))![1]);
            expect(starts).toBeLessThan(gone / 2);
        }
    });
    it('keeps the bar, the phone tabs and Fin still above the moving page', () => {
        for (const name of ['site-header', 'phone-tabs', 'fin-panel']) expect(css).toMatch(new RegExp(`::view-transition-group\\(${name}\\)[^{]*\\{[^}]*animation:\\s*none`));
    });
    it('lets clicks through while it runs, and does not move at all for people who ask for less motion', () => {
        expect(css).toMatch(/::view-transition\s*\{\s*pointer-events:\s*none/);
        const reduce = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*::view-transition-group\(\*\)[\s\S]*?animation:\s*none/.exec(css);
        expect(reduce).toBeTruthy();
        const slides = css.indexOf('::view-transition-old(.nav-forward)'), optIn = css.lastIndexOf('@media (prefers-reduced-motion: no-preference)', slides);
        expect(optIn).toBeGreaterThan(-1);
    });
});
