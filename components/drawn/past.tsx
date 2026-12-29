import type { Past } from '@/lib/drawn/flows';
import { fromCents } from '@/lib/poc-anomalies/source';
import { money } from '@/components/demo/shared';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/**
 * One payment beside everything the same payee was paid before. The heights are true to each other, unlike in the cloth, because how many times
 * larger it is, is the whole point.
 */
export function PastDrawn({ past: p, currency, className = '', high: HIGH = 132 }: { past: Past; currency: string; className?: string; /** In pixels. */ high?: number }) {
    const first = p.before[0].day, span = Math.max(1, p.now.day - first), top = p.now.cents > p.most.cents ? p.now.cents : p.most.cents, tall = (cents: bigint) => Math.max(2, Number(cents * 10_000n / top) / 10_000 * HIGH), x = (d: number) => (d - first) / span * 100, line = HIGH - tall(p.most.cents), /* So many that they would melt into a band stand as thin lines. */ wide = p.before.length > 90 ? 1 : p.before.length > 40 ? 2 : 5;
    return <figure className={`m-0 print:break-inside-avoid ${className}`}>
        <div aria-hidden="true" className="relative ml-1 mr-3" style={{ height: HIGH + 8 }}>
            <span className="absolute inset-x-0 border-t-[1.5px] border-dashed border-[var(--border-strong)]" style={{ top: line + 8 }} />
            <span className="absolute left-0 max-w-[75%] text-[13px] leading-none text-[var(--muted)]" style={{ bottom: tall(p.most.cents) + 6 }}>The most before: <b className="font-semibold tabular-nums text-[var(--ink)]">{money(currency, fromCents(p.most.cents))}</b></span>
            {/* Drawn as SVG, because paper keeps its fills. */}
            <svg width="100%" height={HIGH} className="grow-in absolute inset-x-0 bottom-0 overflow-visible">
                {p.before.map((b, i) => <line key={i} x1={`${x(b.day)}%`} x2={`${x(b.day)}%`} y1={HIGH} y2={HIGH - tall(b.cents)} stroke="var(--chart-out)" strokeWidth={wide} />)}
                <line x1="100%" x2="100%" y1={HIGH} y2={HIGH - tall(p.now.cents)} stroke="var(--need-edge)" strokeWidth="22" /><line x1="100%" x2="100%" y1={HIGH} y2={HIGH - tall(p.now.cents) + 2} stroke="var(--need)" strokeWidth="18" />
            </svg>
        </div>
        <div aria-hidden="true" className="flex justify-between border-t border-[var(--border-strong)] pt-1.5 text-[13px] text-[var(--muted)]"><span>{day(p.before[0].date)}</span><span>This payment</span></div>
        <figcaption className="sr-only">{p.payee} was paid {p.before.length} times before, never more than {money(currency, fromCents(p.most.cents))}. This payment is {money(currency, fromCents(p.now.cents))}.</figcaption>
    </figure>;
}
