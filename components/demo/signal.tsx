'use client';
/**
 * Signal ledger: three levels of loudness, so the eye goes to what matters.
 * 1. Needs you: solid yellow cards on the band under the title, with a sign, a count and one dark button. Only what a person must act on.
 * 2. Sections: white, each with its title.
 * 3. Routine: a green tick and grey text on one line, for what is already fine.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Sign, type SignName } from '@/components/signs';

export type NeedsItem = { level: 'attention' | 'caution'; count?: string; title: string; detail: string; href: string; verb: string; sign?: SignName };

const SOLID = {
    attention: { card: 'bg-[var(--attention)] text-[var(--on-solid)] print:border-2 print:border-[var(--attention)] print:text-[var(--ink)]', verb: 'bg-[var(--on-solid)] text-[var(--on-need)]' },
    caution: { card: 'bg-[var(--need)] text-[var(--on-need)]', verb: 'bg-[var(--on-need)] text-[var(--on-solid)]' },
};

/** The items a person must act on, most serious first, on the band under the title (`needs` of PageHeader). Nothing to act on: nothing is drawn. A jump within the page is a plain link, so it works every time it is tapped. */
export function NeedsYou({ items }: { items: NeedsItem[] }) {
    if (!items.length) return null;
    const sorted = [...items].sort((a, b) => (a.level === b.level ? 0 : a.level === 'attention' ? -1 : 1));
    return <section aria-labelledby="needs-you" className="mt-4 sm:mt-5">
        {/* No number here: each card has its own, and how many cards there are is nobody's question. */}
        <h2 id="needs-you" className="sr-only">Needs you</h2>
        <ul className={`grid gap-3 sm:gap-x-5 ${items.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {sorted.map((it, i) => { const To = it.href.startsWith('#') ? 'a' : Link; return <li key={it.title} className="rise-in" style={{ animationDelay: `${i * 60}ms` }}>
                <To href={it.href} className={`group flex h-full flex-wrap items-center gap-x-4 gap-y-3 need-box rounded-3xl p-4 focus-visible:-outline-offset-8 focus-visible:outline-current sm:gap-x-6 sm:px-7 sm:py-5 ${SOLID[it.level].card}`}>
                    <Sign name={it.sign ?? (it.level === 'attention' ? 'problem' : 'unknown')} size={60} className="max-sm:size-11" />
                    <span className="min-w-0 flex-1 basis-48">
                        <span className="block text-[20px] font-bold leading-tight sm:text-[24px]">{it.count ? `${it.count} ` : ''}{it.title}</span>
                        <span className="mt-1 block text-pretty text-[15px] leading-snug sm:text-[16px]">{it.detail}</span>
                    </span>
                    <span className={`inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-semibold max-sm:w-full print:hidden ${SOLID[it.level].verb}`}>{it.verb}<ArrowRight aria-hidden="true" size={18} className="transition-transform group-hover:translate-x-0.5" /></span>
                </To>
            </li>; })}
        </ul>
    </section>;
}

/** One thing that needs a person, with room for why: who and how much on yellow, and under it what stands out and what can be done. */
export function NeedCard({ sign = 'unknown', who, when, amount, tag, children }: { sign?: SignName; who: ReactNode; when: ReactNode; amount: ReactNode; tag?: ReactNode; children: ReactNode }) {
    return <div className="card need-box overflow-hidden rounded-3xl">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 bg-[var(--need)] px-4 py-3.5 text-[var(--on-need)] sm:gap-x-5 sm:px-6 sm:py-4 print:border-b print:border-[var(--ink)]">
            <Sign name={sign} size={52} className="max-sm:size-10" />
            <div className="min-w-0 flex-[1_1_9rem]"><p className="text-[19px] font-bold leading-tight sm:text-[23px]">{who}</p><p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] sm:text-[15px]">{when}{tag}</p></div>
            <p className="ml-auto whitespace-nowrap text-[23px] font-extrabold tracking-[-0.03em] tabular-nums sm:text-[34px]">{amount}</p>
        </div>
        <div className="px-4 py-4 sm:px-6">{children}</div>
    </div>;
}

/** What needs a person inside a table: its words on the same yellow. On paper the words are enough. */
export const NeedsMark = ({ children }: { children: ReactNode }) => <span data-needs-mark="" className="inline-block bg-[var(--need)] px-2 py-1 font-semibold leading-snug text-[var(--on-need)] ring-2 ring-inset ring-[var(--need-edge)] print:inline print:p-0 print:font-normal print:text-[var(--ink)] print:ring-0">{children}</span>;

export type Figure = { label: string; value: string; detail?: string };

/** What is already fine: a tick and one quiet line each, with the detail one click away. */
export function RoutineLine({ label, items, more }: { label: string; items: ReactNode[]; more?: ReactNode }) {
    return <section aria-label={label} className="card flex flex-wrap items-center gap-x-7 gap-y-2 rounded-2xl px-4 py-3.5 text-[15px] text-[var(--routine)] sm:px-6">
        {items.map((it, i) => <span key={i} className="flex items-center gap-2"><Check aria-hidden="true" size={16} strokeWidth={2.75} className="shrink-0 text-[var(--tick)]" />{it}</span>)}
        {more ? <span className="sm:ml-auto">{more}</span> : null}
    </section>;
}
