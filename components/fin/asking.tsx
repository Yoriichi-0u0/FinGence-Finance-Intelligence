'use client';
import { useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, MessageCircleQuestion, MessageSquareQuote } from 'lucide-react';
import { DemoContext, useDemoProcessing } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { savedRunId } from '@/lib/fin/agent-client';
import { ANSWER_MAX, answersAbout, asksOf, stillToAsk, type TeamAnswer } from '@/lib/fin/asks';
import { whoDid } from '@/lib/history/team';
import { AT } from '@/lib/fin/guide';
import { useFin } from './fin';
import { FinStop } from './round';

/**
 * What Fin asks the team, one question at a time, and what it was told. The questions are chosen and worded by code from the period on
 * screen (lib/fin/asks.ts); the server words them again before it keeps an answer. An answer stands beside a payment and changes nothing.
 */
/** `of`: the person and the business it was read for, so neither the next person nor another business ever sees it. */
type Shared = { of: string; answers: TeamAnswer[] };
let now: Shared | null = null, place: { of: string; business: string } | null = null, asked = 0, users = 0;
const listeners = new Set<() => void>(), put = (next: Shared | null) => { now = next; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
async function read() {
    // Only the latest request counts: a slow reading never puts back what was changed since.
    const mine = ++asked, at = place;
    if (!at) return;
    const r = await fetch(`/api/workspace/answers?business=${encodeURIComponent(at.business)}`, { cache: 'no-store' }).catch(() => null), body = r?.ok ? await r.json().catch(() => null) as { answers?: TeamAnswer[] } | null : null;
    if (body?.answers && mine === asked && at === place) put({ of: at.of, answers: body.answers });
}
const whenSeen = () => { if (document.visibilityState === 'visible') void read(); };
/** What the team told Fin about this business; null while it is not known, and where nobody signs in. */
function useAnswers(c: ProcessingContext | null | undefined): TeamAnswer[] | null {
    const { loading, session } = useWorkspace(), business = !loading && session ? c?.scope?.businessId ?? null : null, of = business && `${session!.email} ${business}`, shared = useSyncExternalStore(subscribe, () => now, () => null);
    useEffect(() => {
        if (!of || !business) return;
        if (users++ === 0) window.addEventListener('focus', whenSeen);
        if (place?.of !== of) { place = { of, business }; void read(); }
        // The next person to sign in on this tab starts with nothing of the last one's.
        return () => { if (--users === 0) { window.removeEventListener('focus', whenSeen); asked++; now = null; place = null; } };
    }, [of, business]);
    return shared && shared.of === of ? shared.answers : null;
}

const useAsks = (c: ProcessingContext | null) => useMemo(() => c ? asksOf(c) : [], [c]);
/** How many questions Fin still has about this period; null while that is not known. */
export function useQuestions(c: ProcessingContext | null): number | null {
    const answers = useAnswers(c), asks = useAsks(c);
    return useMemo(() => answers ? stillToAsk(asks, answers).length : null, [asks, answers]);
}

/** The day it was where the team works, the same day that Fin names (`instructionsFor`), wherever this browser is. */
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuching' });
/** Beside an open payment: what someone in the team said about its payee, who, and when. Nothing when nobody did. */
export function TeamWord({ processingId, item, className = '' }: { processingId: string; item: string; className?: string }) {
    const c = useContext(DemoContext)?.context, here = c?.processingId === processingId ? c : null, answers = useAnswers(here), name = useFin()?.name ?? 'Fin';
    const said = useMemo(() => here && answers?.length && item.startsWith('bank:') ? answersAbout(here, item.slice('bank:'.length), answers) : [], [here, answers, item]);
    return said.length ? <ul aria-label={`What the team told ${name}`} className={`space-y-2 text-[14px] leading-snug text-[var(--muted)] print:hidden ${className}`}>{said.map(a => <li key={a.id} data-told="" className="flex items-start gap-1.5">
        <MessageSquareQuote aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--brand)]" />
        <span className="min-w-0 break-words"><b className="font-semibold text-[var(--ink)]">{whoDid(a)} told {name}</b>, {day(a.at)}: <span className="text-[var(--ink)]">“{a.answer}”</span>{a.about ? <span className="mt-0.5 block text-[13px]">The question then: {a.about}</span> : null}</span>
    </li>)}</ul> : null;
}

