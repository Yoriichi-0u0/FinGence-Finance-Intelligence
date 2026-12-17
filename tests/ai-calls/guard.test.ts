import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every AI model call goes through the AI-call door (lib/ai-calls), so it appears on the Technical log. A file that
 * talks to a model provider directly must also use withAiCall. If this test fails for your file, wrap the call:
 * see docs/ai-integration/ai-calls.md.
 */
const ROOTS = ['lib', 'app', 'components', 'scripts'];
const SOURCE = /\.(ts|tsx|js|mjs|cjs)$/;
const MODEL_CALL = /api\.groq\.com|api\.openai\.com|new OpenAI\(|new Groq\(|from ['"]groq-sdk['"]|require\(['"]groq-sdk['"]\)|\.chat\.completions\.create\(|\.responses\.create\(|api\.anthropic\.com|new Anthropic\(|['"]@anthropic-ai\/sdk|\.messages\.(?:create|stream|parse|toolRunner)\(/;
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : SOURCE.test(name) ? [path] : [];
});

describe('the AI-call door is the only way to a model', () => {
    const callers = ROOTS.flatMap(files).filter(f => MODEL_CALL.test(readFileSync(f, 'utf8')));
    it('finds the known model clients (so the guard is really looking)', () => {
        expect(callers).toContain(join('lib', 'server', 'ai', 'groq.ts'));
        expect(callers).toContain(join('lib', 'server', 'ai', 'claude.ts'));
    });
    it('spots a direct Claude call however it is written', () => {
        for (const line of ["import Anthropic from '@anthropic-ai/sdk'", 'new Anthropic()', 'client.messages.create({', 'client.beta.messages.stream({', 'client.beta.messages.toolRunner({', "fetch('https://api.anthropic.com/v1/messages')"]) expect(MODEL_CALL.test(line), line).toBe(true);
    });
    it('every file that calls a model provider goes through withAiCall', () => {
        const bypass = callers.filter(f => !/\bwithAiCall\b|\bstructuredCompletion\b/.test(readFileSync(f, 'utf8')));
        expect(bypass, `These files call an AI model without the door. Wrap the call in withAiCall (docs/ai-integration/ai-calls.md): ${bypass.join(', ')}`).toEqual([]);
    });
});
