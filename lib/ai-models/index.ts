/**
 * The AI models a person can choose between, as the browser and the server both know them. Which ones exist here is decided on
 * the server (lib/server/ai/models.ts); the choice itself stays in the person's browser (./choice.ts) and goes with each request.
 */
import { z } from 'zod';

/**
 * Claude, as a choice: what the server asks when nothing is chosen, while FINGENCE_CLAUDE_TASKS turns Claude on. The id is the Opus that
 * FinGence is tested with; the server asks a newer one by itself as soon as there is one (newestOpus in lib/server/ai/claude.ts).
 */
export const CLAUDE_ID = 'claude-opus-5-6';
/** Qwen4 on the GB10 at SAIC, through a link on the same computer. */
export const GB10_ID = 'gb10/qwen4';
/** EVERYTHING: answers, the AI report, Fin's own review and the month-end check. ANSWERS: answers and the AI report. */
export type ModelOption = { id: string; name: string; from: string; does: 'EVERYTHING' | 'ANSWERS'; /** False when it does not answer right now. */ ready: boolean; note: string };
export type ModelList = { /** What answers when nothing is chosen. */ usual: string | null; models: ModelOption[]; /** Groq's other models, and why each cannot do this work. */ left: { id: string; name: string; why: string }[] };

export const modelIdSchema = z.string().max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/);
/** Models that look things up themselves, step by step. Every other one is Groq's, on the smaller path. */
export const looksThingsUp = (id: string) => id === CLAUDE_ID || id === GB10_ID;
