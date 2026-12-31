import { useMemo, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { sidesOf, type Thread } from '@/lib/drawn/sides';
import { tally } from '@/lib/reconciliation/tally';

const HIGH = 150, LOOSE = 0.56, STROKE: Record<Thread['kind'], { stroke: string; strokeWidth: number; strokeDasharray?: string }> = { agrees: { stroke: 'var(--thread-1)', strokeWidth: 1.5 }, late: { stroke: 'var(--thread-5)', strokeWidth: 2 }, waits: { stroke: 'var(--thread-6)', strokeWidth: 2, strokeDasharray: '4 4' }, unsaid: { stroke: 'var(--ink)', strokeWidth: 2, strokeDasharray: '1 4' }, need: { stroke: 'var(--need)', strokeWidth: 4 } };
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
const Mark = ({ kind }: { kind: Thread['kind'] }) => <svg aria-hidden="true" width="26" height="14" className="shrink-0">{kind === 'need' ? <line x1="2" x2="18" y1="7" y2="7" stroke="var(--need-edge)" strokeWidth="6" /> : null}<line x1="1" x2={kind === 'agrees' || kind === 'late' ? 25 : 17} y1="7" y2="7" {...STROKE[kind]} />{kind === 'waits' || kind === 'need' || kind === 'unsaid' ? <circle cx="19" cy="7" r="4.5" fill={kind === 'need' ? 'var(--need)' : 'var(--here)'} stroke={kind === 'need' ? 'var(--need-edge)' : 'var(--thread-6)'} strokeWidth="2" /> : null}</svg>;

/**
 * Bank above and books below, from the first day to the last. A thread for every record that both have; where one side has nothing, the thread
 * hangs loose and the other side has a hole. `bank` and `books` are the two movements as the page states them.
 */
export function SidesDrawn({ context, whole, bank, books, difference }: { context: ProcessingContext; /** Whether these are all the figures, with nothing left out. */ whole: boolean; bank: string; books: string; difference: ReactNode }) {
    const s = useMemo(() => sidesOf(context), [context]), t = tally(context);
    const side = (name: string, value: string) => <p className="flex flex-wrap items-baseline gap-x-3"><span className="text-[15px] font-semibold text-[var(--muted-strong)]">{name}</span> <b className="text-[24px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums sm:text-[34px]">{value}</b></p>;
    if (!s) return <section aria-label="Bank and books" className="card mb-4 grid gap-4 rounded-3xl p-4 sm:grid-cols-2 sm:p-6">{side('Your bank', bank)}{side('Your books', books)}<p className="text-[15px] text-[var(--muted)]">{difference}</p></section>;
    const x = (d: number) => across(d, s.days), months = monthsOf(s.from, s.days), { counts: n } = s, /* So many that they would melt into a block stand as thin lines. */ fine = new Set(s.threads.filter(t => t.kind === 'agrees').map(t => t.bank)).size > 120;
    const from = (t: Thread) => t.bank ?? t.tied ?? null, path = (t: Thread) => from(t) !== null && t.books !== null ? `M${x(from(t)!)} 0C${x(from(t)!)} ${HIGH * 0.45} ${x(t.books)} ${HIGH * 0.55} ${x(t.books)} ${HIGH}` : t.bank !== null ? `M${x(t.bank)} 0V${HIGH * LOOSE}` : `M${x(t.books!)} ${HIGH}V${HIGH * (1 - LOOSE)}`;
    const dot = (cx: number, y: number) => `M${cx} ${y}h0.001`, line = { fill: 'none', vectorEffect: 'non-scaling-stroke' as const };
    return <figure aria-label="Bank and books" className="card m-0 mb-4 rounded-3xl p-4 sm:p-6 print:break-inside-avoid">
        {side('Your bank', bank)}
        <svg aria-hidden="true" width="100%" height={HIGH + 6} viewBox={`0 -3 100 ${HIGH + 6}`} preserveAspectRatio="none" className="mt-2 block overflow-visible">
            <g className="thread-in">{(['agrees', 'late', 'waits', 'unsaid', 'need'] as const).map(kind => s.threads.filter(t => t.kind === kind).map(t => { const loose = from(t) === null || t.books === null, end = x((t.bank ?? t.books)!), y = t.bank !== null ? HIGH * LOOSE : HIGH * (1 - LOOSE); return <g key={`${kind} ${t.bank} ${t.books} ${t.tied}`}>
                {kind === 'need' ? <path {...line} d={path(t)} stroke="var(--need-edge)" strokeWidth="7" /> : null}<path {...line} d={path(t)} {...STROKE[kind]} {...(kind === 'agrees' && fine ? { strokeWidth: 1, strokeOpacity: 0.6 } : {})} />
                {loose ? <><path {...line} d={dot(end, y)} strokeLinecap="round" stroke={kind === 'need' ? 'var(--need-edge)' : 'var(--thread-6)'} strokeWidth={kind === 'need' ? 19 : 12} /><path {...line} d={dot(end, y)} strokeLinecap="round" stroke={kind === 'need' ? 'var(--need)' : 'var(--here)'} strokeWidth={kind === 'need' ? 14 : 8} /></> : null}
            </g>; }))}</g>
            <path {...line} d={`M0 0H100M0 ${HIGH}H100`} stroke="var(--ink)" strokeWidth="4" />
            {/* The hole on the side that has nothing. */}
            {s.threads.filter(t => t.kind !== 'agrees' && (from(t) === null || t.books === null)).map(t => <path key={`${t.kind} ${t.bank} ${t.books}`} {...line} d={dot(x((t.bank ?? t.books)!), t.bank === null ? 0 : HIGH)} strokeLinecap="round" stroke="var(--here)" strokeWidth="10" />)}
        </svg>
        <div aria-hidden="true" className="relative mt-1.5 h-5 text-xs text-[var(--muted)] sm:text-[13px]">{months.map((m, i) => <span key={m.iso} className={`absolute whitespace-nowrap ${months.length > 6 && i % 3 ? 'max-sm:hidden' : ''}`} style={{ left: `${m.at}%` }}>{named(m.iso, months.length < 3 || !i)}</span>)}</div>
        <div className="mt-1">{side('Your books', books)}</div>
        <figcaption className="mt-4">
            <ul className="grid gap-y-1.5 text-[14px] sm:flex sm:flex-wrap sm:gap-x-6 sm:gap-y-2 sm:text-[15px]">
                <li className="flex items-center gap-2"><Mark kind="agrees" /><span><b className="font-semibold tabular-nums">{t?.both ?? n.agrees}</b> on both sides</span></li>
                {n.late ? <li className="flex items-center gap-2"><Mark kind="late" /><span>some of these across two months</span></li> : null}
                {/* One payment can take two entries. Where the two numbers differ, both stand here, so the list below does not contradict it. */}
                {t?.corrected ? <li className="flex items-center gap-2"><Mark kind="waits" /><span><b className="font-semibold tabular-nums">{t.corrected}</b> corrected by {t.corrected === t.entries ? 'a ready entry' : `${t.entries} ready ${t.entries === 1 ? 'entry' : 'entries'}`}</span></li> : null}
                {t?.notAtBank ? <li className="flex items-center gap-2"><Mark kind="waits" /><span><b className="font-semibold tabular-nums">{t.notAtBank}</b> not at the bank yet</span></li> : null}
                {n.unsaid ? <li className="flex items-center gap-2"><Mark kind="unsaid" /><span><b className="font-semibold tabular-nums">{n.unsaid}</b> not explained yet</span></li> : null}
                {n.need ? <li className="flex items-center gap-2"><Mark kind="need" /><span><b className="font-semibold tabular-nums">{n.need}</b> {n.need === 1 ? 'needs' : 'need'} you</span></li> : whole && !n.unsaid ? <li className="flex items-center gap-2"><Check aria-hidden="true" size={17} className="text-[var(--good)]" />Nothing here needs your attention</li> : null}
            </ul>
            <p className="mt-2.5 text-pretty text-[15px] leading-normal sm:leading-relaxed text-[var(--muted)]">{difference}</p>
        </figcaption>
    </figure>;
}
