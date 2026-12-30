import { monthTick } from '@/components/demo/shared';
import type { RisingSpending } from '@/lib/anomalies/spending';
import { risingMoney, risingMonths, risingWords } from '@/lib/drawn/rising';

const HIGH = 116, TOP = 6;
/**
 * Why a kind of spending is named: its months, true to each other from nothing up, and the line of the usual month. The last three stand out by their
 * width and the ground behind them as well as by rising over the line. It is no warning, so nothing in it is yellow.
 */
export function RisingDrawn({ rising: x, currency, className = '' }: { rising: RisingSpending; currency: string; className?: string }) {
    const { months, usual } = risingMonths(x), w = 100 / months.length, first = months.findIndex(m => m.now), foot = TOP + HIGH, y = (tall: number) => foot - tall * HIGH, line = y(usual);
    return <figure data-rising={x.category} className={`m-0 print:break-inside-avoid ${className}`}>
        <p aria-hidden="true" className="mb-1.5 flex items-center gap-2 text-[13px] leading-tight text-[var(--muted)]"><svg width="22" height="4" className="shrink-0"><line x1="0" x2="22" y1="2" y2="2" stroke="var(--ink)" strokeWidth="2" strokeDasharray="6 4" /></svg>Usual month</p>
        <div aria-hidden="true">
            {/* Drawn as SVG, because paper keeps its fills. */}
            <svg width="100%" height={foot + 2} className="block overflow-visible">
                <rect data-now="" x={`${first * w}%`} width={`${(months.length - first) * w}%`} y="0" height={foot} fill="var(--ink)" opacity=".09" />
                <g className="grow-in">{months.map((m, i) => { const wide = m.now ? .74 : .4; return m.cents ? <rect key={m.month} data-month={m.now ? 'NOW' : 'BEFORE'} x={`${(i + (1 - wide) / 2) * w}%`} width={`${wide * w}%`} y={y(m.tall)} height={Math.max(1.5, m.tall * HIGH)} fill="var(--chart-out)" /> : null; })}</g>
                <line x1="0" x2="100%" y1={foot + 1} y2={foot + 1} stroke="var(--border-strong)" strokeWidth="1.5" />
                <line data-usual="" x1="0" x2="100%" y1={line} y2={line} stroke="var(--surface)" strokeWidth="4" /><line x1="0" x2="100%" y1={line} y2={line} stroke="var(--ink)" strokeWidth="2" strokeDasharray="6 4" />
                {months.map((m, i) => <rect key={m.month} x={`${i * w}%`} width={`${w}%`} y="0" height={foot} fill="transparent"><title>{`${monthTick(m.month)}: ${risingMoney(currency, m.cents)}`}</title></rect>)}
            </svg>
        </div>
        <div aria-hidden="true" className="relative mt-1.5 h-[1.25em] text-[13px] leading-tight text-[var(--muted)]"><span className="absolute left-0">{monthTick(months[0].month)}</span><span className="absolute right-0 whitespace-nowrap font-semibold text-[var(--ink)]">{monthTick(months[first].month)} to {monthTick(months.at(-1)!.month)}</span></div>
        <figcaption className="sr-only">{risingWords(x, currency)}</figcaption>
    </figure>;
}
