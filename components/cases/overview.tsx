import Link from 'next/link';
import { PageHeader } from '@/components/ui';
import { CASES, type Case } from '@/lib/cases/list';
import { countOf, GLANCE } from '@/lib/cases/glance';
import { COMPANY } from '@/lib/inbox/company';
import { Shape } from './both-sides';
import { EndMark } from './ending';

const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'], inWords = (n: number) => WORDS[n] ?? String(n), Upper = (n: number) => inWords(n).replace(/^./, x => x.toUpperCase());
const date = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Who and when, said once and honestly. `ahead`: some of the days have not come yet. */
export const madeUpWords = (ahead: boolean) => `${COMPANY.name.replace(/ \(.*/, '')} is made up, and its days go on by themselves${ahead ? ', so some of these days are still to come' : ''}.`;

/** All sixteen at a glance: first those that reach a person, then those that no question is asked about. */
export function CasesPage({ today }: { /** Where the team works. */ today: string }) {
    const alone = CASES.filter(c => GLANCE[c.kind].how === 'ALONE'), reach = CASES.filter(c => GLANCE[c.kind].how !== 'ALONE'), later = countOf('PAPERS');
    return <>
        <PageHeader eyebrow="Use cases" title={`FinGence works out ${inWords(alone.length)} alone. ${Upper(reach.length)} reach a person.`} description={`${Upper(CASES.length)} things that happen in an office. Choose one, and it is told day by day.`} />
        <div className="space-y-10">
            <Cases title={`${Upper(reach.length)} that reach a person`} say={`${Upper(later)} of them end by themselves, once later papers come in.`} cases={reach} />
            <Cases title={`${Upper(alone.length)} that FinGence works out alone`} say="No question is asked. Entries are prepared, and Finance posts them." cases={alone} />
            <p className="max-w-[75ch] text-[15px] leading-relaxed text-[var(--muted)]">{madeUpWords(CASES.some(c => GLANCE[c.kind].day >= today))} Every story is checked anew while you look at it.</p>
        </div>
    </>;
}

function Cases({ title, say, cases }: { title: string; say: string; cases: Case[] }) {
    return <section><div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2"><h2 className="text-[22px] font-bold leading-tight tracking-[-0.015em]">{title}</h2><p className="text-[16px] text-[var(--muted)]">{say}</p>
        <p className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15px] font-medium lg:ml-auto">{[...new Set(cases.map(c => GLANCE[c.kind].how))].map(how => <EndMark key={how} how={how} words />)}</p></div>
        <ol className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">{cases.map(c => { const g = GLANCE[c.kind]; return <li key={c.slug} className="flex min-w-0">
            {/* A short row on a phone, where sixteen cards would be a long way down; its sentence stands on top of the story. */}
            <Link href={`/cases/${c.slug}`} data-case={g.how} className="group grid min-w-0 grow grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 transition-colors hover:border-[var(--ink)] hover:bg-[var(--surface-subtle)] sm:grid-cols-[minmax(0,1fr)_auto] sm:grid-rows-[auto_auto_1fr] sm:items-start sm:p-4">
                <Shape of={g} />
                <span className="flex min-w-0 flex-col-reverse sm:contents"><span className="mt-1 text-[13px] leading-tight text-[var(--muted)] sm:order-3 sm:hidden">{date(g.day)}</span>
                    <span className="text-[16px] font-semibold leading-snug tracking-[-0.01em] group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4 sm:order-3 sm:col-span-2 sm:mt-3 sm:text-[18px]"><span className="mr-2 tabular-nums text-[var(--muted)]">{CASES.indexOf(c) + 1}</span>{c.title}</span></span>
                <span className="flex flex-col items-end gap-1.5 sm:order-2"><EndMark how={g.how} /><span aria-hidden="true" className="hidden text-[13px] leading-none text-[var(--muted)] sm:block">{date(g.day)}</span></span>
                <span className="mt-1 hidden text-pretty text-[15px] leading-snug text-[var(--muted)] sm:order-4 sm:col-span-2 sm:block">{c.shows}</span>
            </Link></li>; })}</ol></section>;
}
