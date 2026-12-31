/**
 * The model this person chose, kept in this browser. Nothing chosen means the usual one. A choice is never taken back by itself: someone
 * who chose Qwen4 so that nothing leaves SAIC must not find the next question sent to another company.
 * Every request for an answer, a review or a report reads it here, so the pages need not pass it along.
 */
import { CLAUDE_ID, GB10_ID, looksThingsUp, modelIdSchema, type ModelList, type ModelOption } from './index';

const KEY = 'fingence-ai-model-v1';
const listeners = new Set<() => void>();
/** A choice that could not be written down (private browsing, blocked storage) still holds until the page is left. */
let here: string | null | undefined;
export function chosenModel(): string | null {
    if (here !== undefined) return here;
    // Someone who chose Claude keeps Claude when its version changes.
    try { const v = modelIdSchema.safeParse(localStorage.getItem(KEY)); return !v.success ? null : v.data.startsWith('claude-') ? CLAUDE_ID : v.data; } catch { return null; }
}
export function chooseModel(id: string | null) {
    here = id;
    try { if (id === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, id); here = undefined; } catch { /* held above */ }
    for (const tell of listeners) tell();
}
/** For useSyncExternalStore; another tab's choice arrives too. */
export function onModelChoice(tell: () => void) {
    listeners.add(tell);
    const other = (e: StorageEvent) => { if (e.key === KEY || e.key === null) tell(); };
    if (typeof window !== 'undefined') window.addEventListener('storage', other);
    return () => { listeners.delete(tell); if (typeof window !== 'undefined') window.removeEventListener('storage', other); };
}

/** For the smaller path, which is Groq's: the chosen model. Qwen4 is named too, so that the server refuses instead of using its usual Groq model. */
export const groqField = (): { model?: string } => { const id = chosenModel(); return id && id !== CLAUDE_ID ? { model: id } : {}; };
/** The chosen model that looks things up itself, for the server's agent; nothing when the usual one should. */
export const agentField = (): { model?: string } => { const id = chosenModel(); return id && looksThingsUp(id) ? { model: id } : {}; };
/** A Groq model answers questions and writes the report, without the agent. */
export const choseGroq = () => { const id = chosenModel(); return !!id && !looksThingsUp(id); };
/** Qwen4 was chosen: nothing may go to an outside AI company. */
export const choseInside = () => chosenModel() === GB10_ID;
let usual: string | null = null;
/** Qwen4 does the work, on a machine other people use too, so nothing starts there without a click. */
export const onSharedMachine = () => (chosenModel() ?? usual) === GB10_ID;
let gb10Here = false;
/** What the server said: a GB10 is set up on its computer. */
export const noteGb10 = (here: boolean) => { gb10Here = here; };
/** While the list cannot be read, whether Qwen4 could be the one that works. Where it cannot, as on the live site, everything goes on as without a list. */
export const insideIsPossible = () => choseInside() || gb10Here;
/** The chosen model in the words of a note: "Claude took too long…". */
export const chosenName = () => onSharedMachine() ? 'Qwen4' : 'Claude';

export async function loadModels(): Promise<ModelList | null> {
    try {
        const r = await fetch('/api/ai/models', { cache: 'no-store' });
        if (!r.ok) return null;
        const list = await r.json() as ModelList;
        usual = list.usual;
        const id = chosenModel();
        if (!id || list.models.some(m => m.id === id)) return list;
        const gone: ModelOption = { id, name: list.left.find(l => l.id === id)?.name ?? (id === GB10_ID ? 'Qwen4 35B' : id), from: id === GB10_ID ? 'GB10 at SAIC' : id === CLAUDE_ID ? 'Anthropic' : 'Groq', does: looksThingsUp(id) ? 'EVERYTHING' : 'ANSWERS', ready: false, note: 'You chose this one, but it is not offered here right now. Until you choose another, FinGence\'s fixed rules answer.' };
        return { ...list, models: [...list.models, gone] };
    } catch { return null; }
}
export { CLAUDE_ID, GB10_ID };
