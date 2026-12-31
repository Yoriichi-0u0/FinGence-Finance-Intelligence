import { Fold } from '@/components/fold';
import { Panel } from '@/components/ui';
import { monthsWords, variance, type FigureLine, type MonthlyFigures } from '@/lib/monthly-figures';
import { fromCents } from '@/lib/poc-anomalies/source';
import { Table, money } from './shared';

const abs = (v: bigint) => v < 0n ? -v : v;
const amount = (currency: string, cents: string | null) => cents === null ? '—' : money(currency, fromCents(BigInt(cents)));

/** One difference in words a person can act on, colored by its effect on cash. */
function Difference({ currency, line, against }: { currency: string; line: Pick<FigureLine, 'direction' | 'actualCents'> & { named?: boolean }; against: string | null }) {
    const v = variance(line, against);
    if (!v) return <span className="text-[var(--muted)]">Not in the budget</span>;
    // Nothing spent, or a name the books spell another way: FinGence cannot tell, so it calls it neither good nor bad.
    if (line.named === false) return <span className="text-[var(--muted)]">No such category in your books</span>;
    if (v.favorable === null) return <span className="text-[var(--muted)]">As planned</span>;
    return <span className={`grid justify-items-end font-semibold ${v.favorable ? 'text-[var(--good-ink)]' : 'text-[var(--bad-ink)]'}`}>
        <span>{money(currency, fromCents(abs(v.cents)))} {v.cents > 0n ? 'more' : 'less'}</span>{v.percent === null ? null : <span className="text-xs font-medium">{v.percent > 0 ? '+' : ''}{v.percent.toFixed(1)}%</span>}
    </span>;
}

/** A budget, or the figures of a management report, beside the cash FinGence verified. */
export function FiguresView({ f, currency }: { f: MonthlyFigures; currency: string }) {
    const budget = f.budgetMonths.length > 0, reported = f.lines.filter(l => l.reportedCents !== null), off = reported.filter(l => l.reportedCents !== l.actualCents);
    const side = (d: 'IN' | 'OUT') => f.totals.find(t => t.direction === d)!, missing = f.lines.filter(l => l.reportedCents === null && f.reportedMonths.length && l.actualCents !== '0');
    const agree = <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted)] sm:px-5">{reported.length - off.length} {reported.length - off.length === 1 ? 'figure agrees' : 'figures agree'} to the cent.{missing.length ? ` The report leaves out ${missing.map(l => l.category).join(', ')}.` : ''} A report may count money on another day than the bank, or under another category.</p>;
    return <>
        {budget ? <div className="mt-5"><Panel sign="compare" title="Budget against actual" eyebrow={`${monthsWords(f.budgetMonths)} · cash that really moved`}>
            <Table caption="Budget against actual cash by category" phone={{ title: 0, sub: 1, value: 3 }} numeric={[1, 2, 3]} columns={['Category', 'Budget', 'Actual', 'Difference']} rows={[
                ...(['IN', 'OUT'] as const).flatMap(d => [
                    ...f.lines.filter(l => l.direction === d).map(l => [l.category, l.budgetCents === null ? '—' : <span key="b"><span className="md:hidden">Budget </span>{amount(currency, l.budgetCents)}</span>, amount(currency, l.actualCents), <Difference key="d" currency={currency} line={l} against={l.budgetCents} />]),
                    ...(side(d).budgetCents === null ? [] : [[<strong key="t">All that was budgeted, money {d === 'IN' ? 'in' : 'out'}</strong>, <strong key="b"><span className="md:hidden">Budget </span>{amount(currency, side(d).budgetCents)}</strong>, <strong key="a">{amount(currency, side(d).actualCents)}</strong>, <Difference key="d" currency={currency} line={side(d)} against={side(d).budgetCents} />],
                        ...(side(d).unbudgetedCents === '0' ? [] : [[`Not in the budget, money ${d === 'IN' ? 'in' : 'out'}`, '—', amount(currency, side(d).unbudgetedCents), amount(currency, side(d).unbudgetedCents)]])]),
                    ...(side(d).unknownCents === '0' ? [] : [[`Budgeted under names your books do not use, money ${d === 'IN' ? 'in' : 'out'}`, amount(currency, side(d).unknownCents), '—', <span key="u" className="text-[var(--muted)]">Not in the total</span>]]),
                ]),
            ]} />
            <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted)] sm:px-5">Green is better for your cash: more in, or less out. Actual is the day the bank had the money, so a bill from last month that was paid this month counts here.</p>
        </Panel></div> : null}
        {f.reportedMonths.length ? <div className="mt-5">{off.length
            // What differs needs a person, so it never waits behind a line.
            ? <Panel sign="report" title="Management report against verified cash" eyebrow={`${monthsWords(f.reportedMonths)} · ${off.length} of ${reported.length} figures do not match`}>
                <Table caption="Reported figures that differ from the verified cash" phone={{ title: 0, sub: 1, value: 3 }} numeric={[1, 2, 3]} columns={['Category', 'Reported', 'Verified', 'Difference']} rows={off.map(l => { const v = variance(l, l.reportedCents)!, name = `${l.category}, ${l.direction === 'IN' ? 'money in' : 'money out'}`; return l.named ? [name, amount(currency, l.reportedCents), amount(currency, l.actualCents), <span key="d" className="font-semibold">{money(currency, fromCents(abs(v.cents)))} {v.cents < 0n ? 'too much reported' : 'too little reported'}</span>] : [name, amount(currency, l.reportedCents), '—', <span key="d" className="text-[var(--muted)]">No such category in your books</span>]; })} />
                {agree}
            </Panel>
            : <Fold sign="report" title="Management report against verified cash" about={monthsWords(f.reportedMonths)} say={`All ${reported.length} figures agree`}>{agree}</Fold>}</div> : null}
    </>;
}
