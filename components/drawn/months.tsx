import { useId } from 'react';
import { monthName } from '@/components/demo/shared';
import type { CashForecastPlan } from '@/lib/cash-forecast/plan';
import { toCents } from '@/lib/poc-anomalies/source';

type Plan = Extract<CashForecastPlan, { status: 'AVAILABLE' }>;
const HIGH = 74, size = (v: string) => { const c = toCents(v); return Number(c < 0n ? -c : c); };
/** Money in above the line and out below it: the months that happened are solid, the planned ones only drawn on. */
export function MonthsDrawn({ plan, className = '' }: { plan: Plan; className?: string }) {
    const id = useId().replace(/:/g, ''), past = plan.history.slice(-12), all = [...past.map(m => ({ ...m, planned: false })), ...plan.projection.map(m => ({ period: m.period, receipts: m.receipts, payments: m.payments, planned: true }))], most = Math.max(1, ...all.flatMap(m => [size(m.receipts), size(m.payments)])), w = 100 / all.length, tall = (v: string) => size(v) / most * HIGH;
    return <figure className={`m-0 print:break-inside-avoid ${className}`}>
        <svg aria-hidden="true" width="100%" height={HIGH * 2 + 4} className="block overflow-visible">
            <defs>{(['in', 'out'] as const).map(k => <pattern key={k} id={`${id}${k}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="5" fill={`var(--chart-${k})`} /></pattern>)}</defs>
            {all.map((m, i) => (['in', 'out'] as const).map(k => { const h = tall(k === 'in' ? m.receipts : m.payments); return h ? <rect key={`${m.period}${k}`} x={`${i * w + w * 0.14}%`} width={`${w * 0.72}%`} y={k === 'in' ? HIGH - h : HIGH + 4} height={h} fill={m.planned ? `url(#${id}${k})` : `var(--chart-${k})`} stroke={m.planned ? `var(--chart-${k})` : 'none'} strokeWidth="1.5" /> : null; }))}
            <line x1="0" x2="100%" y1={HIGH + 2} y2={HIGH + 2} stroke="var(--ink)" strokeWidth="2" />
            <line x1={`${past.length * w}%`} x2={`${past.length * w}%`} y1="0" y2={HIGH * 2 + 4} stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="4 4" />
        </svg>
        <div aria-hidden="true" className="relative mt-1.5 h-5 text-[13px] text-[var(--muted)]"><span className="absolute left-0">{monthName(all[0].period)}</span><span className="absolute whitespace-nowrap font-semibold text-[var(--ink)]" style={{ left: `${past.length * w}%` }}>Planned</span><span className="absolute right-0 max-sm:hidden">{monthName(all.at(-1)!.period)}</span></div>
        <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-[var(--muted)]"><span className="flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-[var(--chart-in)] print:[print-color-adjust:exact]" />Money in</span><span className="flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-[var(--chart-out)] print:[print-color-adjust:exact]" />Money out</span><span className="sr-only">For {past.length} months that happened and {plan.projection.length} planned ones. The figures are in the table under it.</span></figcaption>
    </figure>;
}
