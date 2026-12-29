'use client';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { DemoContext } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { useFin } from '@/components/fin/fin';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { waitsForAReason, whyItStays } from '@/lib/anomalies/explained';
import { needsYou } from '@/lib/demo/attention';
import { savedRunId } from '@/lib/fin/agent-client';
import { whoDid } from '@/lib/history/team';
import { COMMENT_MAX, commentsOn, settles, type Comment } from '@/lib/workspace/comments';
import { itemOf } from '@/lib/workspace/work';
import { ColleagueFace, MadeUp } from './colleague';
import { askAgain, removeComment, sayComment, useSaid } from './store';

const dayIn = (at: Date) => at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kuching' });
/** "today", or the day it was where the team works. */
export const whenSaid = (iso: string, now = new Date()) => { const day = dayIn(new Date(iso)); return day === dayIn(now) && now.getTime() - Date.parse(iso) < 86_400_000 ? 'today' : day; };
/** Whose words they are. Every name beside a comment is drawn here, so the mark of the made-up colleagues stands with each. `face`: also their face, where it does not stand beside the words already. */
export const Who = ({ x, face = false }: { x: Pick<Comment, 'by' | 'mine' | 'madeUp'>; face?: boolean }) => x.madeUp ? <>{face ? <ColleagueFace who={x.madeUp} size={24} className="mr-1.5 inline-block align-[-7px]" /> : null}<b className="font-semibold text-[var(--ink)]">{x.madeUp}</b> <MadeUp /></> : <b className="font-semibold text-[var(--ink)]">{whoDid(x)}</b>;
/** Who, whether they call it normal, and when. Once someone asked again, that is what they said, and no longer how it stands. */
export const Said = ({ x }: { x: Comment }) => <><Who x={x} />{x.normal ? ` ${!settles(x) ? 'said' : x.mine ? 'say' : 'says'} this is normal` : ''}, <span className="whitespace-nowrap">{whenSaid(x.at)}</span></>;

/** Steps back beside the words: for looking further or taking something back, never the first thing to do. */
const quiet = 'inline-flex min-h-11 items-center text-[13px] font-medium text-[var(--muted)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--ink)] disabled:opacity-50';
/** From here on two lines may not be enough. */
const LONG = 110;

/**
 * What the team said about one payment. The newest stands in sight and the ones before it wait behind their number, so a card stays short
 * however much was said. `lead`: the one in sight instead of the newest. Under it, what Fin answers when a comment cannot close the payment.
 */
export function CommentList({ list, stays, name, admin, busy, onRemove, onAgain, lead, all = false }: { list: Comment[]; /** Why it stays open whatever is said (`whyItStays`). */ stays: string | null; name: string; admin: boolean; busy: boolean; onRemove: (id: string) => void; /** Absent where nothing can be asked again. */ onAgain?: (id: string) => void; lead?: Comment; /** Everything stands open, because it was just asked for. */ all?: boolean }) {
    const [opened, setOpened] = useState(false), [asked, setAsked] = useState<string | null>(null), here = useRef<HTMLUListElement>(null), mine = useRef(false);
    // What was pressed goes away with its comment. The keyboard goes on from the list, not from the top of the page.
    useEffect(() => { if (mine.current && document.activeElement === document.body) here.current?.focus({ preventScroll: true }); mine.current = false; }, [list.length, asked]);
    const front = lead ?? list.at(-1);
    if (!front) return null;
    const open = all || opened, more = !all && (list.length > 1 || front.said.length > LONG), last = open ? list.at(-1)! : front;
    // On a narrow card (Today on a phone), a made-up colleague's words run round a smaller face. `py-3` on the name is the room above it once it takes two lines.
    return <ul ref={here} tabIndex={-1} aria-label="Comments" data-comments={list.length} className={`${list.some(x => x.madeUp) ? '@container ' : ''}space-y-1.5 text-[14px] leading-snug text-[var(--muted)] outline-none`}>
        {(open ? list : [front]).map(x => { const may = !x.madeUp && (x.mine || admin); return <li key={x.id} data-comment={x.normal ? 'NORMAL' : 'SAID'} className={x.madeUp ? '@[15rem]:flex @[15rem]:items-start @[15rem]:gap-3' : undefined}>{x.madeUp ? <ColleagueFace who={x.madeUp} size={36} className="float-left mr-2 mt-0.5 size-6 @[15rem]:float-none @[15rem]:mr-0 @[15rem]:size-9" /> : null}<div className={x.madeUp ? 'min-w-0 flex-1' : undefined}>
            <p className={`break-words text-pretty text-[15px] text-[var(--ink)] ${!open && x.said.length > LONG ? 'line-clamp-2' : ''}`}>{x.said}</p>
            <div className="-my-1.5 flex flex-wrap items-center gap-x-3.5">
                <span className="inline-flex min-h-11 items-center gap-1.5 py-3">{settles(x) ? <CircleCheck aria-hidden="true" size={16} className="shrink-0 text-[var(--good)]" /> : null}<span><Said x={x} /></span></span>
                {onAgain && settles(x) ? <button type="button" className={quiet} disabled={busy} onClick={() => { mine.current = true; onAgain(x.id); }}>Ask again<span className="sr-only">: {x.title}</span></button> : null}
                {!may || (more && !open) ? null : asked === x.id ? <span role="group" aria-label="Remove this comment?" className="inline-flex items-center gap-x-3.5"><button type="button" autoFocus className={`${quiet} !font-semibold !text-[var(--bad-ink)]`} disabled={busy} onClick={() => { mine.current = true; onRemove(x.id); }}>Yes, remove it</button><button type="button" className={quiet} onClick={() => { mine.current = true; setAsked(null); }}>Keep it</button></span>
                    : <button type="button" className={quiet} disabled={busy} onClick={() => setAsked(x.id)}>Remove<span className="sr-only">: {x.said}</span></button>}
                {more && x === last ? <button type="button" aria-expanded={open} className={`${quiet} ml-auto whitespace-nowrap`} onClick={() => { setOpened(!open); setAsked(null); }}>{open ? 'Show less' : list.length > 1 ? `All ${list.length} comments` : 'Read it all'}</button> : null}
            </div>
            {x.again ? <p data-again="" className="pb-1.5"><Who x={x.again} /> asked again, {whenSaid(x.again.at)}</p> : null}
        </div></li>; })}
        {stays ? <li data-fin-says="" className="border-l-[3px] border-[var(--brand-line)] pl-2.5 text-pretty text-[var(--ink)]"><b className="font-semibold text-[var(--brand-ink)]">{name}:</b> {stays}</li> : null}
    </ul>;
}

