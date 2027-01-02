import { readdirSync, readFileSync } from 'node:fs';
import type { Viewport } from 'next';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LineChart } from '../../components/charts';
import { Callout, Stat } from '../../components/demo/shared';
import { LOOK } from '../../components/woven/cloth';
import { authViewport } from '../../components/workspace/auth-viewport';
import { placeOf, PLACES } from '../../lib/places';
import { PLACE_IDS, placeViewport, plainViewport } from '../../lib/places/viewport';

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
        if (Object.keys(tokens).length && /^(:root|\.|\[data-place)/.test(selector)) out.push({ media: open.join(' '), selector, tokens });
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

/** `top` at an opacity over `ground`, as the screen mixes them. */
const over = (top: string, opacity: number, ground: string) => '#' + [1, 3, 5].map(i => Math.round(parseInt(top.slice(i, i + 2), 16) * opacity + parseInt(ground.slice(i, i + 2), 16) * (1 - opacity)).toString(16).padStart(2, '0')).join('');

const PAPER = ['--canvas', '--surface', '--surface-subtle', '--surface-sunken'];
/** What most of a page is written in. WCAG AAA: 7 to 1. */
const BODY = ['--ink', '--muted', '--muted-strong', '--routine', '--in-ink'];
/** All other text and what it is written on. WCAG AA: 4.5 to 1. */
const TEXT: [string, string[]][] = [
    ['--brand', ['--canvas', '--surface', '--surface-subtle', '--brand-soft']], ['--brand-ink', [...PAPER, '--brand-soft']],
    ['--good-ink', [...PAPER, '--good-soft']], ['--warn-ink', [...PAPER, '--warn-soft']], ['--bad-ink', [...PAPER, '--bad-soft']],
    ['--good', ['--surface']], ['--warn', ['--surface', '--warn-soft']], ['--bad', ['--surface', '--bad-soft']], ['--tick', PAPER],
    ['--on-solid', ['--attention', '--brand-solid', '--brand-solid-hover']], ['--on-brand', ['--brand-solid', '--brand-solid-hover']], ['--on-need', ['--need']], ['--on-good', ['--good']], ['--on-warn', ['--warn']],
    ['--ink', ['--press', '--press-hover']],
    ['--band-ink', ['--band']], ['--band-muted', ['--band']], ['--rail-ink', ['--rail']], ['--rail-muted', ['--rail']], ['--rail-good', ['--rail']],
];
const THREADS = [1, 2, 3, 4, 5, 6].map(n => `--thread-${n}`);

/** The edges and fills that say "this can be pressed" or "look here". WCAG 1.4.11: 3 to 1 against what they sit on. */
const CONTROLS: [string, string[]][] = [
    ['--border-strong', PAPER], ['--press-line', ['--canvas', '--surface', '--surface-subtle']], ['--brand', ['--canvas', '--surface', '--surface-subtle']],
    ['--brand-solid', ['--canvas', '--surface']], ['--attention', ['--canvas', '--surface']], ['--chart-in', ['--canvas', '--surface']], ['--chart-out', ['--canvas', '--surface']], ['--chart-net', ['--canvas', '--surface']],
];

describe.each(Object.entries(THEMES))('the %s theme', (_, theme) => {
    it.each(BODY.flatMap(ink => PAPER.map(ground => [ink, ground])))('%s reads easily on %s', (ink, ground) => {
        expect(contrast(value(theme, ink), value(theme, ground))).toBeGreaterThanOrEqual(7);
    });
    it.each(CONTROLS.flatMap(([mark, grounds]) => grounds.map(ground => [mark, ground])))('%s can be seen on %s', (mark, ground) => {
        expect(contrast(value(theme, mark), value(theme, ground))).toBeGreaterThanOrEqual(3);
    });
    // The owner, 30 December 2026: "Background color and section shouldn't be the same color." So the tone says where a section is, and no edge has to.
    it('has three grounds that anybody can tell apart without a line: the page, a section on it, and a part inside a section', () => {
        const [page, section, part] = ['--canvas', '--tone-section', '--tone-part'].map(t => value(theme, t));
        for (const vision of Object.keys(SEEN) as (keyof typeof SEEN)[]) { expect(apart(page, section, vision), `page and section, ${vision}`).toBeGreaterThanOrEqual(8); expect(apart(section, part, vision), `section and part, ${vision}`).toBeGreaterThanOrEqual(4); expect(apart(page, part, vision), `page and part, ${vision}`).toBeGreaterThanOrEqual(4); }
        expect(contrast(page, section)).toBeGreaterThanOrEqual(1.25); expect(contrast(section, part)).toBeGreaterThanOrEqual(1.12);
        expect(value(theme, '--surface')).toBe(section); expect(value(theme, '--surface-subtle')).toBe(part);
    });
    it('keeps the lines inside a section quieter than the edge of a button', () => {
        expect(contrast(value(theme, '--border'), value(theme, '--surface'))).toBeGreaterThanOrEqual(1.4);
        expect(contrast(value(theme, '--border'), value(theme, '--surface'))).toBeLessThan(contrast(value(theme, '--border-strong'), value(theme, '--surface')) / 2);
    });
    // Yellow is for what needs a person and nothing else, so a caution has to be another colour at a glance.
    it('keeps every other colour away from the yellow of what needs a person', () => {
        const hue = (hex: string) => { const [, a, b] = oklab(hex, 'everyone'); return (Math.atan2(b, a) * 180 / Math.PI + 360) % 360; }, need = hue(value(theme, '--need'));
        for (const t of ['--warn', '--warn-soft', '--warn-ink', '--warn-line', '--good', '--good-soft', '--bad', '--bad-soft', ...THREADS]) if (chroma(value(theme, t)) > 0.02) expect(Math.abs(hue(value(theme, t)) - need), t).toBeGreaterThanOrEqual(20);
    });
    // Yellow alone is lost on white, so what needs a person has a dark edge around the yellow: one of the two always shows.
    it('shows what needs a person on every ground', () => {
        for (const ground of [...PAPER, '--loom']) expect(Math.max(...['--need', '--on-need'].map(t => contrast(value(theme, t), value(theme, ground)))), ground).toBeGreaterThanOrEqual(3);
    });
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
 * the neutral tonal palette, with only a trace of the brand hue. Colour is kept for what means something: the band of the
 * place one is in, the threads, a state, and the yellow of what needs a person. In dark, a surface that
 * sits higher is lighter instead of casting a shadow, and the accent is the light tone 80, not a saturated mid tone.
 * Chroma here is OKLCH chroma; Material's neutral palette stays under 0.02.
 */
const chroma = (hex: string) => { const [, a, b] = oklab(hex, 'everyone'); return Math.hypot(a, b); };
const lightness = (hex: string) => oklab(hex, 'everyone')[0];
const GROUNDS = [...PAPER, '--border', '--border-strong', '--rail', '--band', '--loom', '--chart-grid'];
const OLD_PAGE_GROUNDS = ['--color-slate-50', '--color-slate-100', '--color-slate-200', '--color-slate-300'];

/** What a screen adds to both themes: the heavy line, square corners and heavy headings. */
const onScreen = merged(r => r.selector === ':root' && r.media === '@media screen');
/** The declarations of a class as a screen of any size draws it. */
const drawn = (name: string) => [...css.matchAll(new RegExp(`\\.${name}(?::[\\w-]+(?:\\([^)]*\\))?)*\\s*\\{([^}]*)\\}`, 'g'))].map(m => m[1]).join(' ');
describe('the ink look', () => {
    it.each(Object.entries(THEMES))('draws a line and a shadow that can be seen in the %s theme, on the page, on a section and on the band', (_, theme) => {
        // The shadow leads. In the dark the line around a section is quieter, or every outline is as loud as what is inside it.
        for (const ground of ['--canvas', '--surface']) { expect(contrast(value(theme, '--hard'), value(theme, ground)), ground).toBeGreaterThanOrEqual(7); expect(contrast(value(theme, '--line'), value(theme, ground)), ground).toBeGreaterThanOrEqual(4.5); }
        // On the dye the black shadow lies beside a yellow or a white box, which stands out by itself.
        for (const place of PLACE_IDS) { expect(contrast(value(theme, '--need'), value(theme, `--place-${place}`)), place).toBeGreaterThanOrEqual(4.5); expect(contrast(value(theme, '--dye-line'), value(theme, `--place-${place}`)), place).toBeGreaterThanOrEqual(1.8); }
    });
    // Shadows on everything, and none of them leads: this style likes that, and the owner wants the eye to go to what needs help.
    it('casts a hard shadow only from what needs a person, from work that is ready for one, and from what can be pressed', () => {
        const casting = [...css.matchAll(/([^{}]+)\{[^{}]*box-shadow:[^;}]*var\(--cast\)/g)].map(m => m[1].trim()); expect(casting.sort()).toEqual(['.act', '.need-box', '.press', '.press-solid']);
        // A rule outside the layers would beat the shadow of what needs a person, whatever it says: a yellow panel on Documents once lost it that way.
        const outside = css.replace(/@layer [\w, ]+\{(?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*\}/g, ''); expect([...outside.matchAll(/([^{}]+)\{[^{}]*box-shadow:(?! none)/g)].map(m => m[1].trim()).filter(s => /^\.[\w-]+$/.test(s))).toEqual(['.paper-flow-paper']); // a drawn sheet of paper, never on a section
        for (const name of ['act', 'need-box', 'press']) expect(drawn(name), name).toMatch(/box-shadow: (\d+px|var\(--need-off, 5px\)) \1 0 var\(--cast\)/); expect(drawn('card')).not.toContain('box-shadow');
        const files = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')); expect(files.filter(f => /className=\{act \? 'act'|["'` ]act rounded/.test(readFileSync(`components/${f}`, 'utf8'))).sort()).toEqual(['demo/today.tsx', 'workspace/account-menu.tsx']);
    });
    it('keeps a gap between a solid button and its shadow, which are the same colour', () => {
        expect(drawn('press-solid')).toContain('2px 2px 0 var(--here), 5px 5px 0 var(--cast)');
        // Any other button filled with the ink itself would need it as well.
        const solid = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')).flatMap(f => [...readFileSync(`components/${f}`, 'utf8').matchAll(/["'`]press ([^"'`]*bg-\[var\(--(?:ink|on-need)\)\][^"'`]*)/g)].map(m => `${f}: ${m[1]}`));
        expect(solid.length).toBeGreaterThan(0); for (const s of solid) expect(s).toContain('press-solid');
    });
    it('makes every corner square on a screen, from one place, and leaves paper as it was', () => {
        for (const size of ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl']) { expect(onScreen[`--radius-${size}`], size).toBe('0px'); expect(light[`--radius-${size}`], size).toBeUndefined(); }
        expect(light['--heavy']).toBe('600'); expect(light['--bold']).toBe('600'); expect(Number(onScreen['--heavy'])).toBeGreaterThan(Number(onScreen['--bold']));
        const files = ['components', 'app'].flatMap(d => readdirSync(d, { recursive: true, encoding: 'utf8' }).map(f => `${d}/${f}`)).filter(f => f.endsWith('.tsx') && !f.includes('/poc-'));
        expect(files.filter(f => /(?<![\w-])rounded-\[/.test(readFileSync(f, 'utf8'))), 'a corner of its own').toEqual([]);
        // Round: Fin's face, the halo of what is busy, and the ring over the drawing on the public page.
        expect(files.filter(f => /(?<![\w-])rounded-full/.test(readFileSync(f, 'utf8'))).sort()).toEqual(['components/fin/mascot.tsx', 'components/fin/run-trace.tsx', 'components/showcase/welcome.tsx', 'components/waiting.tsx']);
    });
    it('moves a pressed button onto its shadow only for people who have not asked for less motion', () => {
        const rules = [...css.matchAll(/\.press:active[^{]*\{([^}]*)\}/g)].map(m => ({ does: m[1], media: css.slice(css.lastIndexOf('@media', m.index), m.index) })); expect(rules).toHaveLength(2);
        expect(rules[0].does.trim()).toBe('filter: brightness(0.88);'); expect(rules[1].media).toContain('prefers-reduced-motion: no-preference'); expect(rules[1].does).toMatch(/translate: 3px 3px;\s*box-shadow: none/);
    });
    // A closed section cuts off what lies outside its line, so a ring around the line was never seen there.
    it('shows the keyboard ring inside a line that opens a section, and inside the rows of a long list', () => { expect(css.replace(/\s+/g, ' ')).toMatch(/summary:focus-visible, \.defer-block :focus-visible, \.defer-row :focus-visible, \.defer-row:focus-visible \{ outline-offset: -4px; \}/); });
    it('gives the buttons of the app that class, so none has a line or a shadow of its own', () => {
        const shared = readFileSync('components/demo/shared.tsx', 'utf8'); for (const name of ['button', 'primaryButton', 'nextButton', 'needButton']) expect(shared, name).toMatch(new RegExp(`export const ${name} = 'press `));
    });
    it('gives every card of Fin a tile, in the one colour that is Fin\'s', () => {
        for (const card of ['asking', 'month-end', 'review', 'watching']) expect(readFileSync(`components/fin/${card}.tsx`, 'utf8'), card).toMatch(/<h2 id=\{heading\}[^>]*><SignTile name="[a-z]+" fin \/>/);
        // Fin's colour stands for Fin only.
        expect(readFileSync('components/signs.tsx', 'utf8')).toContain("fin ? 'fin' : TILE[name]"); expect(readFileSync('components/signs.tsx', 'utf8')).not.toMatch(/: 'fin'[,\s]/);
    });
    it('lays nothing of the Inbox straight on the page: the newest morning, the colleagues and the notifications have a section', () => {
        const inbox = readFileSync('components/inbox/inbox.tsx', 'utf8'), colleagues = readFileSync('components/comments/colleague.tsx', 'utf8'), invite = readFileSync('components/notify/invite.tsx', 'utf8');
        expect(inbox).toMatch(/<section aria-labelledby=\{newestIs\} data-morning=\{newest\.status\} className="card /); expect(colleagues).toMatch(/data-colleagues="" className=\{`card /); expect(invite).toMatch(/data-notices-invite className="card /);
    });
    it('puts signs on flat tiles that are never yellow or near it, dark lines on them always showing', () => {
        const tiles = Object.keys(light).filter(t => t.startsWith('--tile-')); expect(tiles).toHaveLength(7); expect(new Set(tiles.map(t => value(light, t))).size).toBe(7);
        const hue = (hex: string) => { const [, a, b] = oklab(hex, 'everyone'); return (Math.atan2(b, a) * 180 / Math.PI + 360) % 360; };
        for (const theme of Object.values(THEMES)) for (const t of tiles) { expect(contrast(value(theme, '--sign-line'), value(theme, t)), t).toBeGreaterThanOrEqual(4.5); if (chroma(value(theme, t)) > 0.02) expect(Math.abs(hue(value(theme, t)) - hue(value(theme, '--need'))), t).toBeGreaterThanOrEqual(40); }
    });
});

describe.each(Object.entries(THEMES))('Material colour in the %s theme', (name, theme) => {
    it.each(GROUNDS)('%s is a neutral grey', ground => {
        expect(chroma(value(theme, ground))).toBeLessThan(0.02);
    });
    if (name === 'dark') {
        it.each(OLD_PAGE_GROUNDS)('older pages get a neutral grey for %s too', ground => {
            expect(chroma(value(theme, ground))).toBeLessThan(0.02);
        });
        it('lifts a surface by making it lighter: page, section, part, and what lies in a part', () => {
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
    it.each([['light', THEMES.light], ['dark', THEMES.dark]] as const)('keeps the phone status bar the colour of what is below it in the %s theme', (scheme, theme) => {
        const bar = (v: Viewport) => (v.themeColor as { media: string; color: string }[]).find(c => c.media.includes(scheme))!.color;
        expect(bar(authViewport)).toBe(value(theme, '--rail'));
        for (const place of PLACE_IDS) expect(bar(placeViewport(place)), place).toBe(value(theme, `--place-${place}`));
    });
    // The public page has no top bar: it opens on its band, so the status bar over it is the colour of that.
    it('keeps the phone status bar of the public page the colour of its band', () => {
        const page = readFileSync('app/welcome/page.tsx', 'utf8');
        expect(page).toContain('export const viewport = plainViewport;');
        const bars = plainViewport.themeColor as { media: string; color: string }[];
        for (const [scheme, theme] of Object.entries(THEMES)) expect(bars.find(c => c.media.includes(scheme))!.color, scheme).toBe(value(theme, '--place-today'));
        expect(readFileSync('components/showcase/welcome.tsx', 'utf8')).toContain('data-place="today"');
    });
    // The top bar is dyed in the colour of the place, so each page says which place it is in: also a page below another one
    // (/data/c1), which the menu does not list. A page outside the places must not claim one.
    const pages = readdirSync('app', { recursive: true, encoding: 'utf8' }).map(file => file.replaceAll('\\', '/')).filter(file => /(^|\/)page\.tsx$/.test(file)).map((file): [href: string, file: string] => [`/${file.replace(/\/?page\.tsx$/, '')}`, `app/${file}`]);
    it('finds every page of the places', () => { for (const { href } of PLACES.flatMap(p => p.pages)) expect(pages.map(p => p[0])).toContain(href); });
    it.each(pages)('gives %s the status bar of its own top bar', (href, file) => {
        const source = readFileSync(file, 'utf8'), place = placeOf(href)?.id;
        // A client component cannot export a viewport, and would silently get the colour of the pages outside the places.
        expect(source).not.toMatch(/^['"]use client/);
        if (place) expect(source).toContain(`export const viewport = placeViewport('${place}');`);
        else expect(source).not.toContain('placeViewport(');
    });
});

/**
 * Dyed: each place has a colour of its own, on the top bar and the band under it. Everything on the band is written in the
 * `.dyed` scope, so a button or a badge made for a white section reads there too.
 */
const scoped = (theme: Record<string, string>, selector: string, more: Record<string, string> = {}) => ({ ...theme, ...more, ...merged(r => r.selector === selector) });
describe.each(Object.entries(THEMES))('the dyed parts in the %s theme', (_, theme) => {
    describe.each(PLACE_IDS)('on the band of %s', place => {
        const dyed = scoped(theme, '.dyed', { '--place': `var(--place-${place})` });
        it('all text reads easily', () => {
            for (const ink of ['--ink', '--muted', '--muted-strong', '--brand', '--bad-ink']) expect(contrast(value(dyed, ink), value(dyed, '--place')), ink).toBeGreaterThanOrEqual(7);
        });
        it('buttons, chips and the focus ring stand out, and their own words read', () => {
            for (const edge of ['--press-line', '--border', '--border-strong', '--brand', '--brand-solid', '--brand-soft', '--need']) expect(contrast(value(dyed, edge), value(dyed, '--place')), edge).toBeGreaterThanOrEqual(3);
            for (const [ink, fill] of [['--on-brand', '--brand-solid'], ['--on-brand', '--brand-solid-hover'], ['--brand-ink', '--brand-soft'], ['--warn-ink', '--warn-soft'], ['--on-need', '--need']]) expect(contrast(value(dyed, ink), value(dyed, fill)), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
        });
    });
    it('no two places share a colour', () => { expect(new Set(PLACE_IDS.map(p => value(theme, `--place-${p}`))).size).toBe(PLACE_IDS.length); });

    // The cloth hangs in a section like any other, so what is open is the loudest thing on the page and not the weave.
    it('threads stand out on the loom as they are drawn there', () => {
        expect(value(theme, '--loom')).toBe(value(theme, '--surface'));
        for (const look of ['strong', 'soft'] as const) for (const thread of THREADS) expect(contrast(over(value(theme, thread), LOOK[look][1], value(theme, '--loom')), value(theme, '--loom')), `${thread}, ${look}`).toBeGreaterThanOrEqual(3);
    });
    it('words read on a strip of the team calendar in every colour, and so does a missing month', () => {
        for (const thread of THREADS) expect(contrast(value(theme, '--on-thread'), value(theme, thread)), thread).toBeGreaterThanOrEqual(4.5);
        expect(contrast(value(theme, '--on-need'), value(theme, '--need'))).toBeGreaterThanOrEqual(7); expect(contrast(value(theme, '--need-edge'), value(theme, '--loom'))).toBeGreaterThanOrEqual(7);
    });
});
it('leaves the button of what needs a person off paper, where it was a black block with black words', () => {
    const signal = readFileSync('components/demo/signal.tsx', 'utf8'); expect(signal).toMatch(/className=\{`inline-flex min-h-12 [^`]* print:hidden[^`]*\$\{SOLID\[it\.level\]\.verb\}`\}/);
});
it('never writes or rules a line in the yellow of what needs a person: on a white section nobody could read it', () => {
    const files = [...['components', 'app'].flatMap(d => readdirSync(d, { recursive: true, encoding: 'utf8' }).map(f => `${d}/${f}`))].filter(f => f.endsWith('.tsx'));
    expect(files.filter(f => /\b(?:text|border|ring|outline|decoration)-\[var\(--need\)\]/.test(readFileSync(f, 'utf8')))).toEqual([]);
    const team = readFileSync('components/workspace/team-work.tsx', 'utf8');
    expect(team).toMatch(/border-dashed border-\[var\(--on-need\)\] bg-\[var\(--need\)\][^"]*text-\[var\(--on-need\)\]/); expect(team).toContain('text-[var(--on-thread)]'); expect(team).not.toContain('text-[var(--loom)]');
});
it('gives every card its tone from one rule, and what lies inside it the next one, so nobody has to choose', () => {
    const rule = /\.card \{([^}]*)\}/.exec(css)![1], inside = /\.card > \* \{([^}]*)\}/.exec(css)![1];
    expect(rule).toContain('var(--surface)'); expect(rule).toContain('var(--edge)'); expect(inside).toContain('--surface: var(--tone-part)'); expect(inside).toContain('--surface-subtle: var(--tone-deep)');
    // On a screen the edge is the heavy line of the ink look (it was transparent while the tones alone said where a card ends). Paper keeps its thin one.
    expect(light['--edge']).toBe('var(--border)'); expect(light['--edge-w']).toBe('1px'); expect(onScreen['--edge']).toBe('var(--line)'); expect(onScreen['--edge-w']).toBe('3px');
    for (const file of ['components/ui.tsx', 'components/fold.tsx', 'components/demo/shared.tsx']) expect(readFileSync(file, 'utf8'), file).toMatch(/[ "'`]card /);
});
it('takes the tone of a message, of an empty state and of the strip at the foot from the one rule, wherever they lie', () => {
    const files = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx') && !/^(poc-|obsidian)/.test(f));
    const messages = files.flatMap(f => [...readFileSync(`components/${f}`, 'utf8').matchAll(/<p role="(?:status|note)" className="mb-5 [^"]*"/g)].map(m => `${f}: ${m[0]}`)).filter(m => / rounded-/.test(m) && !/bg-\[var\(--[a-z]+-soft\)\]/.test(m)); // a tint is a ground of its own
    expect(messages.length).toBeGreaterThan(2); for (const m of messages) { expect(m).toMatch(/[ "]card[ "]/); expect(m).not.toContain('bg-[var(--surface'); }
    const shared = readFileSync('components/demo/shared.tsx', 'utf8'), blocks = [...shared.matchAll(/className="(?:card flex min-w-0|flex flex-col items-start gap-3) [^"]*rounded-2xl[^"]*"/g)].map(m => m[0]);
    expect(blocks).toHaveLength(2); for (const b of blocks) { expect(b).toMatch(/[ "]card /); expect(b).not.toContain('bg-[var(--surface'); }
});
it('puts what Fin says on the tone of a section, for it lies straight on the page or on the ground of its own column', () => {
    const fin = readFileSync('components/fin/fin.tsx', 'utf8'), bubbles = [...fin.matchAll(/className=(?:"|\{`)[^"`]*rounded-tl-md[^"`]*/g)].map(m => m[0]);
    expect(bubbles.length).toBeGreaterThan(2); for (const b of bubbles) { expect(b).toContain('bg-[var(--surface)]'); expect(b).not.toContain('--surface-subtle'); }
    const moods = /const TONE_OF_MOOD[\s\S]*?\};/.exec(fin)![0]; expect(moods).toContain('bg-[var(--surface)]'); expect(moods).not.toContain('--surface-subtle');
});
it('dyes screens only: paper and forced colours take the grounds away, and pale words and threads need them', () => {
    const scopes = rules.filter(r => r.selector === '.dyed');
    expect(scopes.length).toBeGreaterThanOrEqual(1);
    for (const r of scopes) { expect(r.media, r.selector).toContain('screen'); expect(r.media, r.selector).toContain('(forced-colors: none)'); }
});
it('keeps the lines nothing was read from dimmer than the rest, and still readable', () => {
    const dim = Number(/'text-\[var\(--muted\)\] opacity-(\d+)'/.exec(readFileSync('components/demo/document-evidence.tsx', 'utf8'))?.[1]) / 100;
    expect(dim).toBeLessThan(1);
    // The row fades as a whole, so a line number's own ground fades with it over the card.
    for (const [name, theme] of Object.entries(THEMES)) for (const ground of ['--surface', '--surface-subtle'])
        expect(contrast(over(value(theme, '--muted'), dim, value(theme, '--surface')), over(value(theme, ground), dim, value(theme, '--surface'))), `${name}, ${ground}`).toBeGreaterThanOrEqual(4.5);
});
it('tells a figure that needs a look from one that is a problem by shape and by word, not only by colour', () => {
    const shape = (html: string) => /lucide-[a-z-]*alert/.exec(html)?.[0], stat = (tone?: 'warn' | 'bad') => renderToStaticMarkup(createElement(Stat, { label: 'Failed', value: '3', tone }));
    expect(shape(stat('warn'))).toBeDefined(); expect(shape(stat('bad'))).toBeDefined(); expect(shape(stat())).toBeUndefined();
    expect(shape(stat('warn'))).not.toBe(shape(stat('bad')));
    // The same two shapes as the notes on the page.
    for (const tone of ['warn', 'bad'] as const) expect(shape(stat(tone)), tone).toBe(shape(renderToStaticMarkup(createElement(Callout, { tone }))));
    expect(stat('warn')).toContain('<span class="sr-only">Needs a look</span>'); expect(stat('bad')).toContain('<span class="sr-only">Problem</span>');
});
it('draws what is planned in another colour than what has happened, in the forecast', () => {
    const source = readFileSync('components/demo/forecasting.tsx', 'utf8'), colour = (label: string) => new RegExp(`${label}[^}]*?color: '([^']+)'`).exec(source)?.[1];
    expect(colour('Month-end balance')).toBe('var(--brand)'); expect(colour("label: 'Planned'")).toBe('var(--chart-net)');
    for (const theme of Object.values(THEMES)) expect(apart(value(theme, '--brand'), value(theme, '--chart-net'), 'everyone')).toBeGreaterThanOrEqual(15);
});
it('draws the edges of a range finer than the line they surround, and its legend with the same strokes', () => {
    expect(readFileSync('components/demo/forecasting.tsx', 'utf8').match(/label: 'Likely (?:high|low)'[^}]*fine: true/g)).toHaveLength(2);
    const values = [1000, 2000], html = renderToStaticMarkup(createElement(LineChart, { ariaLabel: 'A chart', labels: ['a', 'b'], series: [{ label: 'Past', color: 'red', values }, { label: 'Planned', color: 'blue', values, dashed: true }, { label: 'Edge', color: 'gray', values, dashed: true, fine: true }] }));
    const [chart, legend] = html.split('</svg><div'), strokes = (part: string, tag: string, colour: string) => { const line = new RegExp(`<${tag} [^>]*stroke="${colour}"[^>]*>`).exec(part)![0]; return [/stroke-width="([^"]+)"/.exec(line)?.[1], /stroke-dasharray="([^"]+)"/.exec(line)?.[1]]; };
    for (const colour of ['red', 'blue', 'gray']) expect(strokes(legend, 'line', colour), colour).toEqual(strokes(chart, 'path', colour));
    expect(Number(strokes(chart, 'path', 'gray')[0])).toBeLessThan(Number(strokes(chart, 'path', 'blue')[0]));
    expect(chart).toMatch(/<circle[^>]*stroke="blue"/); expect(chart).not.toMatch(/<circle[^>]*stroke="gray"/);
});
it('rings the dots of a chart\'s note, whose ground can be as dark as a line', () => {
    expect(readFileSync('components/charts.tsx', 'utf8')).toMatch(/<circle cx=\{tooltipX \+ 14\}[^>]*stroke="var\(--rail-ink\)"/);
});
it('draws its own dropdowns, because Safari ignores the height of a native one, with an arrow in the ink of the text', () => {
    const rule = /\nselect:not\(\[multiple\]\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/(^|\s)appearance:\s*none/); expect(rule).toContain('currentColor'); expect(rule).toMatch(/padding-inline-end:\s*(1\.75|2(\.\d+)?)rem/); expect(rule).not.toContain('url(');
});
it('shows on the Ask button itself that the assistant is open', () => {
    const source = readFileSync('components/fin/fin.tsx', 'utf8'), looks = /id="ask-fin"[\s\S]*?\$\{fin\.open \? '([^']+)' : '([^']+)'\}/.exec(source);
    // The edge that was a ring of its own comes from the shared class of every button now, and is white on the dye.
    expect(/id="ask-fin"[\s\S]*?className=\{`dyed press /.test(source)).toBe(true); expect(merged(r => r.selector === '.dyed')['--press-edge']).toBe('#ffffff'); expect(looks?.[1]).toContain('bg-[var(--press)]'); expect(looks?.[2]).toContain('bg-[var(--brand-solid)]'); expect(looks?.[1]).not.toContain('bg-[var(--brand-solid)]');
});
it('leaves the place of a missing cell empty: each cell draws its own lines, and no dark ground shows through', () => {
    const flat = css.replace(/\s+/g, ' '), grounds = [...flat.matchAll(/\.ruled \{([^}]*)\}/g)].map(m => m[1]).join(' ');
    expect(grounds).toContain('background: var(--tone-section)'); expect(grounds).toContain('overflow: clip'); expect(flat).toMatch(/\.ruled > \* \{ [^}]*box-shadow: 0 0 0 2px var\(--border-strong\)/);
});
it('writes dark on the teal of the older engines where that is pale, whatever ink they ask for themselves', () => {
    // They write white on it, which was 1.6 to 1 in the dark theme. In a layer before the utilities, or `!text-white` would win.
    expect(css.replace(/\s+/g, ' ')).toMatch(/@layer base \{ \[class~="bg-teal-800"\], \[class~="bg-teal-900"\], \[class~="bg-\[var\(--teal\)\]"\] \{ color: var\(--on-thread\) !important; \} \}/);
    for (const theme of Object.values(THEMES)) expect(contrast(value(theme, '--on-thread'), value(theme, '--teal'))).toBeGreaterThanOrEqual(4.5);
    const pale = [...css.matchAll(/--color-teal-[89]00: (#[0-9a-f]{6})/g)].map(m => m[1]); expect(pale.length).toBeGreaterThan(0); for (const teal of pale) expect(contrast(value(THEMES.dark, '--on-thread'), teal)).toBeGreaterThanOrEqual(4.5);
});
it('gives the ink of a solid green or amber mark to solid marks only, never to a tint or a hover', () => {
    const sheet = readFileSync('app/globals.css', 'utf8');
    for (const name of ['good', 'warn']) {
        // ~= is one whole class name. *= would also catch bg-[var(--good)]/10, where white words would be lost on a pale ground.
        expect(sheet).toContain(`[class~="bg-[var(--${name})]"] {\n  color: var(--on-${name});`);
        expect(sheet).not.toContain(`[class*="bg-[var(--${name})]`);
    }
});
it('keeps every colour of the shared parts in the tokens, where these checks can see it', () => {
    for (const file of ['app-shell', 'places', 'ui', 'demo/shared', 'demo/signal', 'demo/today', 'demo/modules', 'demo/analytics', 'demo/gate', 'woven/cloth', 'woven/cash-line', 'workspace/team-latest', 'workspace/team-runs', 'workspace/view-switch']) {
        const source = readFileSync(`components/${file}.tsx`, 'utf8');
        expect([...source.matchAll(/#[0-9a-f]{6}\b|\b(?:text|bg|border|ring)-(?:white|black|slate|blue|green|red|amber|teal)\b[-\d]*/gi)].map(m => m[0]), file).toEqual([]);
    }
});
// The line between two rows may be pale, because the tones say where a section ends. What a person presses or fills in needs an edge that can be seen: 3 to 1 (WCAG 1.4.11).
it('gives everything one can press or fill in the strong edge, never the pale line between rows', () => {
    const tagsIn = (text: string) => [...text.matchAll(/<(?:input|select|textarea|button|summary|Link|a)\b/g)].map(m => { let depth = 0, i = m.index + m[0].length; for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; else if (text[i] === '>' && !depth && text[i - 1] !== '=') break; } return text.slice(m.index, i); });
    const files = ['components', 'app'].flatMap(d => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')).map(f => `${d}/${f}`)); let seen = 0;
    const pale = files.flatMap(f => tagsIn(readFileSync(f, 'utf8')).filter(tag => { seen++; return /(?<![:\w-])border(?:-2|-\[1\.5px\])?(?![\w-])/.test(tag) && /(?<![:\w-])border-\[var\(--border\)\]/.test(tag); }).map(tag => `${f}: ${tag.replace(/\s+/g, ' ').slice(0, 90)}`));
    expect(seen).toBeGreaterThan(100); expect(pale).toEqual([]);
    for (const theme of Object.values(THEMES)) for (const ground of ['--tone-section', '--tone-part']) expect(contrast(value(theme, '--border-strong'), value(theme, ground)), ground).toBeGreaterThanOrEqual(3);
});
