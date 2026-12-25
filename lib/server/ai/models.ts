import 'server-only';
import { CLAUDE_ID, GB10_ID, type ModelList, type ModelOption } from '../../ai-models/index';
import { claudeDoes } from './claude';
import { gb10Answers, gb10Config } from './gb10';
import { GROQ_MODELS, groqKeys, listGroqModels } from './groq';
import { aiGatewayEnabled } from './groq-interpreter';

/**
 * The models a person can choose here. Groq's come from Groq itself, so a new one appears by itself and a retired one goes, with
 * the reason beside each that cannot do this work. Being listed is not a promise that a model answers well: every answer still
 * passes the same checks, whichever model wrote it.
 */
type Listed = { id: string; name?: string; active?: boolean; context_window?: number; input_modalities?: string[]; output_modalities?: string[]; supported_features?: string[] };
type Deps = { fetch?: typeof fetch };
/** One question with its records needs about 8,000 tokens in and out; the smallest model that holds that easily. */
const MIN_CONTEXT = 32_000, KEEP_MS = 600_000;
const NAMES: Record<string, string> = { 'openai/gpt-oss-120b': 'GPT OSS 120B', 'openai/gpt-oss-20b': 'GPT OSS 20B', 'qwen/qwen3.8-27b': 'Qwen3.8 27B' };
const nameOf = (m: Listed) => NAMES[m.id] ?? (m.name ?? m.id).replace(/^[^/\s]+\//, '').slice(0, 60);

function whyNot(m: Listed): string | null {
    const to = m.output_modalities ?? [], from = m.input_modalities ?? [];
    if (!from.includes('text') || !to.includes('text')) return 'It is made for speech, not for text.';
    if (/guard/i.test(m.id)) return 'It is made for safety checks, not for answers.';
    if ((m.context_window ?? 0) < MIN_CONTEXT) return 'It can read too little at once.';
    if (!m.supported_features?.some(f => f === 'json_mode' || f === 'structured_outputs')) return 'It cannot keep to the answer format FinGence checks.';
    return null;
}

let kept: { at: number; models: Listed[] } | null = null;
export const forgetModels = () => { kept = null; };
/** Null when Groq cannot say, and then the models FinGence already knows are offered. */
async function groqModels(deps: Deps): Promise<Listed[] | null> {
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.models;
    const key = groqKeys()[0];
    if (!key) return null;
    try {
        const models = ((await listGroqModels(key, deps.fetch)) as Listed[] | undefined)?.filter(m => typeof m?.id === 'string' && m.active !== false);
        if (!models?.length) return null;
        kept = { at: Date.now(), models };
        return models;
    } catch { return null; }
}

type GroqChoice = { id: string; name: string; /** It cannot be held to the format, so the format is told in words. */ loose: boolean };
async function groqChoices(deps: Deps): Promise<{ can: GroqChoice[]; left: ModelList['left'] }> {
    if (!aiGatewayEnabled()) return { can: [], left: [] };
    const listed = await groqModels(deps);
    if (!listed) return { can: GROQ_MODELS.map(id => ({ id, name: nameOf({ id }), loose: false })), left: [] };
    const known = (id: string) => { const at = GROQ_MODELS.indexOf(id); return at < 0 ? GROQ_MODELS.length : at; };
    const sorted = [...listed].sort((a, b) => known(a.id) - known(b.id) || a.id.localeCompare(b.id));
    return {
        can: sorted.filter(m => !whyNot(m)).map(m => ({ id: m.id, name: nameOf(m), loose: !GROQ_MODELS.includes(m.id) && !m.supported_features?.includes('structured_outputs') })),
        left: sorted.flatMap(m => { const why = whyNot(m); return why ? [{ id: m.id, name: nameOf(m), why }] : []; }),
    };
}
/** The Groq model a request names, if it is one a person can choose here. */
export async function groqChoice(id: string, deps: Deps = {}): Promise<GroqChoice | null> {
    return (await groqChoices(deps)).can.find(m => m.id === id) ?? null;
}

export async function modelList(deps: Deps = {}): Promise<ModelList> {
    const [groq, gb10] = await Promise.all([groqChoices(deps), gb10Config() ? gb10Answers(deps.fetch) : null]), models: ModelOption[] = [];
    if (claudeDoes('assistant')) models.push({ id: CLAUDE_ID, name: 'Claude Opus 5.5', from: 'Anthropic', does: 'EVERYTHING', ready: true, note: 'Looks things up step by step. The most reliable in FinGence\'s own tests.' });
    if (gb10 !== null) models.push({ id: GB10_ID, name: 'Qwen4 35B', from: 'GB10 at SAIC', does: 'EVERYTHING', ready: gb10, note: 'Runs inside SAIC, so what it reads goes to no outside AI company. Slower, and a little less reliable.' });
    for (const m of groq.can) models.push({ id: m.id, name: m.name, from: 'Groq', does: 'ANSWERS', ready: true, note: 'For answers and the AI report. Fast, with a small daily allowance.' });
    return { usual: models[0]?.id ?? null, models, left: groq.left };
}
