'use client';
import { useContext, useId, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { DemoContext } from '@/components/demo/context';
import { useFin } from '@/components/fin/fin';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { waitsForAReason, whyItStays } from '@/lib/anomalies/explained';
import { needsYou } from '@/lib/demo/attention';
import { savedRunId } from '@/lib/fin/agent-client';
import { whoDid } from '@/lib/history/team';
import { COMMENT_MAX, commentsOn, settles, type Comment } from '@/lib/workspace/comments';
import { itemOf } from '@/lib/workspace/work';
import { askAgain, removeComment, sayComment, useSaid } from './store';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kuching' });
const small = 'inline-flex min-h-11 items-center rounded-lg px-2.5 text-[14px] font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:bg-[var(--press-hover)] disabled:opacity-50';

/** What the team said about one payment, the oldest first, and what Fin answers when a comment cannot close it. */
export function CommentList({ list, stays, name, admin, busy, onRemove, onAgain }: { list: Comment[]; /** Why it stays open whatever is said (`whyItStays`). */ stays: string | null; name: string; admin: boolean; busy: boolean; onRemove: (id: string) => void; /** Absent where nothing can be asked again. */ onAgain?: (id: string) => void }) {
    if (!list.length) return null;
    return <ul aria-label="Comments" data-comments={list.length} className="space-y-2 text-[14px] leading-snug text-[var(--muted)]">
        {list.map(x => { const who = whoDid(x); return <li key={x.id} data-comment={x.normal ? 'NORMAL' : 'SAID'} className="flex items-start gap-1.5">
            <MessageSquare aria-hidden="true" size={16} className="mt-px shrink-0 text-[var(--brand)]" />
            <span className="min-w-0 break-words"><b className="font-semibold text-[var(--ink)]">{who}</b>, {when(x.at)}{x.normal ? ', says this is normal' : ''}: <span className="text-[var(--ink)]">“{x.said}”</span>
                {x.again ? <span data-again="" className="mt-0.5 block">{whoDid(x.again)} asked again, {when(x.again.at)}</span> : null}
                {onAgain && settles(x) ? <button type="button" className={`${small} -my-3 ml-1`} disabled={busy} onClick={() => onAgain(x.id)}>Ask again<span className="sr-only">: {x.title}</span></button> : null}
                {x.mine || admin ? <button type="button" className={`${small} -my-3 ml-1`} disabled={busy} onClick={() => onRemove(x.id)}>Remove<span className="sr-only">: {x.said}</span></button> : null}</span>
        </li>; })}
        {stays ? <li data-fin-says="" className="pl-[22px]"><b className="font-semibold text-[var(--ink)]">{name}</b>: {stays}</li> : null}
    </ul>;
}

/** The one box to write in. `onDone`: also finishes the item, with the same words. */
export function CommentBox({ mayBeNormal, busy, about, onSay, onDone, onCancel }: { mayBeNormal: boolean; busy: boolean; about: string; onSay: (said: string, normal: boolean) => void; onDone: ((said: string, normal: boolean) => void) | null; onCancel: () => void }) {
    const field = useId(), [said, setSaid] = useState(''), [normal, setNormal] = useState(false), ready = said.trim().length >= 2 && !busy;
    return <form className="mt-2" onSubmit={e => { e.preventDefault(); if (ready) onSay(said.trim(), normal); }}>
        <label htmlFor={field} className="block text-[14px] font-semibold text-[var(--ink)]">Your comment<span className="sr-only"> on {about}</span></label>
        <textarea id={field} autoFocus required rows={3} maxLength={COMMENT_MAX} value={said} onChange={e => setSaid(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[16px] text-[var(--ink)]" />
        {mayBeNormal ? <label className="mt-1 flex min-h-11 items-center gap-2.5 text-[14px] text-[var(--ink)]"><input type="checkbox" checked={normal} onChange={e => setNormal(e.target.checked)} className="size-5 shrink-0" />This is normal, so stop asking about it</label> : null}
        <div className="-ml-2.5 mt-1 flex flex-wrap"><button type="submit" className={small} disabled={!ready}>Comment</button>{onDone ? <button type="button" className={small} disabled={!ready} onClick={() => onDone(said.trim(), normal)}>Mark as done</button> : null}<button type="button" className={small} onClick={onCancel}>Cancel</button></div>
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

/** Comments alone, for a payment that needs nobody any more because someone explained it. */
export function PaymentComments({ processingId, item, className = '' }: { processingId: string; item: string; className?: string }) {
    const p = usePaymentComments(processingId, item), name = useFin()?.name ?? 'Fin';
    if (!p.on || !p.list.length) return null;
    return <div className={`print:hidden ${className}`}><CommentList list={p.list} stays={p.stays} name={name} admin={p.admin} busy={p.busy} onRemove={id => void p.remove(id)} onAgain={id => void p.again(id)} />{p.problem ? <p role="status" className="mt-1 text-[14px] text-[var(--warn-ink)]">{p.problem}</p> : null}</div>;
}
