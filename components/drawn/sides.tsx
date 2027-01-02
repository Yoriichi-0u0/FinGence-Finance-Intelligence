import { useMemo } from 'react';
import { Check } from 'lucide-react';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { Fig, spanOf } from '@/components/tiles';
import { sidesOf, type Thread } from '@/lib/drawn/sides';
import { tally } from '@/lib/reconciliation/tally';

const HIGH = 150, LOOSE = 0.56, STROKE: Record<Thread['kind'], { stroke: string; strokeWidth: number; strokeDasharray?: string }> = { agrees: { stroke: 'var(--flat-yellow)', strokeWidth: 1.5 }, late: { stroke: 'var(--flat-yellow)', strokeWidth: 3 }, waits: { stroke: 'var(--thread-1)', strokeWidth: 2.5, strokeDasharray: '4 4' }, unsaid: { stroke: 'var(--flat-white)', strokeWidth: 2, strokeDasharray: '1 4' }, need: { stroke: 'var(--need)', strokeWidth: 5 } };
/** The colors of the squares on the band (components/drawn/field.tsx): yellow on both sides, blue a ready entry, cyan not at the bank yet. */
const inkOf = (kind: Thread['kind'], bank: boolean) => kind === 'need' ? 'var(--need)' : kind === 'waits' ? bank ? 'var(--thread-1)' : 'var(--flat-cyan)' : 'var(--flat-white)';
const MONTH = 86_400_000, named = (iso: string, year: boolean) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
/** Where a day is, in percent from the left. A little room at both ends, so the first and the last day are not cut. */
export const across = (day: number, days: number) => 0.8 + day / days * 98.4;
/** The first day of each month, and where it is. */
function monthsOf(from: string, days: number) {
    const start = Date.parse(`${from}T00:00:00Z`), list: { at: number; iso: string }[] = [];
    for (let d = 0; d <= days; d++) { const iso = new Date(start + d * MONTH).toISOString().slice(0, 10); if (!d || iso.endsWith('-01')) list.push({ at: across(d, days), iso }); }
    // A period that starts on the last days of a month would write two names on one place.
    return list.length > 1 && list[1].at < 5 ? list.slice(1) : list;
}
const Mark = ({ kind, bank = true }: { kind: Thread['kind']; bank?: boolean }) => <svg aria-hidden="true" width="28" height="16" className="shrink-0"><line x1="1" x2={kind === 'agrees' || kind === 'late' ? 27 : 17} y1="8" y2="8" {...STROKE[kind]} {...(kind === 'waits' ? { stroke: inkOf(kind, bank) } : {})} />{kind === 'waits' || kind === 'need' || kind === 'unsaid' ? <circle cx="20" cy="8" r="5" fill={kind === 'need' ? 'var(--need)' : 'var(--here)'} stroke={inkOf(kind, bank)} strokeWidth="2.5" /> : null}</svg>;

/**
 * The two movements and what is between them, as three tiles of a sheet, and under them the drawing: bank above and books below, from the first day to the last.
 * A thread for every record that both have; where one side has nothing, the thread hangs loose and the other side has a hole. On black, where the threads are bright.
 */
