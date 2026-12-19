'use client';
import Link from 'next/link';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, ScanSearch } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { stepWords } from '@/lib/fin/agent-wire';
import { NEXT_STEPS } from '@/lib/fin/answer';
import { onReview, reviewAvailable, reviewOf, startReview, wasStarted, type ReviewState } from '@/lib/fin/review-client';
import { ClaudeSentences } from './claude-answer';
import { useFin } from './fin';

/**
 * Fin's own review of the run on screen: what Claude decided to look into and the few things it found. A run processed
 * here is reviewed by itself, once; one opened from History waits for a click. Nothing on the page depends on it.
 */
export function FinReview({ c }: { c: ProcessingContext }) {
    const { savedRun, status } = useDemoProcessing(), workspace = useWorkspace(), name = useFin()?.name ?? 'Fin', [here, setHere] = useState(false), id = c.processingId;
    const state = useSyncExternalStore(onReview, () => reviewOf(id), () => null);
    const allowed = workspace.enabled && !!workspace.session?.ai.enabled && !workspace.session.processing.paused;
    useEffect(() => { let live = true; if (allowed) void reviewAvailable().then(yes => { if (live) setHere(yes); }); return () => { live = false; }; }, [allowed]);
    useEffect(() => { if (here && allowed && status === 'ready' && !savedRun && !wasStarted(id)) void startReview(id, null); }, [here, allowed, status, savedRun, id]);
    // What was found stays readable when AI is turned off later. Starting another needs it on.
    if (!state || (!(here && allowed) && state.status !== 'DONE')) return null;
    return <ReviewCard state={state} name={name} onStart={here && allowed ? () => void startReview(id, savedRun) : null} />;
}

const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]';
/** The card by itself, drawn from its state alone. */
export function ReviewCard({ state, name, onStart }: { state: ReviewState; name: string; onStart: (() => void) | null }) {
    const heading = useId();
    return <section aria-labelledby={heading} data-fin-review={state.status} className="mt-9 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><ScanSearch aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />{state.status === 'DONE' ? `What ${name} found` : state.status === 'RUNNING' ? `${name} is looking into this run` : `${name} can look into this run`}</h2>
        {state.status === 'RUNNING' ? <div className="mt-3" role="status">
            <p className={quiet}>{state.tools.length ? `${stepWords(state.tools.slice(-4))}…` : 'Reading the verified records…'}</p>
            <p className="mt-1 text-[14px] text-[var(--muted)]">This takes about half a minute. You can read on, or open another page.</p>
        </div> : null}
        {state.status === 'IDLE' || state.status === 'ENDED' ? <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className={`${quiet} max-w-[60ch]`} role={state.status === 'ENDED' ? 'status' : undefined}>{state.status === 'ENDED' ? `${state.note} Everything else on this page is FinGence's own check and is complete.` : `${name} decides what to check, follows up on what stands out and tells you what matters. It uses Claude, changes nothing, and every figure is checked by FinGence.`}</p>
            {onStart ? <button type="button" onClick={onStart} className={state.status === 'ENDED' ? button : primaryButton}>{state.status === 'ENDED' ? 'Try again' : 'Look into this run'}</button> : null}
        </div> : null}
        {state.status === 'DONE' ? <Found reply={state.reply} name={name} /> : null}
    </section>;
}

function Found({ reply, name }: { reply: Extract<ReviewState, { status: 'DONE' }>['reply']; name: string }) {
    const next = reply.nextStep ? NEXT_STEPS[reply.nextStep] : null, several = reply.findings.length > 1;
    return <>
        <ol className={`mt-1 divide-y divide-[var(--border)] ${several ? '' : 'list-none'}`}>{reply.findings.map((f, i) => <li key={i} className="flex gap-4 py-4 text-[16px] leading-relaxed">
            {several ? <span aria-hidden="true" className="w-4 shrink-0 text-[20px] font-extrabold leading-[1.3] tabular-nums text-[var(--brand)]">{i + 1}</span> : null}
            <p className="max-w-[75ch] text-pretty"><ClaudeSentences plain sentences={f.sentences} /></p>
        </li>)}</ol>
        {next ? <p className="pb-4"><Link href={next.href} className={button}>{next.label}<ArrowUpRight aria-hidden="true" size={16} /></Link></p> : null}
        <details className="border-t border-[var(--border)] pt-3 text-[14px] leading-relaxed text-[var(--muted)]">
            <summary className="min-h-11 cursor-pointer content-center font-medium">How {name} worked</summary>
            <p className="max-w-[75ch] pb-1">{name} made {reply.lookups} lookup{reply.lookups === 1 ? '' : 's'} in {Math.round(reply.seconds)} seconds. {stepWords(reply.tools)}. Written by {reply.by}{reply.switched ? ', standing in for Claude Opus 5.5' : ''}. FinGence filled in every figure and checked each sentence{reply.partial ? '; one finding did not pass, so it was left out' : ''}. {name} can only read: it changed nothing.</p>
        </details>
    </>;
}
