'use client';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { agentField, chooseModel, chosenModel, chosenName, CLAUDE_ID, GB10_ID, loadModels, onModelChoice } from '@/lib/ai-models/choice';
import type { ModelList, ModelOption } from '@/lib/ai-models';

/**
 * Which AI model works for this person, on screen: the list beside the message box, and the name every page uses for the model
 * that is working. The choice itself, and what each request carries, is lib/ai-models/choice.ts.
 */

/** The model that answers: the chosen one, or the usual one. Null while the list is not known. */
export const inUse = (list: ModelList | null, chosen: string | null): ModelOption | null => list?.models.find(m => m.id === chosen) ?? list?.models.find(m => m.id === list.usual) ?? null;
/** The same, for what is said about it. Someone who chose Qwen4 is never told of another company, also while the list cannot be read. */
export const answers = (list: ModelList | null, chosen: string | null): ModelOption | null => list || chosen !== GB10_ID ? inUse(list, chosen) : { id: GB10_ID, name: 'Qwen4', from: '', does: 'EVERYTHING', ready: true, note: '' };
/** The model for Fin's own review and the month-end check. One that only answers leaves those to the usual one. */
export function reviewerOf(list: ModelList | null, chosen: string | null): ModelOption | null {
    const now = inUse(list, chosen), usual = inUse(list, null);
    return now?.does === 'EVERYTHING' ? now : usual?.does === 'EVERYTHING' ? usual : null;
}
/** The name of a model, or of the usual one for null. Before the list is there, the short name. */
export const nameOf = (list: ModelList | null, id: string | null): string => inUse(list, id)?.name ?? (id === GB10_ID ? 'Qwen4' : 'Claude');
/** With one model or none there is nothing to choose. */
export const offered = (list: ModelList | null): list is ModelList => !!list && list.models.length > 1;
/** The usual model is kept as "no choice", so it changes with FinGence. One inside SAIC is always named: nothing else may step in for it. */
export const idToKeep = (list: ModelList, id: string): string | null => id === list.usual && id !== GB10_ID ? null : id;
/** `period`: one is open. `agent`: the model that looks things up can be asked here. `backup`: Groq answers when Claude cannot. */
export type Standing = { period: boolean; agent: boolean; backup: boolean };
/** Where the next question goes, said before it is sent. Empty when it goes nowhere. */
export function goesTo(m: ModelOption, { period, agent, backup }: Standing): string {
    if (m.id === GB10_ID) return !m.ready || !agent ? `${m.name} cannot be reached right now, so FinGence's fixed rules answer and nothing is sent.`
        : period ? `Your question, the names in this period and the records ${m.name} looks up stay inside SAIC and go to no outside AI company.` : `${m.name} answers once a period is open. Until then nothing is sent.`;
    if (m.id === CLAUDE_ID && m.ready && period && agent) return `Your question, the names in this period and the records Claude looks up to answer are sent to Anthropic${backup ? ', or to Groq when Claude cannot be reached' : ''}.`;
    if (m.id === CLAUDE_ID && !backup) return '';
    if (m.id !== CLAUDE_ID && !m.ready) return `${m.name} is not available right now, so FinGence's fixed rules answer.`;
    return period ? 'Your question, your recent messages, the names in this period and the checked figures needed to answer are sent to Groq.' : 'Your question and your recent messages are sent to Groq.';
}
type Group = { from: string; models: ModelOption[]; /** What every model here says of itself, when there are several. */ note: string | null; answersOnly: boolean };
export const groupsOf = (list: ModelList): Group[] => [...new Set(list.models.map(m => m.from))].map(from => {
    const models = list.models.filter(m => m.from === from);
    return { from, models, note: models.length > 1 && models.every(m => m.note === models[0].note) ? models[0].note : null, answersOnly: models.every(m => m.does === 'ANSWERS') };
});

