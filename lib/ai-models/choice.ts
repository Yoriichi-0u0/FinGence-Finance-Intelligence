/**
 * The model this person chose, kept in this browser. Nothing chosen, or a choice the server no longer offers, means the usual one.
 * Every request for an answer, a review or a report reads it here, so the pages need not pass it along.
 */
import { CLAUDE_ID, GB10_ID, looksThingsUp, modelIdSchema, type ModelList } from './index';

const KEY = 'fingence-ai-model-v1';
const listeners = new Set<() => void>();
/** A choice that could not be written down (private browsing, blocked storage) still holds until the page is left. */
let here: string | null | undefined;
export function chosenModel(): string | null {
    if (here !== undefined) return here;
    try { const v = modelIdSchema.safeParse(localStorage.getItem(KEY)); return v.success ? v.data : null; } catch { return null; }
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

/** The chosen Groq model, for the smaller path; nothing when another kind is chosen. */
export const groqField = (): { model?: string } => { const id = chosenModel(); return id && !looksThingsUp(id) ? { model: id } : {}; };
/** The chosen model that looks things up itself, for the server's agent; nothing when the usual one should. */
export const agentField = (): { model?: string } => { const id = chosenModel(); return id && looksThingsUp(id) ? { model: id } : {}; };
/** A Groq model answers questions and writes the report, without the agent. */
export const choseGroq = () => 'model' in groqField();
/** The chosen model in the words of a note: "Claude took too long…". */
export const chosenName = () => chosenModel() === GB10_ID ? 'Qwen4' : 'Claude';

export async function loadModels(): Promise<ModelList | null> {
    try {
        const r = await fetch('/api/ai/models', { cache: 'no-store' });
        if (!r.ok) return null;
        const list = await r.json() as ModelList;
        // One that is no longer offered would fail every question, so the usual one takes over.
        const id = chosenModel();
        if (id && !list.models.some(m => m.id === id)) chooseModel(null);
        return list;
    } catch { return null; }
}
export { CLAUDE_ID, GB10_ID };
