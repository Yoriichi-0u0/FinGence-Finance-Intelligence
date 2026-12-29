'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useFin } from '@/components/fin/fin';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { CommentBox, CommentList, Who } from './comments';
import { aboutThing, type ThingContent } from '@/lib/workspace/inbox';
import { removeComment, sayComment, useComments } from './store';

/**
 * The comments on a payment that stands on a morning card, where its period is not open. They are found by the payment's own name, or on an
 * older card by its words (`aboutThing`). Whether it may be called normal is known only in the open period, so that choice is made there.
 *
 * A card is read in seconds, so it gives a comment one line, and nothing at all while there is none. `start` is the way to write one, for the
 * row of the card's other actions; `body` stands under that row.
 */
export function useThingComments(at: { business: string; run: string; item: string } | null, about: Pick<ThingContent, 'title' | 'record'>): { count: number; start: ReactNode; body: ReactNode } | null {
    const { title } = about, all = useComments(at?.business ?? null), { viewRole } = useWorkspace(), name = useFin()?.name ?? 'Fin', words = useId(), [writing, setWriting] = useState(false), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
    const begin = useRef<HTMLButtonElement>(null), back = useRef(false), done = () => { back.current = true; setWriting(false); };
    useEffect(() => { if (!writing && back.current) { back.current = false; begin.current?.focus({ preventScroll: true }); } }, [writing]);
    if (!at || !all) return null;
    const list = all.filter(x => aboutThing(about, x)).sort((a, b) => a.at.localeCompare(b.at)), last = list.at(-1), { business, run, item } = at;
    async function act(work: () => Promise<string | null>) { setBusy(true); setProblem(null); const bad = await work(); setBusy(false); setProblem(bad); return !bad; }
    return {
        count: list.length,
        start: <button ref={begin} type="button" className="inline-flex min-h-11 items-center px-2.5 text-[14px] font-semibold underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 focus-visible:-outline-offset-4 aria-disabled:opacity-50" aria-disabled={writing} onClick={() => setWriting(true)}>Comment<span className="sr-only">: {title}</span></button>,
        body: last || writing || problem ? <div className="border-t border-[var(--border)] px-4 sm:px-5">
            {last ? <button type="button" aria-expanded={open} aria-controls={words} className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left text-[14px] text-[var(--muted)]" onClick={() => setOpen(!open)}>
                {/* The name of a made-up colleague is long, and a phone would show no word of what was said. No padding on these lines: a third one would show in it. */}
                <span className={`min-w-0 flex-1 ${!open && last.madeUp ? 'line-clamp-2 leading-normal sm:line-clamp-1' : 'truncate'}`}>{open ? list.length === 1 ? 'One comment' : `${list.length} comments` : <><Who x={last} face />: <span className="text-[var(--ink)]">{last.said}</span></>}</span>{open || list.length === 1 ? null : <span className="shrink-0 tabular-nums">{list.length}<span className="sr-only"> comments</span></span>}<ChevronDown aria-hidden="true" size={16} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} /></button> : null}
            <div id={words}>{open ? <div className="pb-1.5"><CommentList all list={list} stays={null} name={name} admin={atLeast(viewRole ?? undefined, 'ADMIN')} busy={busy} onRemove={id => void act(() => removeComment(business, id))} /></div> : null}</div>
            {writing ? <CommentBox mayBeNormal={false} busy={busy} about={title} onSay={said => void act(() => sayComment(business, { run, item, said, normal: false })).then(ok => { if (ok) done(); })} onDone={null} onCancel={done} /> : null}
            {problem ? <p role="status" className="py-1.5 text-[14px] text-[var(--warn-ink)]">{problem}</p> : null}
        </div> : null,
    };
}
