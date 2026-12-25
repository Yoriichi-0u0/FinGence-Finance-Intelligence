import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const { GROQ_MODELS, worstCaseCompletionUsd } = await import('../../lib/server/ai/groq');

describe('prices', () => {
    it('a call reserved for a model with no price is never reserved below the dearest one', () => {
        expect(worstCaseCompletionUsd(1_000_000 - 64, 1_000_000, 'some/new-model')).toBeCloseTo(5 + 25, 6);
        expect(worstCaseCompletionUsd(1_000_000 - 64, 1_000_000, 'openai/gpt-oss-120b')).toBeCloseTo(0.33 + 0.71, 6);
    });
    it('Claude is never offered as a Groq model', () => expect(GROQ_MODELS.filter(m => m.startsWith('claude-'))).toEqual([]));
});
