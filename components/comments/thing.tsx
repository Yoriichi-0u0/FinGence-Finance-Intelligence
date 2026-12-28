'use client';
import { useState } from 'react';
import { useFin } from '@/components/fin/fin';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { CommentBox, CommentList } from './comments';
import { removeComment, sayComment, useComments } from './store';

/**
 * The comments on a payment that stands on a morning card, where its period is not open. They are found by the payment's words, which are the
 * same on the card and in what is kept. Whether it may be called normal is known only in the open period, so that choice is made there.
 */
export function ThingComments({ business, run, item, title }: { business: string; run: string; item: string; title: string }) {
    const all = useComments(business), { viewRole } = useWorkspace(), name = useFin()?.name ?? 'Fin', [writing, setWriting] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
    if (!all) return null;
    const list = all.filter(x => x.title === title).sort((a, b) => a.at.localeCompare(b.at));
    async function act(work: () => Promise<string | null>) { setBusy(true); setProblem(null); const bad = await work(); setBusy(false); setProblem(bad); if (!bad) setWriting(false); }
    return <div data-thing-comments={list.length} className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[var(--ink)] sm:px-5 print:hidden">
        <CommentList list={list} stays={null} name={name} admin={atLeast(viewRole ?? undefined, 'ADMIN')} busy={busy} onRemove={id => void act(() => removeComment(business, id))} />
        {writing ? <CommentBox mayBeNormal={false} busy={busy} about={title} onSay={said => void act(() => sayComment(business, { run, item, said, normal: false }))} onDone={null} onCancel={() => setWriting(false)} />
            : <button type="button" className="-ml-2.5 inline-flex min-h-11 items-center rounded-lg px-2.5 text-[14px] font-semibold underline decoration-2 underline-offset-4" onClick={() => setWriting(true)}>Comment<span className="sr-only">: {title}</span></button>}
        {problem ? <p role="status" className="text-[14px] text-[var(--warn-ink)]">{problem}</p> : null}
    </div>;
}
