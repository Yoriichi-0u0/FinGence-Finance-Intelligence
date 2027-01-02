import { shareOf, type Branch, type River } from '@/lib/drawn/river';
import { fromCents } from '@/lib/poc-anomalies/source';
import { money } from '@/components/demo/shared';
import { kindsOf } from '@/components/woven/kinds';
import type { Woven } from '@/lib/woven/stitches';

/** A row's least height, the river's width where it is one, and the room between two branches. */
const ROW = 46, WIDE = 190, GAP = 6;

/**
 * Where each branch leaves the river and where it ends beside its name. A tiny one stays visible, and the widest gives up the room for that, so
 * together they are never wider than the river.
 */
export function laid(list: Branch[], total: bigint) {
    const exact = list.map(b => Number(b.cents * 10_000n / total) / 10_000 * WIDE), widths = exact.map(w => Math.max(1, w)), widest = widths.indexOf(Math.max(...widths));
    widths[widest] -= widths.reduce((s, w) => s + w, 0) - WIDE;
    let slot = 0, at = 0;
    const branches = list.map((b, i) => { const thick = widths[i], room = Math.max(ROW, thick + GAP), end = slot + (room - thick) / 2, start = at; slot += room; at += thick; return { b, key: `${b.kind} ${b.name}`, thick, start, end, slot: slot - room, room }; });
    return { branches, high: slot };
}

/** Everything that came in, as one river, and where it went, each kind in the color it has in the cloth and on Today, so it stands on black. What stayed is yellow. Both sides are as wide as each other, because every cent is on both. */
export function RiverDrawn({ river, woven, currency, className = '' }: { river: River; woven: Woven | null; currency: string; className?: string }) {
    const kind = kindsOf(woven), color = (b: Branch, side: 'from' | 'to') => b.kind !== 'balance' ? `var(--thread-${kind(b.name) + 1})` : side === 'to' ? 'var(--done)' : 'var(--ink)';
    const from = laid(river.from, river.total), to = laid(river.to, river.total), high = Math.max(from.high, to.high, WIDE), middle = (high - WIDE) / 2;
    const names = (side: 'from' | 'to', l: typeof from) => <ul aria-label={side === 'from' ? 'Where cash came from' : 'Where cash went'} className="relative min-w-0" style={{ height: high }}>{l.branches.map(({ b, key, slot, room }) => <li key={key} data-branch={b.kind} className={`absolute inset-x-0 flex flex-col justify-center text-note leading-tight sm:text-[15px] ${side === 'from' ? 'items-end text-right' : ''}`} style={{ top: slot + (high - l.high) / 2, height: room }}>
        <span className="max-w-full truncate font-medium">{b.name}</span> <span className="max-w-full whitespace-nowrap tabular-nums"><b className="font-semibold">{money(currency, fromCents(b.cents))}</b> <span className="text-[var(--muted)] max-sm:hidden">{shareOf(b.cents, river.total)}</span></span>
    </li>)}</ul>;
    const flows = (side: 'from' | 'to', l: typeof from) => l.branches.map(({ b, key, thick, start, end }) => { const out = end + (high - l.high) / 2, inn = middle + start, [a, z, xa, xz] = side === 'from' ? [out, inn, 0, 49] : [inn, out, 51, 100], mid = (xa + xz) / 2; return <g key={key} data-of={b.name} data-kind={b.kind === 'balance' ? undefined : kind(b.name)} fill={color(b, side)}>
        <path fillOpacity="0.8" d={`M${xa} ${a}C${mid} ${a} ${mid} ${z} ${xz} ${z}V${z + thick}C${mid} ${z + thick} ${mid} ${a + thick} ${xa} ${a + thick}Z`} />
        <rect x={side === 'from' ? 0 : 98} width="2" y={out} height={thick} />
    </g>; });
    return <figure className={`m-0 print:break-inside-avoid ${className}`}>
        <div className="mb-2 flex justify-between gap-4 text-[15px] font-semibold"><p>Where cash came from</p><p className="text-right">Where cash went</p></div>
        <div className="grid grid-cols-[minmax(0,6.75rem)_minmax(3rem,1fr)_minmax(0,8.5rem)] gap-x-2.5 sm:grid-cols-[minmax(0,13rem)_minmax(8rem,1fr)_minmax(0,14rem)] sm:gap-x-4">
            {names('from', from)}
            <svg aria-hidden="true" width="100%" height={high} viewBox={`0 0 100 ${high}`} preserveAspectRatio="none" className="flow-in block">{flows('from', from)}<rect x="49" width="2" y={middle} height={WIDE} fill="var(--ink)" />{flows('to', to)}</svg>
            {names('to', to)}
        </div>
        <figcaption className="sr-only">{money(currency, fromCents(river.total))} in all. The wider a branch, the larger its share.</figcaption>
    </figure>;
}
