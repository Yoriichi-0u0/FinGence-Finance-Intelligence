'use client';
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { Check, FileSearch, ListChecks, Scale } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { button, primaryButton } from '@/components/demo/shared';
import { useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { insideIsPossible, onSharedMachine } from '@/lib/ai-models/choice';
import { needsYou } from '@/lib/demo/attention';
import { itemOf } from '@/lib/workspace/work';
import { FIRST_ITEMS, stepWords } from '@/lib/fin/agent-wire';
import { monthEnd, partOnClick, type MonthEndDone, type MonthEndState } from '@/lib/fin/month-end-client';
import { leftForAClick, startsItself, whyItWaits } from '@/lib/fin/starts-itself';
import { ClaudeSentences } from './claude-answer';
import { useFin } from './fin';
import { beginsNow, useModels, useWorker } from './models';
import { KeptWords } from './review';

/** Whether this person may have it done here: it is turned on, they may use AI, and nothing is paused. */
function useMay() {
    const { enabled, session } = useWorkspace(), { list, chosen } = useModels(), [here, setHere] = useState(false), allowed = enabled && !!session?.ai.enabled && !session.processing.paused;
    useEffect(() => { let live = true; if (allowed) void monthEnd.available().then(yes => { if (live) setHere(yes); }); return () => { live = false; }; }, [allowed, chosen]);
    return { here, allowed, list, chosen, session };
}

/** In the shell, so it begins as soon as a run is processed, whatever page the person is on. It draws nothing. */
export function MonthEndStarts() {
    const { context, savedRun, status } = useDemoProcessing(), { here, allowed, list, chosen, session } = useMay(), id = context?.processingId, open = useMemo(() => needsYou(context).length, [context]);
    useEffect(() => {
        if (!id || !open) return;
        const moment = { here, allowed, ready: status === 'ready', reopened: !!savedRun, started: monthEnd.wasStarted(id), modelsKnown: !!list || !insideIsPossible(), shared: onSharedMachine(), paused: !!session?.fin?.paused };
        if (leftForAClick(moment)) monthEnd.leave(id);
        if (!startsItself(moment)) return;
        beginsNow(`month-end ${id}`); void monthEnd.start(id, null, undefined, 'FIRST');
    }, [id, open, here, allowed, status, savedRun, list, chosen, session]);
    return null;
}

/**
 * The month-end check of the run on screen: the AI goes through the open items, the page shows each step, and every item ends
 * with one exact thing to compare or to find, which FinGence worked out and the AI did not. For a run processed here it begins by
 * itself (MonthEndStarts); one opened from History shows what the team already has, or waits for a click.
 */
export function MonthEndCheck({ c, open }: { c: ProcessingContext; open: number }) {
    const { savedRun, status } = useDemoProcessing(), { here, allowed, session } = useMay(), name = useFin()?.name ?? 'Fin', id = c.processingId;
    const state = useSyncExternalStore(monthEnd.on, () => monthEnd.of(id), () => null);
    useEffect(() => { if (session && open && status === 'ready') void monthEnd.look(id, savedRun); }, [session, open, status, savedRun, id]);
    const model = useWorker(`month-end ${id}`, state?.status === 'RUNNING');
    // What was found stays readable when AI is turned off later. Starting one needs it on, and something to look into.
    if (!state || !open || (!(here && allowed) && state.status !== 'DONE')) return null;
    return <MonthEndCard state={state} items={needsYou(c).map(itemOf)} name={name} model={model} open={open} onStart={here && allowed ? () => { beginsNow(`month-end ${id}`); void monthEnd.start(id, savedRun, undefined, partOnClick(state), true); } : null} paused={!savedRun && !!session?.fin?.paused} left={!savedRun && monthEnd.wasLeft(id)} />;
}

const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]', items = (n: number) => `${n} open item${n === 1 ? '' : 's'}`;
type CheckedReply = Extract<MonthEndDone, { status: 'CHECKED' }>;
/** What was found about the items that are open on the page now, and how many of those it does not cover. */
function stillOpen(r: CheckedReply, names?: string[]): CheckedReply {
    if (!names) return r;
    const items = r.items.filter(i => names.includes(i.item)), left = names.filter(n => !r.items.some(i => i.item === n)).length;
    return { ...r, items, left, more: Math.min(r.more ?? 0, left) };
}
/** The card by itself, drawn from its state alone. */
export function MonthEndCard({ state, items: names, name, model = 'Claude', open, paused = false, left = false, onStart }: { state: MonthEndState; /** What is open on the page. What someone explained since is not gone through here any more. */ items?: string[]; name: string; /** The model that works, or would. */ model?: string; open: number; /** It would have started by itself, and the team has paused that. */ paused?: boolean; /** A pause held it back, also when that has ended. */ left?: boolean; onStart: (() => void) | null }) {
    const heading = useId(), checked = (r?: MonthEndDone) => r?.status === 'CHECKED' ? stillOpen(r, names) : null, found = checked(state.status === 'DONE' ? state.reply : state.status === 'RUNNING' ? state.shown : undefined);
    const running = state.status === 'RUNNING', done = state.status === 'DONE' ? state : null, more = found?.more ?? 0, first = running && state.part === 'FIRST' && open > FIRST_ITEMS;
    return <section aria-labelledby={heading} data-month-end={state.status} className="mt-5 [.selvedge+&]:mt-11 rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7 print:hidden">
        <h2 id={heading} className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.01em]"><ListChecks aria-hidden="true" size={21} className="shrink-0 text-[var(--brand)]" />{running ? `${name} is going through ${found ? `the other ${more}` : first ? `the first ${FIRST_ITEMS} of ${items(open)}` : items(open)}` : found ? found.left ? `${found.items.length} of ${items(open)}, looked into` : 'Every open item, looked into' : 'Ready to close the month?'}</h2>
        {state.status === 'IDLE' || state.status === 'ENDED' ? <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className={`${quiet} max-w-[60ch]`} role={state.status === 'ENDED' ? 'status' : undefined}>{state.status === 'ENDED' ? `${state.note} The open items are the same as before.` : `${whyItWaits(name, paused, left)}${name} looks into ${open === 1 ? 'the open item' : `each of the ${open} open items`} and tells you what to compare or which paper to find. It uses ${model} and changes nothing.`}</p>
            {onStart ? <button type="button" onClick={onStart} className={state.status === 'ENDED' ? button : primaryButton}>{state.status === 'ENDED' ? 'Try again' : `Check ${items(open)}`}</button> : null}
        </div> : null}
        {state.status === 'RUNNING' ? <div className="mt-3">
            <ol className="space-y-1.5 text-[15px] text-[var(--muted)]">{state.steps.map((tools, i) => { const now = i === state.steps.length - 1; return <li key={i} className="flex items-start gap-2">{now ? <span aria-hidden="true" className="mx-1 mt-2 size-2 shrink-0 animate-pulse rounded-full bg-[var(--brand)]" /> : <Check aria-hidden="true" size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-[var(--good)]" />}<span className={now ? 'text-[var(--ink)]' : ''}>{stepWords(tools)}</span></li>; })}</ol>
            <p role="status" className="mt-2 text-[14px] text-[var(--muted)]">{state.steps.length ? `${model} is working${model.startsWith('Claude') ? ', which takes about half a minute' : ''}. You can read on, or open another page.` : `${model} is reading the verified records…`}</p>
        </div> : null}
        {done && !found ? <p className={`${quiet} mt-2`}>Nothing is open in this period, so there was nothing to look into.</p> : null}
        {found ? <>
            <ol className="mt-1 divide-y divide-[var(--border)]">{found.items.map(i => <li key={i.item} className="py-4">
                <h3 className="text-[17px] font-semibold tabular-nums">{i.title}</h3>
                <p className={`${quiet} mt-1 max-w-[75ch]`}><ClaudeSentences plain sentences={i.sentences} /></p>
                <p className="mt-2.5 flex max-w-[75ch] items-start gap-2 text-[16px] font-medium leading-relaxed">{i.end.kind === 'ASK' ? <FileSearch aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--brand)]" /> : <Scale aria-hidden="true" size={19} className="mt-[3px] shrink-0 text-[var(--brand)]" />}<span>{i.end.kind === 'ASK' ? <><span className="text-[var(--muted)]">Find: </span>{i.end.text}</> : i.end.text}</span></p>
            </li>)}</ol>
            {done && found.left ? <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-[var(--border)] py-4">
                <p role={done.note ? 'status' : undefined} className="text-[15px] font-medium text-[var(--warn-ink)]">{done.note ? `${done.note} ` : ''}{items(found.left)} {found.left === 1 ? 'is' : 'are'} not covered here. {found.left === 1 ? 'It is' : 'They are'} still on this page.</p>
                {more && onStart ? <button type="button" onClick={onStart} className={button}>{more === 1 ? 'Check the last one' : `Check the other ${more}`}</button> : null}
            </div> : null}
            <details className="border-t border-[var(--border)] pt-3 text-[14px] leading-relaxed text-[var(--muted)]">
                <summary className="min-h-11 cursor-pointer content-center font-medium">How {name} worked</summary>
                <p className="max-w-[75ch] pb-1"><KeptWords kept={done?.kept} />{name} made {found.lookups} lookup{found.lookups === 1 ? '' : 's'} in {Math.round(found.seconds)} seconds. {stepWords(found.tools)}. Written by {found.by}{found.switched ? ', standing in for the usual Claude model' : ''}. FinGence filled in every figure and worked out the last line of each item from the records. Nothing was settled or changed.</p>
            </details>
        </> : null}
    </section>;
}