/** The one box to write in. `onDone`: also finishes the item, with the same words. Saying that it is normal needs nobody after that, so then there is one button. */
export function CommentBox({ mayBeNormal, busy, about, onSay, onDone, onCancel }: { mayBeNormal: boolean; busy: boolean; about: string; onSay: (said: string, normal: boolean) => void; onDone: ((said: string) => void) | null; onCancel: () => void }) {
    const field = useId(), what = useId(), [said, setSaid] = useState(''), [ticked, setTicked] = useState(false), normal = ticked && mayBeNormal, ready = said.trim().length >= 2 && !busy;
    return <form className="py-2" onSubmit={e => { e.preventDefault(); if (ready) onSay(said.trim(), normal); }}>
        <label htmlFor={field} className="block text-[14px] font-semibold text-[var(--ink)]">Your comment<span className="sr-only"> on {about}</span></label>
        <textarea id={field} autoFocus required rows={3} maxLength={COMMENT_MAX} value={said} onChange={e => setSaid(e.target.value)} className="mt-1.5 block w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-2.5 text-[16px] leading-snug text-[var(--ink)]" />
        {mayBeNormal ? <div className="mt-1 text-[14px] leading-snug"><label className="flex min-h-11 items-center gap-2.5 font-medium text-[var(--ink)]"><input type="checkbox" checked={ticked} aria-describedby={what} onChange={e => setTicked(e.target.checked)} className="size-[22px] shrink-0 accent-[var(--brand-solid)]" />This is normal, stop asking about it</label>
            <p id={what} className="-mt-1 pl-8 text-[13px] text-[var(--muted)]">Then nobody has to look at it any more, on any page. Anyone can ask again, and it is back.</p></div> : null}
        <div className="mt-3 flex flex-wrap items-center gap-2.5"><button type="submit" className={primaryButton} disabled={!ready}>{normal ? 'Comment and stop asking' : 'Comment'}</button>{onDone && !normal ? <button type="button" className={button} disabled={!ready} onClick={() => onDone(said.trim())}>Mark as done</button> : null}<button type="button" className="inline-flex min-h-11 items-center px-2 text-[14px] font-medium text-[var(--ink)]" onClick={onCancel}>Cancel</button></div>
    </form>;
}

/** The comments on one record of the period on screen, and how to write or remove one. */
export function usePaymentComments(processingId: string, item: string) {
    const demo = useContext(DemoContext), said = useSaid(), { session, viewRole } = useWorkspace(), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
    const c = demo?.processed?.processingId === processingId ? demo.processed : null, list = c && said ? commentsOn(said.comments, said.names.get(item)) : [];
    const open = c && list.length ? needsYou(c).find(r => itemOf(r) === item) : undefined, on = !!c && !!said && !!session;
    async function act(work: () => Promise<string | null>) { setBusy(true); setProblem(null); const bad = await work(); setBusy(false); setProblem(bad); return !bad; }
    return {
        on, list, busy, problem, admin: atLeast(viewRole ?? undefined, 'ADMIN'), stays: c && open ? whyItStays(c, open) : null, mayBeNormal: !!c && item.startsWith('bank:') && waitsForAReason(c, item.slice('bank:'.length)),
        say: (words: string, normal: boolean) => act(async () => { const run = c && await savedRunId(c, demo!.savedRun ? { id: demo!.savedRun.id } : null); return run ? sayComment(said!.business, { run, item, said: words, normal }) : 'This period is not in History yet. Try again in a moment.'; }),
        remove: (id: string) => act(() => removeComment(said!.business, id)), again: (id: string) => act(() => askAgain(said!.business, id)),
    };
}

/** Comments alone, for a payment that needs nobody any more because someone explained it. That explanation is the one in sight. */
export function PaymentComments({ processingId, item, className = '' }: { processingId: string; item: string; className?: string }) {
    const p = usePaymentComments(processingId, item), name = useFin()?.name ?? 'Fin';
    if (!p.on || !p.list.length) return null;
    return <div className={`print:hidden ${className}`}><CommentList list={p.list} lead={p.list.findLast(settles)} stays={p.stays} name={name} admin={p.admin} busy={p.busy} onRemove={id => void p.remove(id)} onAgain={id => void p.again(id)} />{p.problem ? <p role="status" className="mt-1 text-[14px] text-[var(--warn-ink)]">{p.problem}</p> : null}</div>;
}
