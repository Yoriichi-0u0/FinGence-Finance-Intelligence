'use client';
import { useContext, useEffect, useId, useState, useSyncExternalStore } from 'react';
import { CircleCheck, History, UserRound } from 'lucide-react';
import { DemoContext } from '@/components/demo/context';
import { TeamWord } from '@/components/fin/asking';
import { earlierWork } from '@/lib/history/earlier';
import { whoDid } from '@/lib/history/team';
import { choices, workCounts, type Work, type WorkAction } from '@/lib/workspace/work';
import { atLeast, useWorkspace } from './context';
import { periodLabel, useTeamRuns } from './team-runs';

/**
 * Who in the team is handling an open item. One list for the whole tab, read again when the person comes back and every half
 * minute while they look at it, so a teammate's step appears without a reload. It tells people who is on what; it never
 * changes a figure or what FinGence calls open.
 */
let list: Work[] | null = null, watching = 0, sitting = 0, timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const put = (work: Work[]) => { list = work; for (const tell of listeners) tell(); };
const EVERY_MS = 30_000;
async function read() {
    const mine = sitting;
    const res = await fetch('/api/workspace/work', { cache: 'no-store' }).catch(() => null), body = res?.ok ? await res.json().catch(() => null) as { work?: Work[] } | null : null;
    // An answer that comes after the last watcher left belongs to whoever was signed in then.
    if (body?.work && mine === sitting) put(body.work);
}
const whenSeen = () => { if (document.visibilityState === 'visible') void read(); };
function subscribe(tell: () => void) {
    listeners.add(tell);
    return () => { listeners.delete(tell); };
}
export function useWork(): Work[] | null {
    const { loading, session } = useWorkspace(), on = !loading && !!session, work = useSyncExternalStore(subscribe, () => list, () => null);
    useEffect(() => {
        if (!on) return;
        if (watching++ === 0) { void read(); timer = setInterval(whenSeen, EVERY_MS); window.addEventListener('focus', whenSeen); }
        // The next person to sign in on this tab starts with nothing of the last one's.
        return () => { if (--watching === 0) { clearInterval(timer); window.removeEventListener('focus', whenSeen); list = null; sitting++; } };
    }, [on]);
    return on ? work : null;
}

const REFUSED: Record<string, string> = {
    HELD_BY_ANOTHER: 'A teammate has just taken it.', ALREADY_DONE: 'A teammate has just finished it.', NOT_DONE: 'It is already open again.',
    NOT_FOUND: 'This run is not in History yet. Try again in a moment.', SIGN_IN_REQUIRED: 'Please sign in again.',
};
const LABEL: Record<WorkAction, string> = { TAKE: 'I’ll look into it', TAKE_OVER: 'Take over', GIVE_BACK: 'Give back', DONE: 'Mark as done', REOPEN: 'Open again' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const small = 'inline-flex min-h-11 items-center rounded-lg px-2.5 text-[14px] font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:bg-[var(--press-hover)] disabled:opacity-50';

/** For one open item: who has it, and what this person can do about it. Nothing where nobody signs in. */
export function Handling({ processingId, item, names = [item], about, className = '' }: { processingId: string; item: string; /** Every name it may have been noted under before (`namesOf`). */ names?: string[]; about: string; className?: string }) {
    const { viewRole, session } = useWorkspace(), work = useWork(), field = useId();
    const [busy, setBusy] = useState(false), [writing, setWriting] = useState(false), [note, setNote] = useState(''), [problem, setProblem] = useState<string | null>(null);
    if (!session || !work) return null;
    const now = work.find(w => w.processingId === processingId && w.item === item), may = choices(now, atLeast(viewRole ?? undefined, 'ADMIN')).filter(a => now || a === 'TAKE');
    async function act(action: WorkAction) {
        const mine = sitting;
        setBusy(true); setProblem(null);
        const res = await fetch('/api/workspace/work', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ processingId, item, action, ...(action === 'DONE' ? { note: note.trim() } : {}) }) }).catch(() => null);
        const body = await res?.json().catch(() => null) as { work?: Work[]; code?: string } | null;
        setBusy(false);
        if (res?.ok && body?.work) { if (mine === sitting) put(body.work); setWriting(false); setNote(''); return; }
        setProblem(REFUSED[body?.code ?? ''] ?? 'That could not be saved. Please try again.'); void read();
    }
    const name = now ? whoDid(now) : '';
    return <div data-handling={now?.state ?? 'FREE'} className={`text-[14px] leading-snug text-[var(--muted)] print:hidden ${className}`}>
        {now ? <p className="flex items-start gap-1.5">
            {now.state === 'DONE' ? <CircleCheck aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--good)]" /> : <UserRound aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--brand)]" />}
            <span className="min-w-0"><b className="font-semibold text-[var(--ink)]">{now.state === 'DONE' ? `Done by ${name === 'You' ? 'you' : name}` : name === 'You' ? 'You are on this' : now.gone ? `${name} had this and no longer has access` : `${name} is on this`}</b>, {day(now.at)}{now.note ? <span className="mt-1 block break-words text-[var(--muted-strong)]">{now.note}</span> : null}</span>
        </p> : null}
        <TeamWord processingId={processingId} item={item} className="mt-2" />
        <EarlierNotes processingId={processingId} names={names} className="mt-2" />
        {writing && now?.mine && now.state === 'TAKEN' ? <form className="mt-2" onSubmit={e => { e.preventDefault(); if (note.trim()) void act('DONE'); }}>
            <label htmlFor={field} className="block font-semibold text-[var(--ink)]">What did you find?</label>
            <textarea id={field} autoFocus required rows={3} maxLength={300} value={note} onChange={e => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[15px] text-[var(--ink)]" />
            <p className="mt-1 text-[13px]">The team will see this note. Figures and books do not change.</p>
            <div className="-ml-2.5 mt-1 flex flex-wrap"><button type="submit" className={small} disabled={busy || !note.trim()}>Save as done</button><button type="button" className={small} onClick={() => setWriting(false)}>Cancel</button></div>
        </form> : may.length ? <div className={`-ml-2.5 flex flex-wrap ${now ? 'mt-0.5' : ''}`}>{may.map(a => <button key={a} type="button" className={small} disabled={busy} onClick={() => a === 'DONE' ? (setNote(now?.note ?? ''), setWriting(true)) : void act(a)}>{LABEL[a]}<span className="sr-only">: {about}</span></button>)}</div> : null}
        {problem ? <p role="status" className="mt-1 text-[var(--warn-ink)]">{problem}</p> : null}
    </div>;
}

