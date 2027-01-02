'use client';
/**
 * Three levels of loudness, so the eye goes to what matters.
 * 1. Needs you: coral strips right under the yellow band, as wide as the page, with a count and one button. What is wrong stands before them, black with a hazard edge.
 * 2. Tiles: each says one thing.
 * 3. Routine: a tick and grey text on one line, for what is already fine.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Sign, type SignName } from '@/components/signs';
import { button, nextButton } from './shared';

export type NeedsItem = { level: 'attention' | 'caution'; count?: string; title: string; detail: string; href: string; verb: string; sign?: SignName };

/** One strip for each thing, most serious first. A jump within the page is a plain link, so it works every time it is tapped. */
export function NeedStrips({ items, label }: { items: NeedsItem[]; label?: string }) {
    return <ul aria-label={label}>{[...items].sort((a, b) => Number(b.level === 'attention') - Number(a.level === 'attention')).map(n => { const To = n.href.startsWith('#') ? 'a' : Link, wrong = n.level === 'attention'; return <li key={n.title} className={`wide-ground selvedge ${wrong ? 'flat-black pt-2 [--ground:var(--attention)]' : 'flat-coral [--ground:var(--need)]'}`}>{wrong ? <span aria-hidden="true" className="hazard print:hidden" /> : null}
        <To href={n.href} className="group flex min-h-20 flex-wrap items-center gap-x-5 gap-y-3 py-5 focus-visible:outline-current sm:flex-nowrap sm:gap-x-7">
            {n.count ? <b className="shrink-0 text-[46px] font-extrabold leading-none tracking-[-0.05em] tabular-nums sm:text-[62px]">{n.count}</b> : <Sign name={n.sign ?? (wrong ? 'problem' : 'unknown')} size={52} />}{' '}
            <span className="min-w-0 flex-1 basis-52"><b className="block text-[21px] font-bold leading-tight tracking-[-0.025em] sm:text-[26px]">{n.title}</b> <span className="block text-pretty text-[16px] leading-snug sm:text-[17px]">{n.detail}</span></span>{' '}
            <span className={`${wrong ? button : nextButton} whitespace-nowrap max-sm:w-full`}>{n.verb}<ArrowRight aria-hidden="true" size={20} className="transition-transform group-hover:translate-x-1" /></span>
        </To>
    </li>; })}</ul>;
}

/** What a person must act on, under the band (`needs` of PageHeader). Nothing to act on: nothing is drawn. */
export function NeedsYou({ items }: { items: NeedsItem[] }) {
    // No number in the heading: each strip has its own, and how many strips there are is nobody's question.
    return items.length ? <section aria-labelledby="needs-you"><h2 id="needs-you" className="sr-only">Needs you</h2><NeedStrips items={items} /></section> : null;
}

/** One payment that needs a person, with room for why: who and how much on coral, and in the white part what stands out and what can be done. */
export function NeedCard({ who, when, amount, tag, children }: { who: ReactNode; when: ReactNode; amount: ReactNode; tag?: ReactNode; children: ReactNode }) {
    return <div className="need-box">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2 bg-[var(--need)] px-4 py-4 text-[var(--on-need)] sm:px-6 sm:py-5 print:border-b print:border-[var(--ink)]">
            <div className="min-w-0 flex-[1_1_12rem]"><p className="text-[22px] font-bold leading-tight tracking-[-0.025em] sm:text-[28px]">{who}</p><p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] font-medium sm:text-[16px]">{when}{tag}</p></div>
            <p className="whitespace-nowrap text-[32px] font-extrabold leading-none tracking-[-0.045em] tabular-nums min-[420px]:text-[38px] sm:text-[54px]">{amount}</p>
        </div>
        <div className="flat-white border-t-[3px] border-[var(--need-edge)] px-4 py-4 sm:px-6 sm:py-5 print:border-0">{children}</div>
    </div>;
}

/** What needs a person inside a table: its words on the same coral. On paper the words are enough. */
export const NeedsMark = ({ children }: { children: ReactNode }) => <span data-needs-mark="" className="inline-block bg-[var(--need)] px-2 py-1 font-semibold leading-snug text-[var(--on-need)] ring-2 ring-inset ring-[var(--need-edge)] print:inline print:p-0 print:font-normal print:text-[var(--ink)] print:ring-0">{children}</span>;

/** What is already fine: a tick and one quiet line each, with the detail one click away. */
export function RoutineLine({ label, items, more }: { label: string; items: ReactNode[]; more?: ReactNode }) {
    return <section aria-label={label} className="card flex flex-wrap items-center gap-x-7 gap-y-2 rounded-2xl px-4 py-3.5 text-[15px] text-[var(--routine)] sm:px-6">
        {items.map((it, i) => <span key={i} className="flex items-center gap-2"><Check aria-hidden="true" size={16} strokeWidth={2.75} className="shrink-0 text-[var(--tick)]" />{it}</span>)}
        {more ? <span className="sm:ml-auto">{more}</span> : null}
    </section>;
}
