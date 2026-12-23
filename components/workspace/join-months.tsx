'use client';
import { useEffect, useId, useState } from 'react';
import { ArrowRight, Check, Link2, LoaderCircle } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { button, Callout, primaryButton } from '@/components/demo/shared';
import { alsoIn, bookedBefore, bookedElsewhere, defaultStart, joinWith } from '@/lib/history/join';
import { monthsOf, type Piece, type TeamRun } from '@/lib/history/team';
import { plainMessage } from './context';
import { monthName, periodLabel, useOpenRun, useTeamRuns } from './team-runs';

const span = (pieces: Piece[]) => { const m = pieces.flatMap(p => monthsOf(p.run.period)); return `${m[0]}/${m.at(-1)}`; };
const WORDS: Record<string, string> = {
    STORAGE_FULL: 'The team’s storage is full, so the joined period could not be saved. Ask your Admin to make room.',
    JOIN_FAILED: 'The months could not be joined just now. Nothing was changed. Please try again.', SAVE_FAILED: 'The joined period could not be saved. The single months are unchanged. Please try again.',
};
type Refusal = { title: string; next: string | null };
/** A short thread fills the width too; a long one goes on to the next row after six. */
const COLUMNS: Record<number, string> = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5', 6: 'grid-cols-6' };

/**
 * Saved periods that follow each other, on one thread, to become one run without uploading anything again. The person says
 * where it starts; the server decides whether the files really belong together and says why when they do not.
 * `through`: the period on screen, which has to be part of it.
 */