/** The team's notes from the shorter runs this one was joined from; null while anything needed is not there. */
function useEarlier(processingId: string) {
    const c = useContext(DemoContext)?.context, { data } = useTeamRuns(), work = useWork();
    return c && c.processingId === processingId && data && work ? (names: string[]) => earlierWork(c, names, work, data.runs) : null;
}
/** What the team noted on this very record when its month was processed alone. It stays with that run; new work is kept on this one. */
export function EarlierNotes({ processingId, names, className = '' }: { processingId: string; names: string[]; className?: string }) {
    const notes = useEarlier(processingId)?.(names) ?? [];
    return notes.length ? <ul aria-label="Earlier notes" className={`space-y-2 text-[14px] leading-snug text-[var(--muted)] print:hidden ${className}`}>{notes.map(({ work: w, run }) => { const name = whoDid(w); return <li key={`${run.id} ${w.item}`} className="flex items-start gap-1.5">
        <History aria-hidden="true" size={16} className="mt-px shrink-0" />
        <span className="min-w-0">From the run for {periodLabel(run.period)}: <b className="font-semibold text-[var(--ink)]">{w.state === 'DONE' ? `done by ${name === 'You' ? 'you' : name}` : name === 'You' ? 'you were on this' : `${name} was on this`}</b>, {day(w.at)}{w.note ? <span className="mt-1 block break-words text-[var(--muted-strong)]">{w.note}</span> : null}</span>
    </li>; })}</ul> : null;
}
/** On a folded group: how many earlier notes wait inside. */
export function EarlierCount({ processingId, names }: { processingId: string; names: string[][] }) {
    const earlier = useEarlier(processingId), n = earlier ? names.reduce((k, x) => k + earlier(x).length, 0) : 0;
    return n ? <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-[var(--brand-ink)] print:hidden"><History aria-hidden="true" size={14} />{n} earlier {n === 1 ? 'note' : 'notes'}</span> : null;
}

/** How far the team is with one set of documents, in a few words, or nothing. */
export function workWords(work: Work[] | null, processingId: string): string | null {
    if (!work) return null;
    const { taken, done } = workCounts(work, processingId);
    return [taken ? `${taken} being looked into` : '', done ? `${done} done` : ''].filter(Boolean).join(', ') || null;
}
