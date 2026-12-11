import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The look lives in app/globals.css as tokens, so every page follows it without being edited. These checks read that file:
 * text stays readable in both themes, the dark theme is the same however it was chosen, and paper is always light.
 */
const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

type Rule = { media: string; selector: string; tokens: Record<string, string> };
/** Every rule that sets tokens, with the @media it sits in. */
const rules: Rule[] = (() => {
    const out: Rule[] = [], open: string[] = [];
    let from = 0;
    for (let i = 0; i < css.length; i++) {
        if (css[i] === '{') { open.push(css.slice(from, i).split(';').pop()!.trim().replace(/\s+/g, ' ')); from = i + 1; }
        if (css[i] !== '}') continue;
        const tokens = Object.fromEntries([...css.slice(from, i).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
        const selector = open.pop()!;
        if (Object.keys(tokens).length && selector.startsWith(':root')) out.push({ media: open.join(' '), selector, tokens });
        from = i + 1;
    }
    return out;
})();
const merged = (pick: (r: Rule) => boolean) => Object.assign({}, ...rules.filter(pick).map(r => r.tokens)) as Record<string, string>;
const light = merged(r => r.selector === ':root' && !r.media);
const byDevice = merged(r => r.selector === ':root:not([data-theme="light"])' && r.media.includes('prefers-color-scheme: dark'));
const bySwitch = merged(r => r.selector === ':root[data-theme="dark"]');
const THEMES = { light, dark: { ...light, ...bySwitch } };

const value = (theme: Record<string, string>, name: string): string => {
    const v = theme[name]; if (!v) throw new Error(`${name} is not set`);
    const alias = /^var\((--[\w-]+)\)$/.exec(v); return alias ? value(theme, alias[1]) : v;
};
const luminance = (hex: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`${hex} is not a plain colour`);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/**
 * How far apart two colours look: distance in OKLab, times 100. With `vision`, as someone with that colour blindness sees
 * them (Machado, Oliveira and Fernandes 2009, full severity).
 */
const SEEN = {
    everyone: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    'red-blind people': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    'green-blind people': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const oklab = (hex: string, vision: keyof typeof SEEN) => {
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = SEEN[vision].map(row => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const apart = (a: string, b: string, vision: keyof typeof SEEN) => { const [x, y] = [oklab(a, vision), oklab(b, vision)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

const PAPER = ['--canvas', '--surface', '--surface-subtle', '--surface-sunken'];
/** Text and what it is written on. WCAG AA: 4.5 to 1. */
const TEXT: [string, string[]][] = [
    ['--ink', PAPER], ['--muted', PAPER], ['--muted-strong', PAPER], ['--routine', PAPER],
    ['--brand', ['--canvas', '--surface', '--surface-subtle', '--brand-soft']], ['--brand-ink', [...PAPER, '--brand-soft']],
    ['--good-ink', [...PAPER, '--good-soft']], ['--warn-ink', [...PAPER, '--warn-soft']], ['--bad-ink', [...PAPER, '--bad-soft']],
    ['--good', ['--surface']], ['--warn', ['--surface', '--warn-soft']], ['--bad', ['--surface', '--bad-soft']], ['--tick', PAPER],
    ['--on-solid', ['--attention', '--caution', '--brand-solid', '--brand-solid-hover']], ['--on-tag', ['--tag']], ['--tag-muted', ['--tag']],
    ['--band-ink', ['--band']], ['--band-muted', ['--band']], ['--rail-ink', ['--rail']], ['--rail-muted', ['--rail']], ['--rail-good', ['--rail']],
];
const THREADS = [1, 2, 3, 4, 5, 6].map(n => `--thread-${n}`);

describe.each(Object.entries(THEMES))('the %s theme', (_, theme) => {
    it.each(TEXT.flatMap(([ink, grounds]) => grounds.map(ground => [ink, ground])))('%s is readable on %s', (ink, ground) => {
        expect(contrast(value(theme, ink), value(theme, ground))).toBeGreaterThanOrEqual(4.5);
    });
    it('has six thread colours that stand out on the page and on a card', () => {
        for (const thread of THREADS) for (const ground of ['--canvas', '--surface']) expect(contrast(value(theme, thread), value(theme, ground)), `${thread} on ${ground}`).toBeGreaterThanOrEqual(3);
        expect(new Set(THREADS.map(t => value(theme, t))).size).toBe(6);
    });
    // In the cloth any two threads can touch, so every pair counts, not only neighbours in the list.
    it.each([['everyone', 15], ['red-blind people', 8], ['green-blind people', 8]] as const)('has six threads that %s can tell apart', (vision, least) => {
        const close = THREADS.flatMap((a, i) => THREADS.slice(i + 1).map(b => ({ pair: `${a} and ${b}`, apart: apart(value(theme, a), value(theme, b), vision) }))).filter(x => x.apart < least);
        expect(close).toEqual([]);
    });
    it('draws money in and money out in two of the thread colours', () => {
        const threads = THREADS.map(t => value(theme, t));
        expect(threads).toContain(value(theme, '--chart-in'));
        expect(threads).toContain(value(theme, '--chart-out'));
        expect(value(theme, '--chart-in')).not.toBe(value(theme, '--chart-out'));
    });
});

/**
 * Material Design 3 (m3.material.io, colour roles and dark theme): the page and every surface on it are neutral greys from
 * the neutral tonal palette, with only a trace of the brand hue, never a coloured ground like navy. In dark, a surface that
 * sits higher is lighter instead of casting a shadow, and the accent is the light tone 80, not a saturated mid tone.
 * Chroma here is OKLCH chroma; Material's neutral palette stays under 0.02.
 */
const chroma = (hex: string) => { const [, a, b] = oklab(hex, 'everyone'); return Math.hypot(a, b); };
const lightness = (hex: string) => oklab(hex, 'everyone')[0];
const GROUNDS = [...PAPER, '--border', '--border-strong', '--rail', '--band', '--tag', '--chart-grid'];
const OLD_PAGE_GROUNDS = ['--color-slate-50', '--color-slate-100', '--color-slate-200', '--color-slate-300'];

describe.each(Object.entries(THEMES))('Material colour in the %s theme', (name, theme) => {
    it.each(GROUNDS)('%s is a neutral grey', ground => {
        expect(chroma(value(theme, ground))).toBeLessThan(0.02);
    });
    if (name === 'dark') {
        it.each(OLD_PAGE_GROUNDS)('older pages get a neutral grey for %s too', ground => {
            expect(chroma(value(theme, ground))).toBeLessThan(0.02);
        });
        it('lifts a surface by making it lighter: page, card, raised, sunken', () => {
            const steps = ['--canvas', '--surface', '--surface-subtle', '--surface-sunken'].map(t => lightness(value(theme, t)));
            for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
        });
        it.each(['--brand', '--brand-ink', '--ink'])('%s is a light tone that reads at 7 to 1 on the page', ink => {
            expect(contrast(value(theme, ink), value(theme, '--canvas'))).toBeGreaterThanOrEqual(7);
        });
    }
});

describe('choosing a theme', () => {
    it('gives the same dark theme whether the device or the switch chose it', () => {
        expect(Object.keys(bySwitch).length).toBeGreaterThan(40);
        expect(byDevice).toEqual(bySwitch);
    });
    it('never prints the dark theme: paper gets every light colour, not a list of some of them', () => {
        for (const r of rules.filter(x => x.selector !== ':root' && Object.keys(x.tokens).length > 5)) expect(r.media, r.selector).toContain('screen');
    });
    it.each([['app/layout.tsx', '--canvas'], ['components/workspace/auth-viewport.ts', '--rail']])('keeps the phone status bar of %s the colour of what is below it', (file, ground) => {
        const source = readFileSync(file, 'utf8'), bar = (scheme: string) => new RegExp(`prefers-color-scheme: ${scheme}\\)['"], color: ['"](#[0-9a-f]{6})['"]`).exec(source)?.[1];
        expect(bar('light')).toBe(value(THEMES.light, ground));
        expect(bar('dark')).toBe(value(THEMES.dark, ground));
    });
});
