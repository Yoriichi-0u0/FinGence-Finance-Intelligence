'use client';
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { BellRing, CircleSlash, Eye, StickyNote, Target } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { TypingDots } from '@/components/waiting';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { savedRunId } from '@/lib/fin/agent-client';
import type { Hit } from '@/lib/fin/watch';
import { newestFirst, resultWords, watched, watchNote } from '@/lib/fin/watch-view';
import { whoDid } from '@/lib/history/team';
import { SAID_MAX, TOLD_MAX, type Told } from '@/lib/workspace/told';
import { useFin } from './fin';

/**
 * What the team asked Fin to watch. A sentence is read once by the AI, on the server; what it finds in the period on screen is worked out
 * here by code, every time. The card always shows the rule in words of its own, so a wrong reading is seen at once.
 */
type Shared = { told: Told[]; reads: boolean };
let now: Shared | null = null, sitting = 0, users = 0;
const listeners = new Set<() => void>(), put = (next: Shared | null) => { now = next; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
async function read() {
    const mine = sitting, r = await fetch('/api/workspace/told', { cache: 'no-store' }).catch(() => null), body = r?.ok ? await r.json().catch(() => null) as Shared | null : null;
    if (body && mine === sitting) put(body);
}
export function useTold(): Shared | null {
    const { loading, session } = useWorkspace(), on = !loading && !!session, shared = useSyncExternalStore(subscribe, () => now, () => null);
    useEffect(() => {
        if (!on) return;
        if (users++ === 0) void read();
        const again = () => { if (document.visibilityState === 'visible') void read(); };
        window.addEventListener('focus', again);
        // The next person to sign in on this tab starts with nothing of the last one's.
        return () => { window.removeEventListener('focus', again); if (--users === 0) { sitting++; now = null; } };
    }, [on]);
    return on ? shared : null;
}
export function useWatchNote(c: ProcessingContext) { const shared = useTold(), name = useFin()?.name; return useMemo(() => shared ? watchNote(watched(shared.told, c), name) : null, [shared, c, name]); }

const PROBLEM: Record<string, string> = {
    NOT_READ: 'Claude cannot be reached right now, so nothing was saved. Try again in a minute.', TOO_MANY: `Fin watches ${TOLD_MAX} things at most. Remove one first.`, AI_OFF: 'AI is turned off for your organization.',
    PROCESSING_PAUSED: 'Processing is paused right now.', SIGN_IN_REQUIRED: 'Please sign in again.', SESSION_ENDED: 'Please sign in again.', NOT_YOURS: 'Only the person who added it, or an Admin, can remove it.',
};
const quiet = 'text-pretty text-[15px] leading-relaxed text-[var(--muted)]', small = 'inline-flex min-h-11 items-center rounded-lg px-2.5 text-[14px] font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:bg-[var(--press-hover)] disabled:opacity-50';
const EXAMPLES = ['Tell me if a payment is above 10,000', 'Warn me if rent is not paid by the 14th', 'Tell me when we pay someone new'];
const dayWords = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), monthWords = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Up to this many finds stand open; more wait behind one line, newest first. */
const SHOWN = 3;