export function JoinMonths({ stretch, through, className = '' }: { stretch: Piece[]; through?: number; className?: string }) {
    const { data, reload } = useTeamRuns(), { open, busy: opening, problem } = useOpenRun(), id = useId(), last = Math.min(through ?? stretch.length - 2, stretch.length - 2);
    const [chosen, setChosen] = useState<number | null>(null), [joining, setJoining] = useState(false), [refusal, setRefusal] = useState<Refusal | null>(null);
    const start = chosen ?? Math.min(defaultStart(stretch), last), taken = stretch.slice(start), busy = joining || !!opening;
    async function join() {
        setJoining(true); setRefusal(null);
        const res = await fetch('/api/processing/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runs: taken.map(p => p.run.id) }) }).catch(() => null);
        const body = await res?.json().catch(() => null) as { id?: string; code?: string; why?: string | null; next?: string | null } | null;
        if (res?.ok && body?.id) {
            const known = data?.runs.find(r => r.id === body.id);
            await open(known ?? { id: body.id, mine: true, by: null }, '/data#results');
            void reload();
        } else setRefusal({ title: body?.why ?? WORDS[body?.code ?? ''] ?? plainMessage(body?.code), next: body?.next ?? null });
        setJoining(false);
    }
    const years = new Set(stretch.flatMap(p => monthsOf(p.run.period)).map(m => m.slice(0, 4))).size > 1;
    return <section aria-labelledby={`${id}-title`} aria-busy={busy} className={`rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-4 sm:p-5 print:hidden ${className}`}>
        <div className="grid items-center gap-x-10 gap-y-5 lg:grid-cols-2">
            <div className="min-w-0">
                <h3 id={`${id}-title`} className="text-balance text-[20px] font-bold leading-snug tracking-[-0.01em]">Make {periodLabel(span(taken))} one period</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-[var(--muted)]">A payment in one month then finds its entry in the next. Nothing is uploaded or read again, and the single periods stay.{taken.some(p => p.run.documents.length > 2) ? ' One bank history is used: the newest that covers every month.' : ''}</p>
            </div>
            <fieldset disabled={busy} className="min-w-0 lg:row-span-2">
                <legend className={last > 0 ? 'mb-1 text-[14px] font-semibold' : 'sr-only'}>{last > 0 ? 'Start from' : 'Periods to join'}</legend>
                <ol className={`grid gap-y-2 ${COLUMNS[Math.min(stretch.length, 6)]}`}>{stretch.map((p, i) => <Knot key={p.run.id} run={p.run} name={`${id}-start`} year={years} first={i === 0} end={i === stretch.length - 1} on={i >= start} tied={i > start} begins={i === start} choose={i <= last && last > 0 ? () => { setChosen(i); setRefusal(null); } : null} />)}</ol>
            </fieldset>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="button" className={`${primaryButton} w-full sm:w-auto`} disabled={busy} onClick={() => void join()}>{busy ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : <Link2 aria-hidden="true" size={16} />}{opening ? 'Opening the period' : joining ? 'Joining' : `Join these ${taken.length}`}</button>
                <p role="status" className="text-[14px] text-[var(--muted)] empty:hidden">{busy ? 'Checking every file again. This can take a minute.' : ''}</p>
            </div>
        </div>
        {refusal ? <Callout role="alert" tone="warn" className="mt-4" title={refusal.title}>{refusal.next ? <p>{refusal.next}</p> : null}</Callout> : null}
        {problem ? <Callout role="alert" tone="warn" className="mt-4" title={problem} /> : null}
    </section>;
}

/** One saved period as a knot on the thread. The thread is whole where periods will be joined, and dashed before the start. */
function Knot({ run, name, year, first, end, on, tied, begins, choose }: { run: TeamRun; name: string; year: boolean; first: boolean; end: boolean; on: boolean; tied: boolean; begins: boolean; choose: (() => void) | null }) {
    const months = monthsOf(run.period), short = (m: string) => monthName(m, { month: 'short' }), whole = 'border-t-4 border-[var(--brand)]', loose = 'border-t-2 border-dashed border-[var(--border-strong)]';
    const body = <>
        <span aria-hidden="true" className="relative grid h-8 w-full place-items-center">
            {first ? null : <span className={`absolute left-0 right-1/2 top-1/2 -translate-y-1/2 ${tied ? whole : loose}`} />}
            {end ? null : <span className={`absolute left-1/2 right-0 top-1/2 -translate-y-1/2 ${on ? whole : loose}`} />}
            <span className={`relative grid size-7 place-items-center rounded-full border-2 transition-colors ${on ? 'border-[var(--brand)] bg-[var(--brand-solid)] text-[var(--on-brand)]' : 'border-[var(--border-strong)] bg-[var(--surface)]'}`}>{on ? <Check size={15} strokeWidth={3} /> : null}</span>
        </span>
        <span className={`block text-center text-[14px] leading-tight ${on ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>{months.length > 1 ? `${short(months[0])} to ${short(months.at(-1)!)}` : short(months[0])}{year ? <span className="block text-[13px] font-normal text-[var(--muted)]">{months.at(-1)!.slice(0, 4)}</span> : null}</span>
    </>;
    return <li className="min-w-0">{choose
        ? <label className="block cursor-pointer rounded-xl py-1.5 hover:bg-[var(--press-hover)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[var(--brand)] has-[:disabled]:cursor-default"><input type="radio" className="sr-only" name={name} checked={begins} onChange={choose} aria-label={periodLabel(run.period)} />{body}</label>
        : <div className="py-1.5">{body}</div>}</li>;
}

/** On Documents, once a period is done: the periods beside it that it can be joined with, or the longer one that already holds it. */
export function JoinFromHere({ processingId }: { processingId: string }) {
    const { data, reload } = useTeamRuns(), { open, busy, problem } = useOpenRun(), known = !!data?.runs.some(r => r.processingId === processingId);
    useEffect(() => {
        // A job saves its run just after it ends, so the list may not have it yet. A few looks, as SavedToHistory does.
        if (known) return;
        let tries = 0;
        const timer = setInterval(() => { if (++tries > 5) clearInterval(timer); else void reload(); }, 2_000);
        return () => clearInterval(timer);
    }, [known, processingId, reload]);
    const run = data?.runs.find(r => r.processingId === processingId);
    if (!data || !run) return null;
    const long = alsoIn(run, data.runs), stretch = joinWith(processingId, data.runs);
    if (long) return <Callout role="note" title={`Also part of ${periodLabel(long.run.period)}`}>
        <p>The team has one run for that whole period. Carry on from it, so work on the same records is not split.</p>
        {long.run.filesKept ? <button type="button" className={`${button} mt-3`} disabled={!!busy} onClick={() => void open(long.run)}>{busy ? 'Opening' : `Open ${periodLabel(long.run.period)}`}</button> : null}
        {problem ? <p role="status" className="mt-2">{problem}</p> : null}
    </Callout>;
    return stretch ? <JoinMonths key={stretch.map(p => p.run.id).join()} stretch={stretch} through={stretch.findIndex(p => p.run.processingId === processingId)} /> : null;
}

/** Beside prepared entries: another run prepares them too, so they could reach the books twice. */
export function BookedTwice({ processingId }: { processingId: string }) {
    const { context } = useDemoProcessing(), { data } = useTeamRuns(), { open, busy, problem } = useOpenRun();
    if (!data || !context || context.processingId !== processingId) return null;
    const long = bookedElsewhere(context, data.runs), short = long ? [] : bookedBefore(context, data.runs), names = short.map(r => periodLabel(r.period));
    if (long) return <Callout role="note" tone="warn" className="mt-3" title={`${periodLabel(long.period)} prepares these entries too`}>
        <p>It holds the same bank statement and ledger, and it may have settled some of these differences. Book the entries from that period only, so nothing is booked twice.</p>
        {long.filesKept ? <button type="button" className={`${button} mt-3 print:hidden`} disabled={!!busy} onClick={() => void open(long, '/reconciliation#reconciliation-outcome')}>{busy ? 'Opening' : 'Open that period'}<ArrowRight aria-hidden="true" size={16} /></button> : null}
        {problem ? <p role="status" className="mt-2">{problem}</p> : null}
    </Callout>;
    return short.length ? <Callout role="note" tone="warn" className="mt-3" title={`${names.length > 3 ? `${names.length} shorter periods inside this one were` : `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} ${names.length > 1 ? 'were' : 'was'}`} processed before`}>
        <p>If their entries are already in your books, leave those out when you book from here.</p>
    </Callout> : null;
}
