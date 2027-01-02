import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { THE_REST, weave } from '../../lib/woven/stitches';
import { run, SAMPLES } from '../today/samples';

/** One kind of money has one color, wherever a page draws it (FinGence 15, 3 January 2027): Payroll was violet in the shares of Today and yellow in the cloth under them. */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { TodayPage } = await import('../../components/demo/today');
const { DemoModule } = await import('../../components/demo/modules');
const { BLOCK, FILL, KEPT, REST } = await import('../../components/woven/kinds');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const draw = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child));
/** Every place on a page that is drawn for one kind, with the kind it took. */
const marked = (html: string) => [...html.matchAll(/<(\w+) [^>]*data-of="([^"]*)"(?: data-kind="(\d)")?[^>]*>/g)].map(m => ({ tag: m[0], name: m[2], kind: m[3] === undefined ? null : Number(m[3]) }));

describe('a kind of money', () => {
    const runs: Record<string, ProcessingContext> = {};
    beforeAll(async () => { for (const name of ['march', 'quarter', 'year'] as const) runs[name] = await run(SAMPLES[name]); }, 120_000);
    const each = (check: (today: string, analytics: string, c: ProcessingContext, name: string) => void) => { for (const [name, c] of Object.entries(runs)) check(draw(createElement(TodayPage, { c })), draw(createElement(DemoModule, { view: 'analytics', context: c } as Parameters<typeof DemoModule>[0])), c, name); };

    it('has one color on Today and on Analytics, in every drawing', () => each((today, analytics, c, name) => {
        const thread = new Map(weave(c)!.groups.map(g => [g.name, g.thread])), all = [...marked(today), ...marked(analytics)].filter(x => x.kind !== null); expect(all.length, name).toBeGreaterThan(12);
        // What is too small for a thread of its own is gray everywhere, as it lies in "Everything else" in the cloth.
        for (const x of all) expect(x.kind, `${name}: ${x.name}`).toBe(thread.get(x.name) ?? REST);
        expect(new Set(thread.values()).size, name).toBe(thread.size); expect(thread.get(THE_REST), name).toBe(REST);
        for (const drawing of ['<li', '<span', '<g']) expect(all.some(x => x.tag.startsWith(drawing)), `${name} ${drawing}`).toBe(true);
    }));
    it('is filled with that color and no other', () => each((today, analytics, _, name) => {
        const shares = marked(today).filter(x => x.tag.startsWith('<li')); expect(shares.length, name).toBeGreaterThan(3);
        for (const x of shares) expect(x.tag, `${name}: ${x.name}`).toContain(x.kind === null ? KEPT : BLOCK[x.kind]);
        for (const x of marked(analytics)) expect(x.tag, `${name}: ${x.name}`).toContain(x.tag.startsWith('<g') ? x.kind === null ? 'fill="var(--done)"' : `fill="var(--thread-${x.kind + 1})"` : x.kind === null ? 'background:var(--flat-yellow)' : `background:${FILL[x.kind]}`);
    }));
    it('begins in blue for the largest that came in and in violet for the largest that went out', () => each((_t, _a, c, name) => {
        const w = weave(c)!, net = (thread: number) => w.stitches.reduce((t, s) => t + (s.thread === thread ? (s.bank ?? s.books[0]).cents : 0n), 0n);
        expect(net(0) > 0n, name).toBe(true); expect(net(2) < 0n, name).toBe(true);
    }));
    it('is never yellow, which is what was kept', () => { expect([...BLOCK, ...FILL].join(' ')).not.toContain('yellow'); expect(KEPT).toBe('flat-yellow'); });
});