function Hits({ hits, currency }: { hits: Hit[]; currency: string }) {
    const line = (h: Hit, i: number) => <li key={h.recordId ?? `${h.month} ${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-[15px]">
        <span className="min-w-0">{h.date ? dayWords(h.date) : monthWords(h.month)}{h.payee ? <span className="text-[var(--muted)]"> · {h.payee}</span> : null}</span>
        {h.amount ? <b className="whitespace-nowrap font-semibold tabular-nums">{currency} {h.amount.replace(/\B(?=(\d{3})+(?!\d)\.?)/g, ',')}</b> : null}
    </li>;
    const all = <ul className="mt-1 divide-y divide-[var(--border)]">{newestFirst(hits).map(line)}</ul>;
    return hits.length > SHOWN ? <details><summary className="min-h-11 cursor-pointer content-center text-[14px] font-medium">Show all {hits.length}, newest first</summary>{all}</details> : all;
}

export function Watching({ c }: { c: ProcessingContext }) {
    const { savedRun } = useDemoProcessing(), { session, viewRole } = useWorkspace(), shared = useTold(), name = useFin()?.name ?? 'Fin', heading = useId(), field = useId(), goalField = useId();
    const [said, setSaid] = useState(''), [goal, setGoal] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null), [news, setNews] = useState<string | null>(null);
    const list = useMemo(() => shared ? watched(shared.told, c) : [], [shared, c]);
    if (!session || !shared) return null;
    const { told, reads } = shared, notes = told.filter(t => t.kind === 'NOTE'), theGoal = told.find(t => t.kind === 'GOAL'), may = reads && session.ai.enabled && !session.processing.paused, currency = c.scope?.currency ?? '';

    async function send(what: string, init: () => Promise<Response | null>): Promise<Told[] | null> {
        const mine = sitting;
        setBusy(what); setProblem(null); setNews(null);
        const r = await init().catch(() => null), body = await r?.json().catch(() => null) as { told?: Told[]; code?: string; reason?: string } | null;
        setBusy(null);
        if (r?.ok && body?.told) { if (mine === sitting) put({ told: body.told, reads }); return body.told; }
        setProblem(PROBLEM[body?.code ?? ''] ?? body?.reason ?? 'That could not be saved. Please try again.'); return null;
    }
    const tell = (kind: 'GOAL' | 'WATCH', text: string, run: string | null) => fetch('/api/workspace/told', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, said: text, run }) });
    async function add(text: string) {
        const words = text.trim();
        if (words.length < 3 || busy) return;
        const before = new Set(told.map(t => t.id)), after = await send('WATCH', async () => { const run = await savedRunId(c, savedRun ? { id: savedRun.id } : null); if (!run) return new Response(JSON.stringify({ reason: 'This period is not in History yet. Try again in a moment.' }), { status: 409 }); return tell('WATCH', words, run); });
        const fresh = after?.find(t => !before.has(t.id));
        if (!fresh) return;
        setSaid(''); setNews(fresh.rule ? `${name} watches this from now on, in every period.` : `Code cannot check this one: no rule fits it, or it names something that is not in this period. ${name} keeps it in mind when you ask a question.`);
    }
    const drop = (t: Told) => void send(t.id, () => fetch(`/api/workspace/told?id=${t.id}`, { method: 'DELETE' }));
    const mayDrop = (t: Told) => t.mine || atLeast(viewRole ?? undefined, 'ADMIN'), remove = (t: Told, about: string) => mayDrop(t) ? <button type="button" className={`${small} -mr-2.5 shrink-0`} disabled={!!busy} onClick={() => drop(t)}>Remove<span className="sr-only"> {about}</span></button> : null;
    const by = (t: Told) => <>“{t.said}”, {whoDid(t) === 'You' ? 'you said' : `said ${whoDid(t)}`}</>;

    return <section id="watched" aria-labelledby={heading} className="mt-5 scroll-mt-24 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><Eye aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />What {name} watches for the team</h2>

        {goal === null ? <div className="mt-2 flex items-center justify-between gap-3">
            <p className={`${quiet} flex min-w-0 items-start gap-2`}><Target aria-hidden="true" size={18} className="mt-[3px] shrink-0 text-[var(--brand)]" /><span>{theGoal ? <><b className="font-semibold text-[var(--ink)]">Goal:</b> {theGoal.said}</> : 'No goal yet, such as “Close March with nothing unexplained”.'}</span></p>
            <span className="flex shrink-0"><button type="button" className={small} disabled={!!busy} onClick={() => setGoal(theGoal?.said ?? '')}>{theGoal ? 'Change' : 'Set a goal'}</button>{theGoal ? remove(theGoal, 'the goal') : null}</span>
        </div> : <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (goal.trim().length >= 3) void send('GOAL', () => tell('GOAL', goal.trim(), null)).then(ok => { if (ok) setGoal(null); }); }}>
            <span className="min-w-0 flex-1 basis-64"><label htmlFor={goalField} className="block text-[14px] font-semibold">The team’s goal</label><input id={goalField} autoFocus value={goal} maxLength={SAID_MAX} onChange={e => setGoal(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[16px]" /></span>
            <button type="submit" className={primaryButton} disabled={!!busy || goal.trim().length < 3}>Save</button><button type="button" className={button} onClick={() => setGoal(null)}>Cancel</button>
        </form>}

        {list.length || notes.length ? <ul className="mt-3 divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {list.map(({ told: t, words, result }) => { const n = result.status === 'CHECKED' ? result.hits.length : 0; return <li key={t.id} data-watch={result.status} className="py-3.5">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                        {n ? <BellRing aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--warn-ink)]" /> : result.status === 'NOT_HERE' ? <CircleSlash aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--muted)]" /> : <Eye aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--brand)]" />}
                        <div className="min-w-0"><h3 className="text-[16px] font-semibold leading-snug">{words}</h3><p className={`mt-0.5 text-[15px] ${n ? 'font-semibold text-[var(--warn-ink)]' : 'text-[var(--muted)]'}`}>{resultWords(result)}</p><p className="mt-0.5 text-[13px] text-[var(--muted)]">{by(t)}</p></div>
                    </div>{remove(t, words)}
                </div>
                {result.status === 'CHECKED' && n ? <div className="sm:pl-[30px]"><Hits hits={result.hits} currency={currency} /></div> : null}
                {result.status === 'CHECKED' && result.note ? <p className="mt-1 text-[14px] text-[var(--warn-ink)] sm:pl-[30px]">{result.note}</p> : null}
            </li>; })}
            {notes.map(t => <li key={t.id} data-watch="NOTE" className="flex items-start justify-between gap-3 py-3.5"><div className="flex min-w-0 items-start gap-2.5"><StickyNote aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--muted)]" /><div><p className="text-[16px] leading-snug">{t.said}</p><p className="mt-0.5 text-[13px] text-[var(--muted)]">A note{t.mine ? ' of yours' : ` from ${whoDid(t)}`}. Code cannot check it; {name} keeps it in mind for your questions.</p></div></div>{remove(t, 'this note')}</li>)}
        </ul> : null}

        {may ? <form className="mt-4 border-t border-[var(--border)] pt-4" onSubmit={e => { e.preventDefault(); void add(said); }}>
            <label htmlFor={field} className="block text-[16px] font-semibold">Tell {name} what to watch for</label>
            <div className="mt-2 flex flex-wrap gap-2"><input id={field} value={said} maxLength={SAID_MAX} disabled={busy === 'WATCH'} onChange={e => setSaid(e.target.value)} placeholder="In your own words" className="min-h-11 min-w-0 flex-1 basis-64 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[16px]" /><button type="submit" className={primaryButton} disabled={!!busy || said.trim().length < 3}>Watch this</button></div>
            {busy === 'WATCH' ? <p role="status" className="mt-3 flex items-center gap-2 text-[15px] text-[var(--muted)]"><TypingDots />{name} is reading your sentence</p> : list.length + notes.length ? null : <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map(x => <button key={x} type="button" className="min-h-11 rounded-full border border-[var(--border-strong)] px-4 text-left text-[14px] hover:bg-[var(--press-hover)]" onClick={() => setSaid(x)}>{x}</button>)}</div>}
        </form> : null}
        {problem ? <p role="alert" className="mt-3 text-[15px] font-medium text-[var(--warn-ink)]">{problem}</p> : news ? <p role="status" className="mt-3 text-[15px] font-medium">{news}</p> : null}
    </section>;
}
