'use client';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircleCheck, History, UserRound } from 'lucide-react';
import { CommentBox, CommentList, usePaymentComments } from '@/components/comments/comments';
import { DemoContext } from '@/components/demo/context';
import { TeamWord } from '@/components/fin/asking';
import { useFin } from '@/components/fin/fin';
import { earlierWork } from '@/lib/history/earlier';
import { whoDid } from '@/lib/history/team';
import { wordsFirst } from '@/lib/workspace/comments';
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
const EVERY_MS = 30_000, /** What the database keeps of a finished item's note. */ NOTE_MAX = 300;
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

/** The steps with a button of their own. An item is finished in the box for comments; while no comment can be written, that has a button too. */
export const offered = (all: WorkAction[], comments: boolean) => all.filter(a => a !== 'DONE' || !comments);

/** What Fin answers under a comment, unless the page has just said the very same. */
export const unsaid = (stays: string | null, told?: string) => stays === told ? null : stays;

/** For one open item: who has it, and what this person can do about it. Nothing where nobody signs in. */
export function Handling({ processingId, item, names = [item], about, told, className = '' }: { /** What the page says already about how it closes, so Fin does not repeat it under a comment. */ told?: string; processingId: string; item: string; /** Every name it may have been noted under before (`namesOf`). */ names?: string[]; about: string; className?: string }) {
    const { viewRole, session } = useWorkspace(), work = useWork(), comments = usePaymentComments(processingId, item), fin = useFin()?.name ?? 'Fin';
    const [busy, setBusy] = useState(false), [writing, setWriting] = useState(false), [problem, setProblem] = useState<string | null>(null), [first] = useState(wordsFirst), place = useRef<HTMLDivElement>(null), wrote = useRef(false);
    // The box goes away with the button that was pressed. The keyboard goes on from here, and what was written comes out from behind the top bar.
    useEffect(() => { if (writing) wrote.current = true; else if (wrote.current) { wrote.current = false; if (document.activeElement === document.body) place.current?.focus({ preventScroll: true }); place.current?.scrollIntoView({ block: 'nearest' }); } }, [writing]);
    if (!session || !work) return null;
    const now = work.find(w => w.processingId === processingId && w.item === item), all = choices(now, atLeast(viewRole ?? undefined, 'ADMIN')), may = offered(all, comments.on);
    async function act(action: WorkAction, note?: string): Promise<boolean> {
        const mine = sitting;
        setBusy(true); setProblem(null);
        const res = await fetch('/api/workspace/work', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ processingId, item, action, ...(note ? { note } : {}) }) }).catch(() => null);
        const body = await res?.json().catch(() => null) as { work?: Work[]; code?: string } | null;
        setBusy(false);
        if (res?.ok && body?.work) { if (mine === sitting) put(body.work); return true; }
        setProblem(REFUSED[body?.code ?? ''] ?? 'That could not be saved. Please try again.'); void read();
        return false;
    }
    // The words are kept with the payment first: when finishing it then fails, nothing that was written is lost, and trying again finishes it alone.
    // One that is normal needs nobody, so whoever had it lets go of it: asked again, it is open for anyone, and not done.
    const say = async (said: string, normal: boolean, done: boolean) => { if (await first.run(`${normal} ${said}`, () => comments.say(said, normal), async () => normal ? !now?.mine || now.state !== 'TAKEN' || await act('GIVE_BACK') : !done || await act('DONE', said.slice(0, NOTE_MAX)))) setWriting(false); };
    const name = now ? whoDid(now) : '', stop = busy || comments.busy, noted = now?.note && !comments.list.some(x => x.said.slice(0, NOTE_MAX) === now.note);
    return <div ref={place} tabIndex={-1} data-handling={now?.state ?? 'FREE'} className={`scroll-mb-28 scroll-mt-24 outline-none text-[14px] leading-snug text-[var(--muted)] print:hidden ${className}`}>
        {now ? <p className="flex items-start gap-1.5">
            {now.state === 'DONE' ? <CircleCheck aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--good)]" /> : <UserRound aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--brand)]" />}
            <span className="min-w-0"><b className="font-semibold text-[var(--ink)]">{now.state === 'DONE' ? `Done by ${name === 'You' ? 'you' : name}` : name === 'You' ? 'You are on this' : now.gone ? `${name} had this and no longer has access` : `${name} is on this`}</b>, {day(now.at)}{noted ? <span className="mt-1 block break-words text-[var(--muted-strong)]">{now.note}</span> : null}</span>
        </p> : null}
        <TeamWord processingId={processingId} item={item} className="mt-2" />
        <EarlierNotes processingId={processingId} names={names} className="mt-2" />
        {comments.list.length ? <div className="mt-1.5"><CommentList list={comments.list} stays={unsaid(comments.stays, told)} name={fin} admin={comments.admin} busy={stop} onRemove={id => void comments.remove(id)} onAgain={id => void comments.again(id)} /></div> : null}
        {writing && comments.on ? <CommentBox mayBeNormal={comments.mayBeNormal} busy={stop} about={about} onSay={(said, normal) => void say(said, normal, false)} onDone={all.includes('DONE') ? said => void say(said, false, true) : null} onCancel={() => { first.forget(); setWriting(false); }} />
            : <div className={`-ml-2.5 flex flex-wrap ${now ? 'mt-0.5' : ''}`}>{may.map(a => <button key={a} type="button" className={small} disabled={stop} onClick={() => void act(a)}>{LABEL[a]}<span className="sr-only">: {about}</span></button>)}
                {comments.on ? <button type="button" className={small} disabled={stop} onClick={() => setWriting(true)}>Comment<span className="sr-only">: {about}</span></button> : null}</div>}
        {problem ?? comments.problem ? <p role="status" className="mt-1 text-[var(--warn-ink)]">{problem ?? comments.problem}</p> : null}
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
    return n ? <span className="inline-flex shrink-0 items-center gap-1 text-note font-semibold text-[var(--brand-ink)] print:hidden"><History aria-hidden="true" size={14} />{n} earlier {n === 1 ? 'note' : 'notes'}</span> : null;
}

/** How far the team is with one set of documents, in a few words, or nothing. */
export function workWords(work: Work[] | null, processingId: string): string | null {
    if (!work) return null;
    const { taken, done } = workCounts(work, processingId);
    return [taken ? `${taken} being looked into` : '', done ? `${done} done` : ''].filter(Boolean).join(', ') || null;
}
