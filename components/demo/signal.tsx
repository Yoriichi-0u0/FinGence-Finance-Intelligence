'use client';
/**
 * Signal ledger: three levels of loudness, so the eye goes to what matters.
 * 1. Needs you: solid attention or caution cards, a count and a verb. Only what a person must act on.
 * 2. Headline: one ledger-navy band with the period's key figures and the report.
 * 3. Routine: a green tick and grey text on one line, for what is already fine.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Check, TriangleAlert } from 'lucide-react';

export type NeedsItem = { level: 'attention' | 'caution'; count?: string; title: string; detail: string; href: string; verb: string };

const SOLID = {
    attention: { card: 'bg-[var(--attention)] text-[var(--on-solid)] print:border-2 print:border-[var(--attention)] print:text-[var(--ink)]', verb: 'bg-[var(--on-solid)] text-[var(--on-need)]' },
    caution: { card: 'bg-[var(--need)] text-[var(--on-need)] shadow-[inset_0_0_0_2px_var(--need-edge)]', verb: 'bg-[var(--on-need)] text-[var(--on-solid)] print:text-[var(--ink)]' },
};

/** The items a person must act on, most serious first. Nothing to act on: nothing is drawn. A jump within the page is a plain link, so it works every time it is tapped. */
export function NeedsYou({ items }: { items: NeedsItem[] }) {
    if (!items.length) return null;
    const sorted = [...items].sort((a, b) => (a.level === b.level ? 0 : a.level === 'attention' ? -1 : 1));
    return <section aria-labelledby="needs-you" className="mb-6">
        {/* No number here: each card has its own, and how many cards there are is nobody's question. */}
        <h2 id="needs-you" className="level-label mb-2.5 text-[var(--ink)]">Needs you</h2>
        <ul className={`grid gap-3 ${items.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {sorted.map((it, i) => { const To = it.href.startsWith('#') ? 'a' : Link; return <li key={it.title} className="rise-in" style={{ animationDelay: `${i * 60}ms` }}>
                <To href={it.href} className={`group flex h-full min-h-24 items-center gap-4 rounded-[18px] px-4 py-4 transition-transform hover:-translate-y-0.5 focus-visible:outline-[var(--ink)] sm:gap-5 sm:px-5 ${SOLID[it.level].card}`}>
                    {it.count ? <span className="shrink-0 text-[40px] font-extrabold leading-none tracking-[-0.035em] tabular-nums sm:text-[48px]">{it.count}</span>
                        : <TriangleAlert aria-hidden="true" size={34} className="shrink-0" />}
                    <span className="min-w-0 flex-1">
                        <span className="block text-[17px] font-bold leading-snug">{it.title}</span>
                        <span className="mt-0.5 block text-[14px] leading-snug">{it.detail}</span>
                    </span>
                    <span className={`hidden shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-[15px] font-bold sm:inline-flex ${SOLID[it.level].verb}`}>{it.verb}<ArrowRight aria-hidden="true" size={16} className="transition-transform group-hover:translate-x-0.5" /></span>
                    <ArrowRight aria-hidden="true" size={20} className="shrink-0 sm:hidden" />
                </To>
            </li>; })}
        </ul>
    </section>;
}

export type Figure = { label: string; value: string; detail?: string };

/** What is already fine: a tick and one quiet line each, with the detail one click away. */
export function RoutineLine({ label, items, more }: { label: string; items: ReactNode[]; more?: ReactNode }) {
    return <section aria-label={label} className="flex flex-wrap items-center gap-x-7 gap-y-2 border-y border-[var(--border)] py-3 text-[15px] text-[var(--routine)]">
        {items.map((it, i) => <span key={i} className="flex items-center gap-2"><Check aria-hidden="true" size={16} strokeWidth={2.75} className="shrink-0 text-[var(--tick)]" />{it}</span>)}
        {more ? <span className="sm:ml-auto">{more}</span> : null}
    </section>;
}
