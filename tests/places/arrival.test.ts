import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arrival, land, landLater, stepOf } from '../../lib/places/arrival';

/**
 * Opening or closing a period starts at the top of the page it leads to. Next moves the scroll only when the page itself
 * changes, and a period often opens on the page one is on already, so the person stayed where the button had been.
 */
type Fake = { name: string; style: { outline: string }; tabindex: string | null; scrolled: unknown[]; focused: unknown[]; blur?: () => void; heading?: Fake };
const element = (name: string, heading?: Fake) => {
    const e: Fake = { name, style: { outline: '' }, tabindex: null, scrolled: [], focused: [], heading };
    return Object.assign(e, { hasAttribute: () => e.tabindex !== null, setAttribute: (_: string, v: string) => { e.tabindex = v; }, removeAttribute: () => { e.tabindex = null; }, addEventListener: (_: string, f: () => void) => { e.blur = f; },
        matches: () => false, querySelector: () => e.heading ?? null, scrollIntoView: (o: unknown) => { e.scrolled.push(o); }, focus: (o: unknown) => { e.focused.push(o); } });
};
const page = (start: { h1?: Fake; ids?: Record<string, Fake> }) => {
    const now = { ...start }, scrolls: unknown[] = [], events = new Map<string, () => void>(); let changed: (() => void) | null = null;
    const view = {
        scrollTo: (o: unknown) => { scrolls.push(o); }, find: (id: string | null) => ((id ? now.ids?.[id] : now.h1) ?? null) as unknown as HTMLElement | null,
        watch: (tell: () => void) => { changed = tell; return () => { changed = null; }; }, onAct: (tell: () => void) => { events.set('act', tell); return () => { events.delete('act'); }; },
    };
    return { view, scrolls, appear: (more: { h1?: Fake; ids?: Record<string, Fake> }) => { Object.assign(now, more); changed?.(); }, act: () => events.get('act')?.(), watching: () => !!changed, acting: () => events.has('act') };
};

describe('when a person has arrived', () => {
    const open = arrival('/', '/history');
    it('waits for the page and for its period, then lands once both are there', () => {
        expect(stepOf(open, '/history', true)).toBe('wait'); expect(stepOf(open, '/', false)).toBe('wait'); expect(stepOf(open, '/', true)).toBe('land');
    });
    it('lands also when the period opens on the page one is on', () => { expect(stepOf(arrival('/', '/'), '/', true)).toBe('land'); });
    it('gives up when the person went somewhere else meanwhile', () => { expect(stepOf(open, '/data', true)).toBe('drop'); });
    it('reads a part of a page, and leaves what the page is asked to do out of the path', () => {
        expect(arrival('/data#results', '/history')).toEqual({ path: '/data', id: 'results', from: '/history' }); expect(arrival('/reports?print=1', '/history')).toEqual({ path: '/reports', id: null, from: '/history' });
    });
});

describe('landing', () => {
    it('is at the top at once, never by a smooth scroll, with the headline in focus and nothing moved by that', () => {
        const h1 = element('h1'), p = page({ h1 }); land(null, p.view);
        expect(p.scrolls).toEqual([{ top: 0, left: 0, behavior: 'instant' }]); expect(h1.focused).toEqual([{ preventScroll: true }]); expect(h1.scrolled).toEqual([]);
        // A headline is no stop for the Tab key, so it is one only while it has the focus.
        // Nor can it be operated, so it gets no ring, which after a tap would look like a fault.
        expect(h1).toMatchObject({ tabindex: '-1', style: { outline: 'none' } }); h1.blur!(); expect(h1).toMatchObject({ tabindex: null, style: { outline: '' } });
    });
    it('on a part of a page is at that part, with its heading in focus, and never at the top first', () => {
        const heading = element('h2'), part = element('section', heading), p = page({ h1: element('h1'), ids: { results: part } }); land('results', p.view);
        expect(p.scrolls).toEqual([]); expect(part.scrolled).toEqual([{ block: 'start', behavior: 'instant' }]); expect(heading.focused).toHaveLength(1);
    });
    it('goes to the top at once and waits for a headline that is still being read, such as the team’s work after closing', () => {
        const p = page({}), h1 = element('h1'); land(null, p.view);
        expect(p.scrolls).toHaveLength(1); expect(p.watching()).toBe(true); p.appear({ h1 }); expect(h1.focused).toHaveLength(1); expect(p.watching()).toBe(false); expect(p.scrolls).toHaveLength(1);
    });
    it('never takes the focus or the page back from a person who has already gone on, and stops when it is called off', () => {
        const p = page({}), h1 = element('h1'); land(null, p.view); p.act(); p.appear({ h1 }); expect(h1.focused).toEqual([]);
        const q = page({}), later = element('h1'), stop = land(null, q.view); stop(); q.appear({ h1: later }); expect(later.focused).toEqual([]);
    });
});

describe('every way in', () => {
    const source = (file: string) => readFileSync(`components/${file}.tsx`, 'utf8');
    it('opening a run says where it leads before it goes there, in the one place all of them use', () => {
        const runs = source('workspace/team-runs'); expect(runs).toMatch(/arriveAt\(then\);\s*router\.push\(then\)/);
        for (const file of ['workspace/history', 'workspace/team-latest', 'workspace/join-months', 'workspace/already-done']) expect(source(file), file).not.toMatch(/router\.push/);
    });
    it('so do closing it, in both rows of chips, and Open another run', () => {
        const banner = source('demo/banner'); expect(banner.match(/onClick=\{close\}/g)).toHaveLength(2); expect(banner).not.toContain('onClick={clear}'); expect(banner).toMatch(/clear\(\); arriveAt\(pathname\)/);
        expect(source('places')).toMatch(/title="Open another run" onNavigate=\{\(\) => arriveAt\('\/history'\)\}/);
    });
    it('and the shell, which stays while pages change, does the landing', () => { expect(source('app-shell')).toContain('<Arrive />'); });
});

/**
 * A tab that keeps a run shows the page without it first. The browser goes to the part of that page the address names, or as
 * near as it gets, so where the page stands does not say whether a person scrolled.
 */
describe('an address that names a part of a page that gets its parts later', () => {
    it('leads to the part once it is there, wherever the browser had put the page', () => {
        const early = element('the first chooser'), chooser = element('the chooser', element('its heading')), p = page({ ids: { choose: early } }), later = landLater(p.view);
        expect(early.scrolled).toEqual([]); p.appear({ ids: { choose: chooser } }); later.land('choose');
        expect(early.scrolled).toEqual([]); expect(chooser.scrolled).toEqual([{ block: 'start', behavior: 'instant' }]); expect(p.scrolls).toEqual([]);
    });
    it('leaves a person who did something meanwhile where they are', () => {
        const chooser = element('the chooser'), p = page({ ids: { choose: chooser } }), later = landLater(p.view);
        p.act(); later.land('choose'); expect(chooser.scrolled).toEqual([]); expect(chooser.focused).toEqual([]);
    });
    it('does so once: a later run in the same tab says itself where the person lands', () => {
        const chooser = element('the chooser'), p = page({ ids: { choose: chooser } }), later = landLater(p.view); later.land('choose'); later.land('choose'); expect(chooser.scrolled).toHaveLength(1);
    });
    it('goes nowhere for a part the page does not have, and listens no more once it is done or called off', () => {
        const p = page({}), later = landLater(p.view); later.land('gone'); expect(p.scrolls).toEqual([]); expect(p.watching()).toBe(false); expect(p.acting()).toBe(false);
        const q = page({}); landLater(q.view).stop(); expect(q.acting()).toBe(false);
    });
});
