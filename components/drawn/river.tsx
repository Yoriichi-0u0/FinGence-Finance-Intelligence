import type { Branch, River } from '@/lib/drawn/river';
import { fromCents } from '@/lib/poc-anomalies/source';
import { money } from '@/components/demo/shared';

/** A row's least height, the river's width where it is one, and the room between two branches. */
const ROW = 46, WIDE = 190, GAP = 6;
const COLOR = (b: Branch, side: 'from' | 'to') => b.kind === 'balance' ? 'var(--chart-net)' : side === 'from' ? 'var(--chart-in)' : 'var(--chart-out)';
const share = (cents: bigint, of: bigint) => Number(cents * 1000n / of) / 10;

/** Where each branch leaves the river and where it ends beside its name. */
function laid(list: Branch[], total: bigint) {
    let slot = 0, at = 0;
    const branches = list.map(b => { const thick = Math.max(1, Number(b.cents * 10_000n / total) / 10_000 * WIDE), room = Math.max(ROW, thick + GAP), end = slot + (room - thick) / 2, start = at; slot += room; at += thick; return { b, thick, start, end, slot: slot - room, room }; });
    return { branches, high: slot };
}

/** Everything that came in, as one river, and where it went. Both sides are as wide as each other, because every cent is on both. */
export function RiverDrawn({ river, currency, className = '' }: { river: River; currency: string; className?: string }) {
    const from = laid(river.from, river.total), to = laid(river.to, river.total), high = Math.max(from.high, to.high, WIDE), middle = (high - WIDE) / 2;
    const names = (side: 'from' | 'to', l: typeof from) => <ul aria-label={side === 'from' ? 'Where cash came from' : 'Where cash went'} className="relative min-w-0" style={{ height: high }}>{l.branches.map(({ b, slot, room }) => <li key={b.name} data-branch={b.kind} className={`absolute inset-x-0 flex flex-col justify-center text-[13px] leading-tight sm:text-[15px] ${side === 'from' ? 'items-end text-right' : ''}`} style={{ top: slot + (high - l.high) / 2, height: room }}>
        <span className="max-w-full truncate font-medium">{b.name}</span> <span className="max-w-full whitespace-nowrap tabular-nums"><b className="font-semibold">{money(currency, fromCents(b.cents))}</b> <span className="text-[var(--muted)] max-sm:hidden">{share(b.cents, river.total).toFixed(1)}%</span></span>
    </li>)}</ul>;
    const flows = (side: 'from' | 'to', l: typeof from) => l.branches.map(({ b, thick, start, end }) => { const out = end + (high - l.high) / 2, inn = middle + start, [a, z, xa, xz] = side === 'from' ? [out, inn, 0, 49] : [inn, out, 51, 100], mid = (xa + xz) / 2; return <g key={b.name} fill={COLOR(b, side)}>
        <path fillOpacity="0.55" d={`M${xa} ${a}C${mid} ${a} ${mid} ${z} ${xz} ${z}V${z + thick}C${mid} ${z + thick} ${mid} ${a + thick} ${xa} ${a + thick}Z`} />
        <rect x={side === 'from' ? 0 : 98} width="2" y={out} height={thick} />
    </g>; });
    return <figure className={`m-0 print:break-inside-avoid ${className}`}>
        <div className="mb-2 flex justify-between gap-4 text-[15px] font-semibold"><p>Where cash came from</p><p className="text-right">Where cash went</p></div>
        <div className="grid grid-cols-[minmax(0,6.75rem)_minmax(3rem,1fr)_minmax(0,8.5rem)] gap-x-2.5 sm:grid-cols-[minmax(0,13rem)_minmax(8rem,1fr)_minmax(0,14rem)] sm:gap-x-4">
            {names('from', from)}
            <svg aria-hidden="true" width="100%" height={high} viewBox={`0 0 100 ${high}`} preserveAspectRatio="none" className="flow-in block">{flows('from', from)}<rect x="49" width="2" y={middle} height={WIDE} fill="var(--ink)" />{flows('to', to)}</svg>
            {names('to', to)}
        </div>
        <figcaption className="sr-only">{money(currency, fromCents(river.total))} in all. The width of each branch is its share.</figcaption>
    </figure>;
}
