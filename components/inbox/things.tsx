'use client';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { CircleCheck, LoaderCircle, Sunrise } from 'lucide-react';
import { primaryButton } from '@/components/demo/shared';
import { useThingComments } from '@/components/comments/thing';
import { ClaudeSentences } from '@/components/fin/claude-answer';
import { useFin } from '@/components/fin/fin';
import { FinSays, FinStands } from '@/components/fin/round';
import { whoDid } from '@/lib/history/team';
import type { MorningView, Thing } from '@/lib/workspace/inbox';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const isOver = (t: Thing) => !!t.settledOn || t.notUseful || !!t.explainedBy;
/** One, two or three beside each other where the page has the room, whatever else is open next to it. */
const COLUMNS = ['', 'max-w-[44rem]', '@[40rem]:grid-cols-2', '@[56rem]:grid-cols-3'];
/** Beside each other, what Fin says stands above them all; under each other, right above the card that it stands on. */
const BESIDE = [{}, { className: 'mb-4' }, { tail: '@[40rem]:hidden', className: 'mb-4 @[40rem]:order-first @[40rem]:col-span-full' }, { tail: '@[56rem]:hidden', className: 'mb-4 @[56rem]:order-first @[56rem]:col-span-full' }];
type Doing = { busy: boolean; onUseful: (id: string, useful: boolean) => void };

/**
 * The things Fin said one morning, each to be read in seconds: how much, whose, and the one thing to do. An open record looks like an open
 * payment on Today, because it is one. What is settled or put away steps back to a line. They all stand in the same period, so it is opened once.
 */
export function Things({ morning: m, business, opening, busy, onOpen, onUseful, heading = 'h3', beside, leads }: { /** Fin may lead someone to these: only the newest, so each stands on the page once. */ leads?: boolean; morning: MorningView; /** Whose papers they are, for the comments. */ business?: string | null; /** The run being opened. */ opening: string | null; onOpen: (run: string) => void; heading?: 'h2' | 'h3' | 'h4'; /** Said next to the button that opens the period. */ beside?: ReactNode } & Doing) {
    const still = m.things.filter(t => !isOver(t)), over = m.things.filter(isOver), run = m.run, all = useRef(null as HTMLDivElement | null), mine = useRef(false), put = (id: string, useful: boolean) => { mine.current = true; onUseful(id, useful); };
    // A card that is put away takes the button with it that had the focus. The keyboard goes on from here, not from the top of the page.
    useEffect(() => { if (mine.current && document.activeElement === document.body) all.current?.focus({ preventScroll: true }); mine.current = false; }, [still.length]);
    return <div ref={all} role="group" aria-label="What was new" tabIndex={-1} className="@container space-y-4 outline-none">
        {still.length ? <ul className={`mb-0 grid gap-x-4 last:-mb-4 has-[details[open]]:items-start ${COLUMNS[Math.min(still.length, 3)]}`}>{still.map(t => <Fragment key={t.id}>{leads && t.content.item ? <FinSays as="li" at={[t.content.item]} {...BESIDE[Math.min(still.length, 3)]} /> : null}<Card stands={leads && t.content.item ? <FinStands at={t.content.item} /> : null} t={t} H={heading} busy={busy} onUseful={put} at={business && run && t.content.item ? { business, run, item: t.content.item } : null} /></Fragment>)}</ul> : null}
        {(run && still.length) || beside ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {run && still.length ? <button type="button" className={`${primaryButton} print:hidden`} disabled={!!opening} onClick={() => onOpen(run)}>{opening === run ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : null}Open the period</button> : null}{beside}</div> : null}
        {over.length ? <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]">{over.map(t => <Over key={t.id} t={t} busy={busy} onUseful={put} />)}</ul> : null}
    </div>;
}

/** The amount is what one looks for, so it stands on its own line. The words and their order stay the record's name. */
function Title({ children }: { children: string }) {
    const cut = /^([A-Z]{3} [\d,]+\.\d{2})( .+)$/.exec(children);
    return cut ? <><span className="block text-[27px] font-bold leading-tight tracking-[-0.02em] tabular-nums">{cut[1]}</span><span className="mt-0.5 block text-pretty text-[15px] font-medium leading-snug">{cut[2]}</span></> : <span className="block text-[17px] font-semibold leading-snug">{children}</span>;
}