// One list for every part of the page, read when the app opens and again whenever the picker does.
let known: ModelList | null = null;
const listeners = new Set<() => void>(), watch = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const show = (list: ModelList | null) => { known = list; for (const tell of listeners) tell(); };
let reader = 0, reading: Promise<void> | null = null;
/** Nobody here may use AI, or someone else may: what was read before is not theirs, and nor is an answer still on its way. */
export const forgetModels = () => { reader++; reading = null; show(null); };
/** Reads the list. One that was there stays when it cannot be read again. */
export function readModels(): Promise<void> {
    const mine = reader;
    return reading ??= loadModels().then(list => { if (mine !== reader) return; reading = null; if (list) show(list); });
}
/** The list, read first where it is not known yet. Null when it cannot be read. */
export async function modelsNow(): Promise<ModelList | null> { if (!known) await readModels(); return known; }
export function useModels() {
    const list = useSyncExternalStore(watch, () => known, () => null), chosen = useSyncExternalStore(onModelChoice, chosenModel, () => null);
    return { list, chosen, current: inUse(list, chosen), reviewer: reviewerOf(list, chosen) };
}

/** The model a check began with, by run: choosing another meanwhile changes the next one, not the one that is working. */
const began = new Map<string, string | null>();
export const beginsNow = (work: string) => { began.set(work, agentField().model ?? null); };
export function useWorker(work: string, running: boolean): string {
    const { list, reviewer } = useModels();
    return running && began.has(work) ? nameOf(list, began.get(work)!) : reviewer?.name ?? chosenName();
}

