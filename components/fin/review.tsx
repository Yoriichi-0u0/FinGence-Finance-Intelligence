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
import { monthEnd } from '@/lib/fin/month-end-client';
import { leaveReview, lookForReview, onReview, reviewAvailable, reviewLeft, reviewOf, startReview, wasStarted, type ReviewState } from '@/lib/fin/review-client';
import type { Found as FoundBefore } from '@/lib/fin/run-task';
import { whoDid } from '@/lib/history/team';
import { ClaudeSentences } from './claude-answer';
import { useFin } from './fin';
import { insideIsPossible, onSharedMachine } from '@/lib/ai-models/choice';
import { leftForAClick, offersReview, startsItself, whyItWaits } from '@/lib/fin/starts-itself';
import { beginsNow, useModels, useWorker } from './models';

/**
 * Fin's own review of the run on screen: what the AI decided to look into and the few things it found. A run processed
 * here is reviewed by itself, once; one opened from History shows what the team already has, or waits for a click. Nothing on
 * the page depends on it.
 */
export function FinReview({ c, open }: { c: ProcessingContext; open: number }) {
    const { savedRun, status } = useDemoProcessing(), workspace = useWorkspace(), name = useFin()?.name ?? 'Fin', [here, setHere] = useState(false), [closing, setClosing] = useState(false), id = c.processingId;
    const { list, chosen } = useModels();
    const state = useSyncExternalStore(onReview, () => reviewOf(id), () => null);
    const check = useSyncExternalStore(monthEnd.on, () => monthEnd.of(id).status, () => 'IDLE' as const);
    const model = useWorker(`review ${id}`, state?.status === 'RUNNING');
    const paused = !!workspace.session?.fin?.paused, allowed = workspace.enabled && !!workspace.session?.ai.enabled && !workspace.session.processing.paused;
    useEffect(() => { let live = true; if (allowed) { void reviewAvailable().then(yes => { if (live) setHere(yes); }); void monthEnd.available().then(yes => { if (live) setClosing(yes); }); } return () => { live = false; }; }, [allowed, chosen]);
    useEffect(() => { if (workspace.session && status === 'ready' && (savedRun || wasStarted(id))) void lookForReview(id, savedRun); }, [workspace.session, status, savedRun, id]);
    // On a machine that others use too, a review waits for a click; where Qwen4 could be the one that works, nobody knows that until the list is read.
    useEffect(() => {
        const moment = { here, allowed, ready: status === 'ready', reopened: !!savedRun, started: wasStarted(id), modelsKnown: !!list || !insideIsPossible(), shared: onSharedMachine(), paused };
        if (leftForAClick(moment)) leaveReview(id);
        if (startsItself(moment)) { beginsNow(`review ${id}`); void startReview(id, null); }
    }, [list, chosen, here, allowed, status, savedRun, id, paused]);
    // What was found stays readable when AI is turned off later. Starting another needs it on.
    if (!state || (!(here && allowed) && state.status !== 'DONE')) return null;
    if (state.status === 'IDLE' && !offersReview({ open, checkHere: closing, check, waitsForShared: !savedRun && onSharedMachine() })) return null;
    return <ReviewCard state={state} name={name} model={model} onStart={here && allowed ? () => { beginsNow(`review ${id}`); void startReview(id, savedRun, undefined, undefined, true); } : null} paused={!savedRun && paused} left={!savedRun && reviewLeft(id)} />;
}

/** Where a finding the team already had comes from. */
export function KeptWords({ kept }: { kept?: FoundBefore }) {
    if (!kept) return null;
    return <>Found on {new Date(kept.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, asked for by {kept.mine ? 'you' : whoDid({ by: kept.by, mine: false })}. FinGence checked every figure in it again just now, without asking an AI. </>;
}
const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]';
/** The card by itself, drawn from its state alone. */
export function ReviewCard({ state, name, model = 'Claude', paused = false, left = false, onStart }: { state: ReviewState; name: string; /** The model that works, or would. */ model?: string; /** It would have started by itself, and the team has paused that. */ paused?: boolean; /** A pause held it back, also when that has ended. */ left?: boolean; onStart: (() => void) | null }) {
    const heading = useId();
    return <section aria-labelledby={heading} data-fin-review={state.status} className="mt-9 [.selvedge+&]:mt-11 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><ScanSearch aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />{state.status === 'DONE' ? `What ${name} found` : state.status === 'RUNNING' ? `${name} is looking into this run` : `${name} can look into this run`}</h2>
        {state.status === 'RUNNING' ? <div className="mt-3" role="status">
            <p className={quiet}>{state.tools.length ? `${stepWords(state.tools.slice(-4))}…` : 'Reading the verified records…'}</p>
            <p className="mt-1 text-[14px] text-[var(--muted)]">{model} is working{model.startsWith('Claude') ? ', which takes about half a minute' : ''}. You can read on, or open another page.</p>
        </div> : null}
        {state.status === 'IDLE' || state.status === 'ENDED' ? <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className={`${quiet} max-w-[60ch]`} role={state.status === 'ENDED' ? 'status' : undefined}>{state.status === 'ENDED' ? `${state.note} Everything else on this page is FinGence's own check and is complete.` : `${whyItWaits(name, paused, left)}${name} decides what to check, follows up on what stands out and tells you what matters. It uses ${model}, changes nothing, and every figure is checked by FinGence.`}</p>
            {onStart ? <button type="button" onClick={onStart} className={state.status === 'ENDED' ? button : primaryButton}>{state.status === 'ENDED' ? 'Try again' : 'Look into this run'}</button> : null}
        </div> : null}
        {state.status === 'DONE' ? <Found reply={state.reply} kept={state.kept} name={name} /> : null}
    </section>;
}

function Found({ reply, kept, name }: { reply: Extract<ReviewState, { status: 'DONE' }>['reply']; kept?: FoundBefore; name: string }) {
    const next = reply.nextStep ? NEXT_STEPS[reply.nextStep] : null, several = reply.findings.length > 1;
    return <>
        <ol className={`mt-1 divide-y divide-[var(--border)] ${several ? '' : 'list-none'}`}>{reply.findings.map((f, i) => <li key={i} className="flex gap-4 py-4 text-[16px] leading-relaxed">
            {several ? <span aria-hidden="true" className="w-4 shrink-0 text-[20px] font-extrabold leading-[1.3] tabular-nums text-[var(--brand)]">{i + 1}</span> : null}
            <p className="max-w-[75ch] text-pretty"><ClaudeSentences plain sentences={f.sentences} /></p>
        </li>)}</ol>
        {next ? <p className="pb-4"><Link href={next.href} className={button}>{next.label}<ArrowUpRight aria-hidden="true" size={16} /></Link></p> : null}
        <details className="border-t border-[var(--border)] pt-3 text-[14px] leading-relaxed text-[var(--muted)]">
            <summary className="min-h-11 cursor-pointer content-center font-medium">How {name} worked</summary>
            <p className="max-w-[75ch] pb-1"><KeptWords kept={kept} />{name} made {reply.lookups} lookup{reply.lookups === 1 ? '' : 's'} in {Math.round(reply.seconds)} seconds. {stepWords(reply.tools)}. Written by {reply.by}{reply.switched ? ', standing in for the usual Claude model' : ''}. FinGence filled in every figure and checked each sentence{reply.partial ? '; one finding did not pass, so it was left out' : ''}. {name} can only read: it changed nothing.</p>
        </details>
    </>;
}