const PROBLEM: Record<string, string> = {
    ALREADY_ANSWERED: 'A teammate has just answered this. Their answer is below.', NOT_YOURS: 'Only the person who said it, or an Admin, can change it.', NOT_FOUND: 'This is no longer there. Open the period again.',
    TOO_MANY: 'There are 500 answers for this business, which is the most.', SIGN_IN_REQUIRED: 'Please sign in again.', SESSION_ENDED: 'Please sign in again.',
};
const quiet = 'text-pretty text-[15px] leading-relaxed text-[var(--muted)]', small = 'inline-flex min-h-11 items-center rounded-lg px-2.5 text-[14px] font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:bg-[var(--press-hover)] disabled:opacity-50';
const box = 'mt-2 block w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-[16px] leading-snug';

export function Asking({ c }: { c: ProcessingContext }) {
    const { session } = useWorkspace(), answers = useAnswers(c);
    return session && answers ? <AskingShown c={c} answers={answers} /> : null;
}

/** The card by itself, drawn from what the team said so far. */
export function AskingShown({ c, answers }: { c: ProcessingContext; answers: TeamAnswer[] }) {
    const { savedRun } = useDemoProcessing(), { viewRole } = useWorkspace(), name = useFin()?.name ?? 'Fin', heading = useId(), field = useId(), changeField = useId(), result = useRef<HTMLParagraphElement>(null);
    const [draft, setDraft] = useState({ key: '', words: '' }), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [news, setNews] = useState<string | null>(null), [editing, setEditing] = useState<{ id: string; words: string } | null>(null);
    const asks = useAsks(c), open = stillToAsk(asks, answers);
    // The box it was typed in may be gone, so a keyboard or a screen reader goes on from the line that says what happened.
    useEffect(() => { if (news) result.current?.focus({ preventScroll: true }); }, [news]);
    if (!open.length && !answers.length) return null;
    // What was typed belongs to its question: when a teammate answers that one first, it never ends up under the next.
    const ask = open[0], said = draft.key === ask?.key ? draft.words : '', more = open.length - 1, admin = atLeast(viewRole ?? undefined, 'ADMIN');

    async function send(method: 'POST' | 'PATCH', body: () => Promise<object | string>, done: string): Promise<boolean> {
        const at = place;
        setBusy(true); setProblem(null); setNews(null);
        const what = await body(), r = typeof what === 'string' ? null : await fetch('/api/workspace/answers', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what) }).catch(() => null);
        const got = await r?.json().catch(() => null) as { answers?: TeamAnswer[]; code?: string; reason?: string } | null;
        setBusy(false);
        if (r?.ok && got?.answers) { if (at && at === place) { asked++; put({ of: at.of, answers: got.answers }); } setNews(done); return true; }
        setProblem(typeof what === 'string' ? what : PROBLEM[got?.code ?? ''] ?? got?.reason ?? 'That could not be saved. Please try again.');
        if (got?.code === 'ALREADY_ANSWERED' || got?.code === 'NOT_FOUND') void read();
        return false;
    }
    const answer = async (words: string | null) => {
        if (busy || !ask || (words !== null && words.trim().length < 2)) return;
        const ok = await send('POST', async () => { const run = await savedRunId(c, savedRun ? { id: savedRun.id } : null); return run ? { run, key: ask.key, answer: words && words.trim() } : 'This period is not in History yet. Try again in a moment.'; },
            words === null ? `${name} will not ask that again. Anyone can still answer it below.` : `Saved. ${name} will remember that for the whole team.`);
        if (ok) setDraft({ key: '', words: '' });
    };
    const change = async (id: string, words: string | null) => { if (!busy && await send('PATCH', async () => ({ id, answer: words && words.trim() }), words === null ? `Removed. ${name} will not ask that again.` : 'Saved for the whole team.')) setEditing(null); };

    return <div className="mt-5 [.selvedge+&]:mt-11">{/* It stays when the last question is gone, or Fin would be gone with it while its round goes on. Without a round it draws nothing. */}<FinStop at={AT.question} /><section id="asked" aria-labelledby={heading} data-asking={open.length} className="scroll-mt-24 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><MessageCircleQuestion aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />{ask ? `${name} has a question` : `What the team told ${name}`}{more > 0 ? <span className="text-[15px] font-medium tracking-normal text-[var(--muted)]">and {more} more after it</span> : null}</h2>
        {/* Above the next question, or it would read as if it were about that one. */}
        {news && !problem ? <p ref={result} tabIndex={-1} role="status" className="mt-2 text-[15px] font-medium outline-none">{news}</p> : null}
        {ask ? <form key={ask.key} className="mt-3" onSubmit={e => { e.preventDefault(); void answer(said); }}>
            <label htmlFor={field} className="block max-w-[60ch] text-pretty text-[18px] font-semibold leading-snug">{ask.question}</label>
            <p className={`${quiet} mt-1`} id={`${field}-why`}>{ask.why}</p>
            <textarea id={field} aria-describedby={`${field}-why ${field}-note`} rows={2} value={said} maxLength={ANSWER_MAX} disabled={busy} onChange={e => setDraft({ key: ask.key, words: e.target.value })} placeholder="In your own words" className={box} />
            <div className="mt-3 flex flex-wrap items-center gap-2"><button type="submit" className={primaryButton} disabled={busy || said.trim().length < 2}>Tell {name}</button><button type="button" className={button} disabled={busy} onClick={() => void answer(null)}>Skip</button></div>
            <p id={`${field}-note`} className="mt-2.5 text-[14px] leading-relaxed text-[var(--muted)]">{name} remembers it for the whole team. It closes nothing and changes no figure.</p>
        </form> : null}
        {problem ? <p role="alert" className="mt-3 text-[15px] font-medium text-[var(--warn-ink)]">{problem}</p> : null}
        {answers.length ? <details className={`group ${ask ? 'mt-4 border-t border-[var(--border)] pt-2' : 'mt-1'}`}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[15px] font-medium [&::-webkit-details-marker]:hidden">{ask ? `What the team told ${name} so far` : 'Questions and answers'} · {answers.length}<ChevronDown aria-hidden="true" size={18} className="shrink-0 transition-transform group-open:rotate-180" /></summary>
            <ul className="divide-y divide-[var(--border)]">{answers.map(a => { const may = a.mine || a.open || admin, who = whoDid(a); return <li key={a.id} data-answer={a.answer === null ? 'NONE' : 'SAID'} className="py-3.5">
                <h3 className="text-[15px] leading-snug text-[var(--muted)]">{a.question}</h3>
                {editing?.id === a.id ? <form onSubmit={e => { e.preventDefault(); if (editing.words.trim().length >= 2) void change(a.id, editing.words); }}>
                    <label htmlFor={changeField} className="sr-only">Your answer</label>
                    <textarea id={changeField} autoFocus rows={2} value={editing.words} maxLength={ANSWER_MAX} disabled={busy} onChange={e => setEditing({ id: a.id, words: e.target.value })} className={box} />
                    <div className="mt-2 flex flex-wrap gap-2"><button type="submit" className={primaryButton} disabled={busy || editing.words.trim().length < 2}>Save</button><button type="button" className={button} onClick={() => setEditing(null)}>Cancel</button></div>
                </form> : <>
                    {a.answer === null ? null : <p className="mt-1 break-words text-[16px] font-semibold leading-snug">“{a.answer}”</p>}
                    <p className="mt-0.5 text-[13px] text-[var(--muted)]">{a.answer === null ? `No answer. Set aside by ${who === 'You' ? 'you' : who}` : who === 'You' ? 'You said this' : `${who} said this`}, {day(a.at)}</p>
                    {may ? <div className="-ml-2.5 flex flex-wrap"><button type="button" className={small} disabled={busy} onClick={() => setEditing({ id: a.id, words: a.answer ?? '' })}>{a.answer === null ? 'Answer it' : 'Change'}<span className="sr-only">: {a.question}</span></button>{a.answer === null ? null : <button type="button" className={small} disabled={busy} onClick={() => void change(a.id, null)}>Remove<span className="sr-only">: {a.question}</span></button>}</div> : null}
                </>}
            </li>; })}</ul>
        </details> : null}
    </section></div>;
}