/** The choices themselves. Arrow keys move, Enter or a tap chooses. */
export function ModelChoices({ list, chosen, assistant, onChoose }: { list: ModelList; chosen: string | null; assistant: string; onChoose: (id: string) => void }) {
    const base = useId(), now = inUse(list, chosen), usual = reviewerOf(list, null), reasons = [...new Set(list.left.map(l => l.why))];
    const move = (e: React.KeyboardEvent<HTMLElement>) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')], at = all.indexOf(document.activeElement as HTMLElement);
        all[(at + step + all.length) % all.length]?.focus();
    };
    return <>
        <div role="radiogroup" aria-label="AI model" onKeyDown={move}>{groupsOf(list).map((g, i) => <div key={g.from} role="group" aria-labelledby={`${base}-${i}`} className="border-t border-[var(--border)] py-2 first:border-t-0 first:pt-0">
            <p id={`${base}-${i}`} className="px-3 pb-1 pt-1.5 text-[13px] font-semibold text-[var(--muted)]">{g.from}</p>
            {g.note || g.answersOnly ? <p id={`${base}-${i}-for`} className="text-pretty px-3 pb-1.5 text-[13px] leading-snug text-[var(--muted-strong)]">{g.answersOnly ? `For answers and the AI report. ${usual ? `${assistant}'s own review and the month-end check stay with ${usual.name}. ` : ''}` : ''}{g.note}</p> : null}
            {g.models.map(m => { const on = m.id === now?.id; return <button key={m.id} type="button" role="radio" aria-checked={on} aria-disabled={m.ready ? undefined : true} aria-describedby={g.note || g.answersOnly ? `${base}-${i}-for` : undefined} tabIndex={on || (!now && m === list.models[0]) ? 0 : -1} onClick={() => { if (m.ready) onChoose(m.id); }}
                className={`flex min-h-11 w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--brand)] ${on ? 'bg-[var(--brand-soft)] text-[var(--brand-ink)]' : m.ready ? 'hover:bg-[var(--surface-sunken)]' : 'cursor-not-allowed'}`}>
                <span className="min-w-0 flex-1">
                    <span className={`block text-[15px] font-semibold leading-snug ${m.ready || on ? '' : 'text-[var(--muted)]'}`}>{m.name}{m.id === list.usual ? <span className="font-normal text-[var(--muted-strong)]"> · usual</span> : null}</span>
                    {m.ready ? null : <span className="mt-0.5 block text-[13px] font-medium leading-snug text-[var(--warn-ink)]">Not reachable right now</span>}
                    {g.note ? null : <span className="mt-0.5 block text-pretty text-[13px] leading-snug text-[var(--muted-strong)]">{m.note}</span>}
                    {m.id === GB10_ID ? <span className="mt-1 block text-pretty text-[13px] leading-snug text-[var(--muted-strong)]">Reading a new file layout and matching suggestions still use Groq.</span> : null}
                </span>
                {on ? <Check aria-hidden="true" size={19} strokeWidth={2.75} className="mt-0.5 shrink-0" /> : null}
            </button>; })}
        </div>)}</div>
        {list.left.length ? <details className="border-t border-[var(--border)] pt-1 text-[13px] leading-snug">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 font-medium text-[var(--muted-strong)] hover:bg-[var(--surface-sunken)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron shrink-0 transition-transform" />{list.left.length} more Groq {list.left.length === 1 ? 'model' : 'models'} cannot be used here</summary>
            <dl className="space-y-2.5 px-3 pb-3 pt-1">{reasons.map(why => <div key={why}><dt className="font-medium text-[var(--ink)]">{why}</dt><dd className="mt-0.5 break-words text-[var(--muted)]">{list.left.filter(l => l.why === why).map(l => l.name).join(', ')}</dd></div>)}</dl>
        </details> : null}
    </>;
}

/** The name of the model that answers, where the person writes. It opens the list above it. */
export function ModelPicker({ assistant, compact }: { assistant: string; compact: boolean }) {
    const { list, chosen, current } = useModels(), [open, setOpen] = useState(false), id = useId(), whole = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null);
    const close = useCallback((back = true) => { setOpen(false); if (back) opener.current?.focus({ preventScroll: true }); }, []);
    useEffect(() => {
        if (!open) return;
        // Only the list scrolls to the chosen one, never the page behind it.
        const now = whole.current?.querySelector<HTMLElement>('[role=radio][tabindex="0"]'), box = now?.closest<HTMLElement>('[role=dialog]');
        if (now && box && now.offsetTop + now.offsetHeight > box.clientHeight) box.scrollTop = now.offsetTop - box.clientHeight / 2;
        now?.focus({ preventScroll: true });
        const outside = (e: Event) => { if (!whole.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', outside); document.addEventListener('focusin', outside);
        return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); };
    }, [open]);
    if (!offered(list) || !current) return null;
    // Esc closes the list and nothing behind it: Fin itself closes on the same key.
    return <div ref={whole} onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <button ref={opener} data-models="" type="button" aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? id : undefined} onClick={() => { if (open) { close(); return; } setOpen(true); void readModels(); }}
            className="-ml-2 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl px-2 text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-sunken)]">
            <span className="sr-only">AI model: </span><span className="truncate">{current.name}</span>{current.ready ? null : <span className="shrink-0 font-medium text-[var(--warn-ink)]">· not reachable</span>}
            <ChevronDown aria-hidden="true" size={16} className={`shrink-0 text-[var(--muted)] transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open ? <div id={id} role="dialog" aria-label="Choose the AI model" className={`absolute ${compact ? 'inset-x-3 max-h-[min(32rem,calc(100dvh-12rem))] xl:max-h-[min(32rem,calc(100dvh-15rem))]' : 'inset-x-0 max-h-[max(7rem,min(32rem,calc(100dvh-24rem)))] max-w-md lg:max-h-[min(32rem,calc(100dvh-15rem))]'} bottom-full z-10 mb-2 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[var(--ink)] shadow-[var(--shadow-raise)]`}>
            <ModelChoices list={list} chosen={chosen} assistant={assistant} onChoose={next => { chooseModel(idToKeep(list, next)); close(); }} />
            <p className="border-t border-[var(--border)] px-3 pb-1.5 pt-3 text-[13px] leading-snug text-[var(--muted)]">Your own choice, kept in this browser.</p>
        </div> : null}
    </div>;
}
