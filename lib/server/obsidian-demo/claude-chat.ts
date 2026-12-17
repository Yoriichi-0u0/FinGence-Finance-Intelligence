import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recordAiRefusal } from '../../ai-calls/index';
import type { AgentReply } from '../../fin/agent-wire';
import { openCheck } from '../../fin/question-filter';
import { misfit, numbered, type Draft } from '../../fin/tools';
import { preCheck } from '../../grounded-qa/gates';
import { text } from '../../grounded-qa/facts';
import { claudeDoes, CLAUDE_MODEL, type ClaudeDeps, type ClaudeTool } from '../ai/claude';
import type { Toolset } from '../agent/loop';
import { SOURCE_SYSTEM } from '../agent/rules';
import { askSource } from '../agent/source-chat';
import { auditVaultRetrieval } from './audit';
import { MAX_QUESTION } from './consent-chat';
import { assertObsidianDemoAccess, retrieveObsidianPassages, type VaultPassage } from './vault';

/**
 * The notes chat answered by Claude, on this computer only. It may search the notes as often as it needs, through the same
 * guarded, audited reader as before. A note is free text, so no figure in it is known to code: an answer can only quote one
 * of its lines whole, and may not type or pick out a number.
 */
/** Nobody reviews what Claude finds before it is sent, so it may read only the one generated synthetic note, never a person's own. */
const syntheticOnly = () => process.env.FINGENCE_OBSIDIAN_SYNTHETIC_ONLY === '1';
export const claudeReadsNotes = () => claudeDoes('assistant') && syntheticOnly();

const SNIPPET = 360;
/** A passage as its separate lines. A passage cut at its longest length loses its last line, which may end inside a figure. */
export function noteLines(p: VaultPassage): string[] {
    const lines = p.snippet.split(/(?:^|\s)- /).map(l => l.trim()).filter(Boolean);
    return p.snippet.length >= SNIPPET ? lines.slice(0, -1) : lines;
}
const args = z.strictObject({ query: z.string().min(1).max(MAX_QUESTION) });
const { $schema: _, ...schema } = z.toJSONSchema(args);
void _;
const SEARCH: ClaudeTool = {
    name: 'search_notes', input_schema: schema as ClaudeTool['input_schema'], eager_input_streaming: true,
    description: 'Searches the finance notes by words and returns the lines of the three best passages, each cut at a fixed length: "truncated" is true when lines are missing. Search again with other words before you say that the notes do not hold something, and then say only that you did not find it. Each fact is one line of a note, in its field "text". Use a figure from it only by quoting the whole line, as in: The note says: {F1.text}',
};

type Deps = ClaudeDeps & { retrieve?: typeof retrieveObsidianPassages; audit?: typeof auditVaultRetrieval };
export type NotesReply = { reply: AgentReply; /** The best passage as written, for when no AI answer passed. */ rule: { headline: string; interpretation: string } | null };
export function createNotesChat(deps: Deps = {}) {
    const retrieve = deps.retrieve ?? retrieveObsidianPassages, audit = deps.audit ?? auditVaultRetrieval;
    let asking = false;
    const read = async (request: Request, query: string) => {
        const requestId = randomUUID();
        let found: VaultPassage[];
        try { found = await retrieve(request, query); } catch (error) { await audit({ requestId, outcome: 'failure' }); throw error; }
        await audit({ requestId, outcome: 'success' });
        return found;
    };
    return async function ask(request: Request, raw: unknown): Promise<NotesReply> {
        assertObsidianDemoAccess(request);
        if (!syntheticOnly()) throw new Error('OBSIDIAN_SYNTHETIC_VAULT_REQUIRED');
        if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_QUESTION) throw new Error('QUESTION_INVALID');
        const question = raw.trim();
        if (preCheck(question) ?? openCheck(question, [], [])) {
            await recordAiRefusal({ feature: 'finance-chat', model: CLAUDE_MODEL }, 'REFUSED_BEFORE_MODEL');
            return { reply: { status: 'REFUSED', reply: 'These notes hold cash movement only. They can\'t show profit, sales or tax, who was paid or why, and I don\'t give advice.', ask: 'What was the total cash in?' }, rule: null };
        }
        if (asking) throw new Error('CHAT_BUSY');
        asking = true;
        try {
            const toolset: Toolset = {
                system: SOURCE_SYSTEM, tools: [SEARCH],
                run: async (call, ledger) => {
                    if (call.name !== SEARCH.name) return { tool: call.name, ok: false, error: `There is no tool called ${call.name}.` };
                    const parsed = args.safeParse(call.arguments);
                    if (!parsed.success) return misfit(call.name, parsed.error);
                    const found = await read(request, parsed.data.query), cut = found.filter(p => p.snippet.length >= SNIPPET).length;
                    const drafts = found.flatMap(p => noteLines(p).map((line): Draft => ({ label: `Note: ${p.heading}`, primary: 'text', fields: { text: text(line) }, sources: [{ kind: 'TOTALS', id: p.link }] })));
                    return numbered(call.name, { drafts, total: drafts.length + cut }, ledger);
                },
            };
            const reply = await askSource({ question, scope: null, months: [], toolset, pages: [] }, deps);
            if (reply.status !== 'FALL_BACK' || reply.next !== 'RULES') return { reply, rule: null };
            const [best] = await read(request, question);
            return { reply, rule: best ? { headline: `${best.title} · ${best.heading}`, interpretation: noteLines(best).join(' ') } : null };
        } finally { asking = false; }
    };
}
export const askNotes = createNotesChat();
