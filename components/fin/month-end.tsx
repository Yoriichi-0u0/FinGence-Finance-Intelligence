'use client';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Check, FileSearch, ListChecks, Scale } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { stepWords } from '@/lib/fin/agent-wire';
import { monthEnd, type MonthEndState } from '@/lib/fin/month-end-client';
import { ClaudeSentences } from './claude-answer';
import { useFin } from './fin';
import { beginsNow, useModels, useWorker } from './models';
import { KeptWords } from './review';

/**
 * The month-end check of the run on screen: the AI goes through every open item, the page shows each step, and every item ends
 * with one exact thing to compare or to find, which FinGence worked out and the AI did not. It starts only by a click.
 */
export function MonthEndCheck({ c, open }: { c: ProcessingContext; open: number }) {
    const { savedRun, status } = useDemoProcessing(), { enabled, session } = useWorkspace(), name = useFin()?.name ?? 'Fin', [here, setHere] = useState(false), id = c.processingId, { chosen } = useModels();
    const state = useSyncExternalStore(monthEnd.on, () => monthEnd.of(id), () => null), allowed = enabled && !!session?.ai.enabled && !session.processing.paused;
    useEffect(() => { let live = true; if (allowed) void monthEnd.available().then(yes => { if (live) setHere(yes); }); return () => { live = false; }; }, [allowed, chosen]);
    useEffect(() => { if (session && open && status === 'ready') void monthEnd.look(id, savedRun); }, [session, open, status, savedRun, id]);
    const model = useWorker(`month-end ${id}`, state?.status === 'RUNNING');
    // What was found stays readable when AI is turned off later. Starting one needs it on, and something to look into.
    if (!state || !open || (!(here && allowed) && state.status !== 'DONE')) return null;
    return <MonthEndCard state={state} name={name} model={model} open={open} onStart={here && allowed ? () => { beginsNow(`month-end ${id}`); void monthEnd.start(id, savedRun); } : null} />;
}

const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]', items = (n: number) => `${n} open item${n === 1 ? '' : 's'}`;
/** The card by itself, drawn from its state alone. */
export function MonthEndCard({ state, name, model = 'Claude', open, onStart }: { state: MonthEndState; name: string; /** The model that works, or would. */ model?: string; open: number; onStart: (() => void) | null }) {
    const heading = useId(), found = state.status === 'DONE' && state.reply.status === 'CHECKED' ? state.reply : null;
    return <section aria-labelledby={heading} data-month-end={state.status} className="mt-5 [.selvedge+&]:mt-11 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><ListChecks aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />{found ? 'Every open item, looked into' : state.status === 'RUNNING' ? `${name} is going through ${items(open)}` : 'Ready to close the month?'}</h2>
        {state.status === 'IDLE' || state.status === 'ENDED' ? <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className={`${quiet} max-w-[60ch]`} role={state.status === 'ENDED' ? 'status' : undefined}>{state.status === 'ENDED' ? `${state.note} The open items are the same as before.` : `${name} looks into ${open === 1 ? 'the open item' : `each of the ${open} open items`} and tells you what to compare or which paper to find. It uses ${model} and changes nothing.`}</p>
            {onStart ? <button type="button" onClick={onStart} className={state.status === 'ENDED' ? button : primaryButton}>{state.status === 'ENDED' ? 'Try again' : `Check ${items(open)}`}</button> : null}
        </div> : null}
        {state.status === 'RUNNING' ? <div className="mt-3">
            <ol className="space-y-1.5 text-[15px] text-[var(--muted)]">{state.steps.map((tools, i) => { const now = i === state.steps.length - 1; return <li key={i} className="flex items-start gap-2">{now ? <span aria-hidden="true" className="mx-1 mt-2 size-2 shrink-0 animate-pulse rounded-full bg-[var(--brand)]" /> : <Check aria-hidden="true" size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-[var(--good)]" />}<span className={now ? 'text-[var(--ink)]' : ''}>{stepWords(tools)}</span></li>; })}</ol>
            <p role="status" className="mt-2 text-[14px] text-[var(--muted)]">{state.steps.length ? `${model} is working${model.startsWith('Claude') ? ', which can take a minute or two' : ''}. You can read on, or open another page.` : `${model} is reading the verified records…`}</p>
        </div> : null}
        {state.status === 'DONE' && !found ? <p className={`${quiet} mt-2`}>Nothing is open in this period, so there was nothing to look into.</p> : null}
        {found && state.status === 'DONE' ? <>
            <ol className="mt-1 divide-y divide-[var(--border)]">{found.items.map(i => <li key={i.item} className="py-4">
                <h3 className="text-[17px] font-semibold tabular-nums">{i.title}</h3>
                <p className={`${quiet} mt-1 max-w-[75ch]`}><ClaudeSentences plain sentences={i.sentences} /></p>
                <p className="mt-2.5 flex max-w-[75ch] items-start gap-2 text-[16px] font-medium leading-relaxed">{i.end.kind === 'ASK' ? <FileSearch aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--brand)]" /> : <Scale aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--brand)]" />}<span>{i.end.kind === 'ASK' ? <><span className="text-[var(--muted)]">Find: </span>{i.end.text}</> : i.end.text}</span></p>
            </li>)}</ol>
            {found.left ? <p className="pb-4 text-[15px] font-medium text-[var(--warn-ink)]">{items(found.left)} {found.left === 1 ? 'is' : 'are'} not covered here. {found.left === 1 ? 'It is' : 'They are'} still on this page.</p> : null}
            <details className="border-t border-[var(--border)] pt-3 text-[14px] leading-relaxed text-[var(--muted)]">
                <summary className="min-h-11 cursor-pointer content-center font-medium">How {name} worked</summary>
                <p className="max-w-[75ch] pb-1"><KeptWords kept={state.kept} />{name} made {found.lookups} lookup{found.lookups === 1 ? '' : 's'} in {Math.round(found.seconds)} seconds. {stepWords(found.tools)}. Written by {found.by}{found.switched ? ', standing in for Claude Opus 5.5' : ''}. FinGence filled in every figure and worked out the last line of each item from the records. Nothing was settled or changed.</p>
            </details>
        </> : null}
    </section>;
}
