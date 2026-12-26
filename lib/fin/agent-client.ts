/**
 * The browser's side of a question to Claude: which saved run it is about, the request, the steps as they come, and what
 * happens when Claude gives no answer. Only an unavailable Claude goes on to the assistant's other AI; a refusal, a limit
 * or an answer that failed its checks ends at FinGence's own rules, so no other model is asked until one says yes.
 */
import { agentField, choseGroq, choseInside, chosenName, noteGb10, onSharedMachine } from '../ai-models/choice';
import type { ProcessingContext } from '../demo/pipeline';
import { AGENT_VERSION, type AgentReply, type AgentRequestBody } from './agent-wire';

/** Qwen4 can do what Claude is not turned on for here, but only for someone who chose it. Ask again when the choice changes. */
const forThisPerson = (s: { available?: unknown; inside?: unknown }) => { noteGb10(s.inside === true); return s.available === true || (s.inside === true && choseInside()); };
export async function agentAvailable(): Promise<boolean> {
    try { const r = await fetch('/api/ai/agent', { cache: 'no-store' }); return r.ok && forThisPerson(await r.json()); }
    catch { return false; }
}

/** Whether any AI answers here. `backup` is null until its check is back, and then nothing is known yet: not "off". */
export const aiHere = (claude: boolean, backup: boolean | null): boolean | null => claude || backup;

const NOT_SAVED = 'This period is not in your History with its documents yet, so Claude cannot read it.';
const found = new Map<string, string>();
/** Periods History did not have, and when it was asked: not asked again for a moment, as a run may still be saving. */
const missed = new Map<string, number>(), MISS_MS = 10_000;
/** The saved run behind what is on screen: the one reopened from History, or the one this processing was saved as. */
export async function savedRunId(context: Pick<ProcessingContext, 'processingId'>, reopened: { id: string } | null): Promise<string | null> {
    if (reopened) return reopened.id;
    const known = found.get(context.processingId);
    if (known) return known;
    if (Date.now() - (missed.get(context.processingId) ?? -Infinity) < MISS_MS) return null;
    try {
        const r = await fetch('/api/workspace/history?scope=mine', { cache: 'no-store' });
        const runs = r.ok ? (await r.json() as { runs?: { id: string; processingId: string; filesKept: boolean }[] }).runs : undefined;
        const run = runs?.find(x => x.processingId === context.processingId && x.filesKept);
        if (run) { found.set(context.processingId, run.id); missed.delete(context.processingId); }
        else if (runs) missed.set(context.processingId, Date.now());
        return run?.id ?? null;
    } catch { return null; }
}

/**
 * SHOW: there is something to show. RULES: FinGence's fixed rules answer, and no other AI is asked. OTHER_AI: the
 * assistant's other AI answers from the start. `note` tells the person why, in either case. `code` is the server's.
 */
export type AgentTurn = { go: 'SHOW'; reply: Extract<AgentReply, { status: 'ANSWERED' | 'REFUSED' }> } | { go: 'RULES' | 'OTHER_AI'; note: string; code: string };
export const BACKUP_ANSWERS = 'Claude cannot be reached right now, so the backup AI answers this one.';
/** Why something else answers instead of Claude, in words for the person. */
export const ENDED: Record<Extract<AgentReply, { status: 'FALL_BACK' }>['reason'], string> = {
    UNAVAILABLE: BACKUP_ANSWERS,
    REFUSED: 'Claude declined this question, so here is FinGence\'s fixed-rule answer.',
    TOO_LONG: 'Claude\'s answer ran too long, so here is FinGence\'s fixed-rule answer.',
    LIMIT: 'Claude took too long on this one, so here is FinGence\'s fixed-rule answer.',
    CHECK_FAILED: 'Claude\'s answer did not pass FinGence\'s checks, so here is the fixed-rule answer instead.',
};
/** These stop the person's AI altogether, so no other AI is tried. */
const STOPS: Record<string, string> = {
    BUSY: 'I\'m still working on your last question, perhaps in another tab. Here is FinGence\'s fixed-rule answer meanwhile.',
    AI_OFF: 'AI is turned off for your organization, so here is FinGence\'s fixed-rule answer.', PROCESSING_PAUSED: 'Processing is paused, so here is FinGence\'s fixed-rule answer.',
    SIGN_IN_REQUIRED: 'Please sign in again to use the AI. Here is FinGence\'s fixed-rule answer.', SESSION_ENDED: 'Please sign in again to use the AI. Here is FinGence\'s fixed-rule answer.',
};

