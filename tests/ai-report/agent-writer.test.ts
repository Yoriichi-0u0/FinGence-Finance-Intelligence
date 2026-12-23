import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportReply } from '../../lib/fin/agent-wire';

/** The browser's side of a report Claude writes: its sections as the report draws them, and when the other writer steps in. */
const RUN = '11111111-1111-4111-8111-111111111111', IDS = ['summary', 'cash', 'reconciliation', 'review', 'outlook'];
const written = (ids = IDS): ReportReply => ({ status: 'WRITTEN', sections: ids.map(id => ({ id, sentences: [[{ text: `About ${id}.` }]] })), by: 'Claude Opus 5.5', switched: false, tools: ['cash_summary'], lookups: 1, seconds: 40 });
let answer: () => Response, runs: object[], asked: unknown[], writeWithClaude: typeof import('../../lib/ai-report/agent-writer').writeWithClaude;
const stream = (reply: ReportReply) => new Response([{ type: 'step', tools: ['cash_summary'] }, { type: 'done', reply }].map(e => `${JSON.stringify(e)}\n`).join(''));
beforeEach(async () => {
    vi.resetModules(); asked = []; runs = [{ id: RUN, processingId: 'abc', filesKept: true }]; answer = () => stream(written());
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (init?.method === 'POST') { asked.push([url, JSON.parse(String(init.body))]); return answer(); } return Response.json({ runs }); });
    ({ writeWithClaude } = await import('../../lib/ai-report/agent-writer'));
});
afterEach(() => vi.unstubAllGlobals());

describe('a report written by Claude', () => {
    it('is one request naming only the run, and fills all five sections', async () => {
        const steps: string[][] = [], r = await writeWithClaude('abc', null, t => steps.push(t));
        expect(asked).toEqual([['/api/ai/agent/report', { version: 'fingence-agent-report-v1', run: RUN, processingId: 'abc' }]]);
        expect(steps).toEqual([['cash_summary']]);
        expect(r!.by).toBe('Claude Opus 5.5'); expect(Object.keys(r!.runs)).toEqual(IDS);
        expect(r!.runs.cash).toMatchObject({ status: 'ANSWERED', verdict: { sentences: [[{ text: 'About cash.' }]] } });
    });
    it('marks a section that did not pass, so the report shows FinGence\'s own summary there', async () => {
        answer = () => stream(written(['summary', 'cash']));
        const r = await writeWithClaude('abc', { id: RUN }, () => undefined);
        expect(IDS.map(id => r!.runs[id as 'cash'].status)).toEqual(['ANSWERED', 'ANSWERED', 'WITHHELD', 'WITHHELD', 'WITHHELD']);
    });
    it('says a section failed its checks only when it did', async () => {
        const summary = async (a: () => Response) => { answer = a; return (await writeWithClaude('abc', { id: RUN }, () => undefined))!.runs.summary.status; };
        expect(await summary(() => stream({ status: 'STOPPED', reason: 'CHECK_FAILED', code: 'CHECK_OPEN_ITEMS' }))).toBe('WITHHELD');
        for (const reason of ['REFUSED', 'LIMIT', 'TOO_LONG'] as const) expect(await summary(() => stream({ status: 'STOPPED', reason, code: 'X' })), reason).toBe('UNAVAILABLE');
        // It may already have been written, and paid for, so a broken connection is not taken to another model either.
        expect(await summary(() => new Response(`${JSON.stringify({ type: 'step', tools: [] })}\n`))).toBe('UNAVAILABLE');
        expect(await summary(() => Response.json({ code: 'BUSY' }, { status: 409 }))).toBe('UNAVAILABLE');
    });
    it('leaves it to the other writer only when Claude could not be asked', async () => {
        const go = async (a: () => Response) => { answer = a; return writeWithClaude('abc', { id: RUN }, () => undefined); };
        expect(await go(() => stream({ status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' }))).toBeNull();
        expect(await go(() => Response.json({ code: 'READING_NOT_KEPT' }, { status: 409 }))).toBeNull();
        for (const reason of ['REFUSED', 'CHECK_FAILED', 'LIMIT', 'TOO_LONG'] as const) expect(await go(() => stream({ status: 'STOPPED', reason, code: 'X' })), reason).not.toBeNull();
        for (const code of ['AI_OFF', 'PROCESSING_PAUSED', 'SIGN_IN_REQUIRED', 'BUSY']) expect((await go(() => Response.json({ code }, { status: 423 })))!.by, code).toBeNull();
        runs = []; vi.resetModules(); ({ writeWithClaude } = await import('../../lib/ai-report/agent-writer'));
        expect(await writeWithClaude('unsaved', null, () => undefined)).toBeNull();
    });
});
