import { FILL, kindsOf } from '@/components/woven/kinds';
import type { River } from '@/lib/drawn/river';
import type { Woven } from '@/lib/woven/stitches';
import type { File } from '@/lib/drawn/flows';

/**
 * The drawings at the right end of the yellow band, one kind for each page and always from that page's own figures. They say at a glance what the
 * figures under them say in words, so none is read out, and none is there on paper. Without the figures there is no drawing.
 */
/** As high as the words beside it; the picture fills it and never makes it higher. */
const frame = 'relative grid h-full min-h-[8.5rem] print:hidden lg:min-h-[12rem]', flat = (name: string) => `var(--flat-${name})`;

/** Money in above the line and money out below it, for each month, all on one scale. */
export function FlowBand({ months }: { months: { in: number; out: number }[] }) {
    const most = Math.max(...months.flatMap(m => [m.in, m.out]));
    if (!months.length || !most) return null;
    const wide = 100 / months.length, gap = Math.min(1, wide * 0.12), high = (v: number) => v / most * 44;
    return <div aria-hidden="true" className={`${frame} bg-[var(--flat-white)]`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="grow-in absolute inset-0 size-full">{months.map((m, i) => <g key={i}>
            <rect x={i * wide + gap / 2} y={49.4 - high(m.in)} width={wide - gap} height={high(m.in)} fill={flat('blue')} /><rect x={i * wide + gap / 2} y={50.6} width={wide - gap} height={high(m.out)} fill={flat('violet')} /></g>)}
            <path d="M0 50H100" stroke={flat('black')} strokeWidth="3" vectorEffect="non-scaling-stroke" /></svg>
    </div>;
}

/** Month-end cash as steps: what the bank had in blue, what is planned in cyan, each planned one with the range it usually misses by. */
export function PlanBand({ had, planned }: { had: number[]; planned: { value: number; low: number | null; high: number | null }[] }) {
    const all = [...had, ...planned.flatMap(p => [p.value, p.low ?? p.value, p.high ?? p.value])], top = Math.max(0, ...all), low = Math.min(0, ...all), n = had.length + planned.length;
    if (!had.length || !planned.length || top === low) return null;
    const wide = 100 / n, y = (v: number) => 92 - (v - low) / (top - low) * 80, zero = y(0), bar = (v: number, i: number, fill: string) => <rect key={i} x={i * wide + 0.35} y={Math.min(y(v), zero)} width={wide - 0.7} height={Math.max(0.6, Math.abs(zero - y(v)))} fill={fill} />;
    return <div aria-hidden="true" className={`${frame} bg-[var(--flat-black)]`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="grow-in absolute inset-0 size-full">{had.map((v, i) => bar(v, i, flat('blue')))}{planned.map((p, i) => bar(p.value, had.length + i, flat('cyan')))}
            {planned.map((p, i) => p.low === null || p.high === null ? null : <path key={i} d={`M${(had.length + i + 0.5) * wide} ${y(p.low)}V${y(p.high)}`} stroke={flat('yellow')} strokeWidth="6" vectorEffect="non-scaling-stroke" />)}</svg>
    </div>;
}

/** Where the money went, each part as large as its share: the large ones beside the smaller ones, what stayed in yellow. */
export function SharesBand({ river, woven }: { river: River; /** Where each kind has its color. */ woven: Woven | null }) {
    const kind = kindsOf(woven);
    const parts = river.to.map(b => ({ share: Number(b.cents * 10_000n / river.total) / 100, name: b.name, kind: b.kind === 'balance' ? undefined : kind(b.name) })), whole = parts.reduce((t, p) => t + p.share, 0);
    if (!parts.length || !whole) return null;
    let half = 0, cut = 0;
    while (cut < parts.length - 1 && half < whole * 0.5) half += parts[cut++].share;
    const column = (list: typeof parts, sum: number) => <div className="flex min-w-0 flex-col gap-[3px]" style={{ flexGrow: sum, flexBasis: 0 }}>{list.map(p => <span key={p.name} data-of={p.name} data-kind={p.kind} style={{ flexGrow: p.share, flexBasis: 0, background: p.kind === undefined ? flat('yellow') : FILL[p.kind] }} />)}</div>;
    return <div aria-hidden="true" className={`${frame} bg-[var(--dye-line)]`}><div className="flex gap-[3px]">{column(parts.slice(0, cut), half)}{column(parts.slice(cut), whole - half)}</div></div>;
}

const PAPER: Record<File['role'], string> = { BANK: 'blue', BOOKS: 'white', HISTORY: 'cyan' };
/** Each document as a page with one line for every day or month it covers, as long as that one's money is large beside the others. */
export function PagesBand({ files }: { files: File[] }) {
    if (!files.length) return null;
    return <div aria-hidden="true" className={`${frame} bg-[var(--flat-violet)] p-5 sm:p-7`}><div className="flex items-end justify-center gap-5 sm:gap-8">{files.map((f, i) => {
        const steps = f.flow.steps, n = steps.length, tall = 128;
        return <svg key={`${f.role}${i}`} viewBox="0 0 100 128" className="h-full max-h-[12rem] min-w-0 flex-1 overflow-visible"><path d="M1.5 1.5H74L98.5 26V126.5H1.5Z" fill={flat(PAPER[f.role])} stroke={flat('black')} strokeWidth="3" /><path d="M74 1.5V26H98.5" fill={flat('yellow')} stroke={flat('black')} strokeWidth="3" />
            {steps.map((s, k) => { const each = (tall - 44) / n, y = 34 + k * each; return <rect key={k} x="10" y={y} width={Math.max(3, (s.in + s.out) / (f.flow.most * 2 || 1) * 80)} height={Math.max(0.8, each * 0.58)} fill={f.role === 'BANK' ? flat('white') : flat('black')} />; })}</svg>;
    })}</div></div>;
}

/** One square for each thing, in order. `yes`: done without anybody. `need`: it reached a person. `quiet`: nothing was there. `wrong`: it did not work. */
export function SquaresBand({ squares, columns }: { squares: ('yes' | 'need' | 'quiet' | 'wrong' | 'none')[]; columns: number }) {
    if (!squares.length) return null;
    return <div aria-hidden="true" className={`${frame} place-items-center bg-[var(--flat-black)] p-4 sm:p-5`}><svg viewBox={`-0.1 -0.1 ${columns + 0.2} ${Math.ceil(squares.length / columns) + 0.2}`} className="h-full max-h-[12rem] w-full">{squares.map((s, i) => { const x = i % columns, y = Math.floor(i / columns); return s === 'none' ? null : <g key={i}>
        <rect x={x + 0.06} y={y + 0.06} width="0.88" height="0.88" fill={s === 'need' ? 'var(--need)' : s === 'yes' ? flat('yellow') : s === 'quiet' ? 'var(--muted)' : flat('white')} />{s === 'wrong' ? <path d={`M${x + 0.28} ${y + 0.28}l.44 .44m0-.44l-.44 .44`} stroke={flat('black')} strokeWidth="0.13" /> : null}</g>; })}</svg></div>;
}