export async function askAgentTurn(saved: string | null | Promise<string | null>, body: Omit<AgentRequestBody, 'version' | 'run'>, onStep: (tools: string[]) => void): Promise<AgentTurn> {
    // The person chose a Groq model: it answers from the start, and nothing went wrong that needs a note.
    if (choseGroq()) return { go: 'OTHER_AI', note: '', code: 'CHOSEN' };
    const name = chosenName(), inside = onSharedMachine(), chosen = agentField();
    // Qwen4 was chosen so that nothing leaves SAIC: the fixed rules answer instead of it, never Groq.
    const away = `${name} cannot be reached right now, so here is FinGence's fixed-rule answer.`;
    const without = (note: string, code: string): AgentTurn => inside ? { go: 'RULES', note: note === BACKUP_ANSWERS ? away : note.replace('Claude', name), code } : { go: 'OTHER_AI', note, code };
    // What happens first, before any lookup: the saved run is found, and the server reads its documents again. Said at once, not after the wait.
    onStep([]);
    const run = await saved;
    if (!run) return without(NOT_SAVED, 'NOT_SAVED');
    let response: Response;
    try { response = await fetch('/api/ai/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: AGENT_VERSION, run, ...body, ...chosen } satisfies AgentRequestBody) }); }
    catch { return without(ENDED.UNAVAILABLE, 'UNREACHABLE'); }
    if (!response.ok || !response.body) {
        const { code = `HTTP_${response.status}`, reason } = await response.json().catch(() => ({})) as { code?: string; reason?: string };
        // A run deleted since it was found is looked up afresh for the next question.
        if (response.status === 404) for (const [id, saved] of found) if (saved === run) found.delete(id);
        return STOPS[code] ? { go: 'RULES', note: STOPS[code], code } : without(reason ?? ENDED.UNAVAILABLE, code);
    }
    const reply = await readReply(response.body, onStep);
    // A stream that broke may already have been paid for and may have been refused, so it is not asked of another AI.
    if (!reply) return { go: 'RULES', note: 'The connection broke before the answer arrived, so here is FinGence\'s fixed-rule answer.', code: 'STREAM_BROKEN' };
    if (reply.status !== 'FALL_BACK') return { go: 'SHOW', reply };
    if (reply.reason === 'UNAVAILABLE') return reply.next === 'GROQ' ? without(ENDED.UNAVAILABLE, reply.code) : { go: 'RULES', note: away, code: reply.code };
    return { go: reply.next === 'GROQ' ? 'OTHER_AI' : 'RULES', note: ENDED[reply.reason].replace('Claude', name), code: reply.code };
}

/** The tasks Claude does over a saved run, by the address each one has. */
export type RunTaskName = 'review' | 'report' | 'month-end';
/** Whether Claude does this kind of work here. */
export async function taskAvailable(task: RunTaskName): Promise<boolean> {
    try { const r = await fetch(`/api/ai/agent/${task}`, { cache: 'no-store' }); return r.ok && forThisPerson(await r.json()); }
    catch { return false; }
}
/** One task over a saved run: its reply, or a code for why there is none. `onTools` is given every lookup so far, and the latest ones apart. */
export async function runTask<R>(task: RunTaskName, body: object, onTools: (tools: string[], latest: string[]) => void): Promise<{ reply: R } | { code: string }> {
    try {
        const response = await fetch(`/api/ai/agent/${task}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify('model' in body ? body : { ...body, ...agentField() }) });
        if (!response.ok || !response.body) return { code: (await response.json().catch(() => ({})) as { code?: string }).code ?? `HTTP_${response.status}` };
        const tools: string[] = [], reply = await readReply<R>(response.body, more => { tools.push(...more); onTools([...tools], more); });
        return reply ? { reply } : { code: 'STREAM_BROKEN' };
    } catch { return { code: 'UNAVAILABLE' }; }
}

/** The reply at the end of a stream of steps, or null when it broke before one came. */
export async function readReply<R = AgentReply>(body: ReadableStream<Uint8Array>, onStep: (tools: string[]) => void): Promise<R | null> {
    const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
    let rest = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            rest += value ?? '';
            const lines = rest.split('\n');
            rest = lines.pop()!;
            for (const line of lines) {
                const event = JSON.parse(line) as { type: 'step'; tools: string[] } | { type: 'done'; reply: R };
                if (event.type === 'done') return event.reply;
                onStep(event.tools);
            }
            if (done) return null;
        }
    } catch { return null; }
    finally { reader.cancel().catch(() => undefined); }
}