function Card({ t, H, busy, onUseful, at, stands }: { /** Fin, while it stands on this card. */ stands?: ReactNode; t: Thing; H: 'h2' | 'h3' | 'h4'; /** Where its comments are kept. */ at: { business: string; run: string; item: string } | null } & Doing) {
    const talk = useThingComments(at, t.content), name = useFin()?.name ?? 'Fin', c = t.content, open = t.kind === 'OPEN', edge = open ? 'border-[var(--need-edge)]' : 'border-[var(--brand-line)]', rule = open ? 'border-[var(--on-need)]' : 'border-[var(--border)]';
    return <li data-thing={t.kind} className="mb-4 flex min-w-0 flex-col">{stands}<div className={`flex min-w-0 grow flex-col overflow-hidden rounded-2xl border-2 ${edge} ${open ? 'bg-[var(--need)] text-[var(--on-need)] print:border-[1.5px] print:border-[var(--ink)]' : 'bg-[var(--surface)]'}`}>
        <div className="grow p-4 [overflow-wrap:anywhere] sm:px-5">
            {c.asked ? <p className="mb-1 text-[14px] leading-snug text-[var(--muted)]">{c.asked.by ? `${whoDid({ by: c.asked.by, mine: false })} asked ${name}` : `The team asked ${name}`}: “{c.asked.said}”</p> : null}
            <H><Title>{c.title}</Title></H>
            {open ? c.end ? <p className={`mt-3 text-pretty border-t-[1.5px] pt-3 text-[17px] font-semibold leading-snug ${rule}`}>{c.end.kind === 'ASK' ? 'Find: ' : ''}{c.end.text}</p> : null
                : <p className={`mt-3 text-pretty border-t-[1.5px] pt-3 text-[17px] leading-snug ${rule}`}><ClaudeSentences sentences={c.sentences} plain /></p>}
        </div>
        <div data-thing-comments={talk?.count} className={`border-t-2 bg-[var(--surface)] text-[var(--ink)] ${open && c.sentences.length ? '' : 'print:hidden'} ${edge}`}><div className="relative min-h-11">
            {open && c.sentences.length ? <details data-fold=""><summary className={`min-h-11 cursor-pointer content-center py-2 pl-4 ${talk ? 'pr-[11.5rem] sm:pr-48' : 'pr-28'} [overflow-wrap:anywhere] text-[14px] font-semibold underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 sm:pl-5`}>What {name} saw<span className="sr-only"> in {c.title}</span></summary>
                <div className="px-4 pb-4 pt-1 sm:px-5"><p className="text-pretty text-[16px] leading-relaxed"><ClaudeSentences sentences={c.sentences} /></p>{c.by ? <p className="mt-2 text-[14px] leading-snug text-[var(--muted)]">Written by {c.by}, checked by FinGence.</p> : null}</div></details> : null}
            <div className="absolute right-0 top-0 flex print:hidden">{talk?.start}<button type="button" className="inline-flex min-h-11 items-center pl-2.5 pr-4 text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] focus-visible:-outline-offset-4 sm:pr-5" disabled={busy} onClick={() => onUseful(t.id, false)}>Not useful<span className="sr-only">: {c.title}</span></button></div></div>
            {talk?.body ? <div className="print:hidden">{talk.body}</div> : null}
        </div>
    </div></li>;
}

function Over({ t, busy, onUseful }: { t: Thing } & Doing) {
    return <li data-thing={t.kind} data-over="" className="flex flex-wrap items-center justify-between gap-x-6 px-4 py-2.5 sm:px-5">
        <p className="min-w-0 py-1 text-[15px] leading-snug text-[var(--muted-strong)] [overflow-wrap:anywhere]"><span className="block">{t.content.title}</span>
            {t.settledOn ? <span className="mt-0.5 flex items-start gap-1.5 text-[14px] font-medium text-[var(--good-ink)]"><CircleCheck aria-hidden="true" size={16} className="mt-px shrink-0" />Settled since: it was no longer open in the papers of {day(t.settledOn)}.</span> : t.explainedBy ? <span data-explained="" className="mt-0.5 flex items-start gap-1.5 text-[14px] font-medium text-[var(--good-ink)]"><CircleCheck aria-hidden="true" size={16} className="mt-px shrink-0" />{t.explainedBy === 'You' ? 'Normal, you said.' : `Normal, says ${t.explainedBy}.`} Anyone can ask again in its period.</span> : <span className="mt-0.5 block text-[14px] text-[var(--muted)]">Put away as not useful.</span>}</p>
        {t.settledOn || (t.explainedBy && !t.notUseful) ? null : <button type="button" className="-mx-3 inline-flex min-h-11 items-center rounded-xl px-3 text-[14px] font-semibold underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 print:hidden" disabled={busy} onClick={() => onUseful(t.id, true)}>Bring it back<span className="sr-only">: {t.content.title}</span></button>}
    </li>;
}

/** What there is to say about the newest papers when they hold nothing new, in one row, with the one thing one can do about it. */
export function MorningLine({ busy, children, action }: { busy: boolean; children: ReactNode; action: ReactNode }) {
    const Icon = busy ? LoaderCircle : Sunrise;
    return <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 rounded-2xl border border-[var(--brand-line)] bg-[var(--surface)] px-4 py-3 sm:px-5">
        <p role="status" data-morning-line className="flex min-w-0 flex-1 basis-64 items-start gap-3 text-pretty text-[16px] leading-snug"><Icon aria-hidden="true" size={20} className={`mt-px shrink-0 text-[var(--brand)] ${busy ? 'animate-spin' : ''}`} /><span className="min-w-0">{children}</span></p>{action}
    </div>;
}