export function SidesDrawn({ context, whole, currency, bank, books, difference }: { context: ProcessingContext; /** Whether these are all the figures, with nothing left out. */ whole: boolean; currency: string; bank: string; books: string; /** The size of it, and what it says. */ difference: { amount: string; says: string } }) {
    const s = useMemo(() => sidesOf(context), [context]), t = tally(context), longest = [bank, books, difference.amount].reduce((a, b) => b.length > a.length ? b : a);
    const side = (name: string, value: string, tone: string) => <section className={`${tone} flex flex-col justify-between ${spanOf(4)}`}><h2 className="text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[21px]">{name}</h2>{' '}<Fig unit={currency} like={longest} className="mt-3 [--fig-most:3.75rem]">{value}</Fig></section>;
    const tiles = <>{side('Your bank, net movement', bank, 'flat-blue')}{side('Your books, net movement', books, '')}{side(difference.says, difference.amount, 'flat-cyan')}</>;
    if (!s) return tiles;
    const x = (d: number) => across(d, s.days), months = monthsOf(s.from, s.days), { counts: n } = s, /* So many that they would melt into a block stand as thin lines. */ fine = new Set(s.threads.filter(t => t.kind === 'agrees').map(t => t.bank)).size > 120;
    const from = (t: Thread) => t.bank ?? t.tied ?? null, path = (t: Thread) => from(t) !== null && t.books !== null ? `M${x(from(t)!)} 0C${x(from(t)!)} ${HIGH * 0.45} ${x(t.books)} ${HIGH * 0.55} ${x(t.books)} ${HIGH}` : t.bank !== null ? `M${x(t.bank)} 0V${HIGH * LOOSE}` : `M${x(t.books!)} ${HIGH}V${HIGH * (1 - LOOSE)}`;
    const dot = (cx: number, y: number) => `M${cx} ${y}h0.001`, line = { fill: 'none', vectorEffect: 'non-scaling-stroke' as const };
    return <>{tiles}<figure aria-label="Bank and books" className="flat-black m-0 print:break-inside-avoid">
        <p aria-hidden="true" className="text-[15px] font-semibold">Bank</p>
        <svg aria-hidden="true" width="100%" height={HIGH + 6} viewBox={`0 -3 100 ${HIGH + 6}`} preserveAspectRatio="none" className="mt-2 block overflow-visible">
            <g className="thread-in">{(['agrees', 'late', 'waits', 'unsaid', 'need'] as const).map(kind => s.threads.filter(t => t.kind === kind).map(t => { const loose = from(t) === null || t.books === null, end = x((t.bank ?? t.books)!), y = t.bank !== null ? HIGH * LOOSE : HIGH * (1 - LOOSE); return <g key={`${kind} ${t.bank} ${t.books} ${t.tied}`}>
                <path {...line} d={path(t)} {...STROKE[kind]} {...(kind === 'agrees' && fine ? { strokeWidth: 1, strokeOpacity: 0.55 } : kind === 'waits' ? { stroke: inkOf(kind, from(t) !== null) } : {})} />
                {loose ? <><path {...line} d={dot(end, y)} strokeLinecap="round" stroke={inkOf(kind, from(t) !== null)} strokeWidth={kind === 'need' ? 18 : 13} />{kind === 'need' ? null : <path {...line} d={dot(end, y)} strokeLinecap="round" stroke="var(--here)" strokeWidth="8" />}</> : null}
            </g>; }))}</g>
            <path {...line} d={`M0 0H100M0 ${HIGH}H100`} stroke="var(--ink)" strokeWidth="4" />
            {/* The hole on the side that has nothing. */}
            {s.threads.filter(t => t.kind !== 'agrees' && (from(t) === null || t.books === null)).map(t => <path key={`${t.kind} ${t.bank} ${t.books}`} {...line} d={dot(x((t.bank ?? t.books)!), t.bank === null ? 0 : HIGH)} strokeLinecap="round" stroke="var(--here)" strokeWidth="10" />)}
        </svg>
        <p aria-hidden="true" className="mt-1.5 text-[15px] font-semibold">Books</p>
        <div aria-hidden="true" className="relative mt-1 h-5 text-[14px] text-[var(--muted)]">{months.map((m, i) => <span key={m.iso} className={`absolute whitespace-nowrap ${months.length > 6 && i % 3 ? 'max-sm:hidden' : ''}`} style={{ left: `${m.at}%` }}>{named(m.iso, months.length < 3 || !i)}</span>)}</div>
        <figcaption className="mt-4">
            <ul className="grid gap-y-1.5 text-[16px] sm:flex sm:flex-wrap sm:gap-x-7 sm:gap-y-2">
                <li className="flex items-center gap-2"><Mark kind="agrees" /><span><b className="font-semibold tabular-nums">{t?.both ?? n.agrees}</b> on both sides</span></li>
                {n.late ? <li className="flex items-center gap-2"><Mark kind="late" /><span>some across two months</span></li> : null}
                {/* One payment can take two entries. Where the two numbers differ, both stand here, so the list below does not contradict it. */}
                {t?.corrected ? <li className="flex items-center gap-2"><Mark kind="waits" /><span><b className="font-semibold tabular-nums">{t.corrected}</b> corrected by {t.corrected === t.entries ? 'a ready entry' : `${t.entries} ready ${t.entries === 1 ? 'entry' : 'entries'}`}</span></li> : null}
                {t?.notAtBank ? <li className="flex items-center gap-2"><Mark kind="waits" bank={false} /><span><b className="font-semibold tabular-nums">{t.notAtBank}</b> not at the bank yet</span></li> : null}
                {n.unsaid ? <li className="flex items-center gap-2"><Mark kind="unsaid" /><span><b className="font-semibold tabular-nums">{n.unsaid}</b> not explained yet</span></li> : null}
                {n.need ? <li className="flex items-center gap-2"><Mark kind="need" /><span><b className="font-semibold tabular-nums">{n.need}</b> {n.need === 1 ? 'needs' : 'need'} you</span></li> : whole && !n.unsaid ? <li className="flex items-center gap-2"><Check aria-hidden="true" size={17} className="text-[var(--good)]" />Nothing here needs your attention</li> : null}
            </ul>
        </figcaption>
    </figure></>;
}
