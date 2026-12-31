import 'server-only';
import { CLAUDE_ID, GB10_ID, type ModelList, type ModelOption } from '../../ai-models/index';
import { modelName } from '../../fin/agent-wire';
import { CLAUDE_MODEL, CLAUDE_TASKS, claudeDoes, usualClaude, type ClaudeTaskName } from './claude';
import { gb10Answers, gb10Config } from './gb10';
import { GROQ_MODELS, groqKeys, listGroqModels } from './groq';
import { aiGatewayEnabled } from './groq-interpreter';

/**
 * The models a person can choose here. Groq's come from Groq itself, so a new one appears by itself and a retired one goes, with
 * the reason beside each that cannot do this work. Being listed is not a promise that a model answers well: every answer still
 * passes the same checks, whichever model wrote it.
 */
type Listed = { id: string; name?: string; active?: boolean; context_window?: number; input_modalities?: string[]; output_modalities?: string[]; supported_features?: string[] };
type Deps = { fetch?: typeof fetch; newest?: () => Promise<string> };
/** One question with its records needs about 8,000 tokens in and out; the smallest model that holds that easily. */
const MIN_CONTEXT = 32_000, KEEP_MS = 600_000, AGAIN_MS = 60_000;
const NAMES: Record<string, string> = { 'openai/gpt-oss-120b': 'GPT OSS 120B', 'openai/gpt-oss-20b': 'GPT OSS 20B', 'qwen/qwen3.8-27b': 'Qwen3.8 27B' };
/** What FinGence's own tests on the public samples showed: Claude on 31 December 2026, Groq's models on 25 December 2026. */
const TRIED: Record<string, string> = {
    [CLAUDE_MODEL]: 'Right on 50 of 50 test questions.',
    'openai/gpt-oss-120b': 'Fast. Right on 7 of 12 test questions, and gave no answer to most of the others.',
    'qwen/qwen3.8-27b': 'Fast. Right on 6 of 12 test questions, and gave no answer to most of the others.',
    'openai/gpt-oss-20b': 'Rarely gives an answer FinGence can use: 1 of 12 test questions.',
};
const nameOf = (m: Listed) => NAMES[m.id] ?? (m.name ?? m.id).replace(/^[^/\s]+\//, '').slice(0, 60);

function whyNot(m: Listed): string | null {
    const to = m.output_modalities, from = m.input_modalities;
    // Listed by name only: the ones FinGence knows are known to do the work, and of any other nobody can say.
    if (!to || !from) return GROQ_MODELS.includes(m.id) ? null : 'Groq does not say what it can do.';
    if (!from.includes('text') || !to.includes('text')) return 'It is made for speech, not for text.';
    if (/guard/i.test(m.id)) return 'It is made for safety checks, not for answers.';
    if ((m.context_window ?? 0) < MIN_CONTEXT) return 'It can read too little at once.';
    if (!m.supported_features?.some(f => f === 'json_mode' || f === 'structured_outputs')) return 'It cannot keep to the answer format FinGence checks.';
    return null;
}

/** `until`: when Groq is asked again. After a failure that is a minute, and the last list stays meanwhile, so no question waits for Groq each time. */
let kept: { until: number; models: Listed[] | null } | null = null;
export const forgetModels = () => { kept = null; };
/** Null when Groq cannot say, and then the models FinGence already knows are offered. */
async function groqModels(deps: Deps): Promise<Listed[] | null> {
    if (kept && Date.now() < kept.until) return kept.models;
    const key = groqKeys()[0];
    if (!key) return null;
    const models = ((await listGroqModels(key, deps.fetch).catch(() => undefined)) as Listed[] | undefined)?.filter(m => typeof m?.id === 'string' && m.active !== false);
    kept = models?.length ? { until: Date.now() + KEEP_MS, models } : { until: Date.now() + AGAIN_MS, models: kept?.models ?? null };
    return kept.models;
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

/** With nothing chosen, Claude does what it is turned on for. A GB10 takes over by itself only where Claude is on for nothing, so setting one up changes nothing for anyone else. */
export const usualFor = (task: ClaudeTaskName) => claudeDoes(task) ? CLAUDE_ID : !CLAUDE_TASKS.some(claudeDoes) && gb10Config() ? GB10_ID : null;

export async function modelList(deps: Deps = {}): Promise<ModelList> {
    const claudeOn = claudeDoes('assistant');
    const [groq, gb10, claude] = await Promise.all([groqChoices(deps), gb10Config() ? gb10Answers(deps.fetch) : null, claudeOn ? usualClaude(deps.newest) : null]), models: ModelOption[] = [];
    if (claude) models.push({ id: CLAUDE_ID, name: modelName(claude), from: 'Anthropic', does: 'EVERYTHING', ready: true, note: `Looks things up step by step. ${claude === CLAUDE_MODEL ? TRIED[claude] : 'The newest Opus, not tried in FinGence yet. Its answers are checked like any other.'}` });
    if (gb10 !== null) models.push({ id: GB10_ID, name: 'Qwen4 35B', from: 'GB10 at SAIC', does: 'EVERYTHING', ready: gb10, note: 'Runs inside SAIC: the assistant\'s work goes to no outside AI company. Slower. Right on 44 and 45 of 50 test questions.' });
    for (const m of groq.can) models.push({ id: m.id, name: m.name, from: 'Groq', does: 'ANSWERS', ready: true, note: TRIED[m.id] ?? 'Not tried in FinGence yet. Its answers are checked like any other.' });
    // The usual one stays the usual one while it does not answer: another taking over quietly could send the work outside SAIC.
    return { usual: usualFor('assistant') ?? groq.can[0]?.id ?? null, models, left: groq.left };
}
