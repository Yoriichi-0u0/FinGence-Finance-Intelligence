import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { dispositionOf } from '../../lib/anomalies/resolve';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { checkAnswer } from '../../lib/fin/answer';
import { periodCategories } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import type { Fact } from '../../lib/grounded-qa/facts';
import { verifyAnswer } from '../../lib/grounded-qa/gates';
import { catalogue, groundingIndex } from '../../lib/grounded-qa/tools';
import { flaggedItems, jobResult, type JobResult } from '../../lib/processing/job-result';
import { replayRun } from '../../lib/history/replay';
import { stopped } from '../../lib/reconciliation/reconcile';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { asItWasPut, recheck } from '../../lib/server/agent/kept';
import { runAgentTool } from '../../lib/server/agent/tools';
import before from '../fixtures/saved-before.json';
import { envOf, RUNS } from '../fixtures/saved-before';

/** The role "Management (technical)" was retired on 11 November 2026. What is open is Finance's, and every result says what to do. */
const GONE = /technical[ -](team|review|attention)/i;
const runs: Record<string, ProcessingContext> = {};
beforeAll(async () => {
    for (const [name, documents] of Object.entries(RUNS)) runs[name] = await processDocuments(documents());
    // The books of January and February only, so no ledger covers the month of the unusual payment.
    runs.uncovered = await processDocuments(RUNS.missing().map(d => d.name.includes('ledger') ? { ...d, bytes: new TextEncoder().encode(new TextDecoder().decode(d.bytes).split('\n').filter((l, i) => i === 0 || !l.includes(',2026-03-')).join('\n')) } : d));
    // The books hold the payment to Lucky Star Trading under its reference, with two digits swapped.
    runs.disputed = await processDocuments(RUNS.missing().map(d => d.name.includes('ledger') ? { ...d, bytes: new TextEncoder().encode(`${new TextDecoder().decode(d.bytes).trimEnd()}\n${['GL-Q1-9001', 'DEMO-002', '2026-03-19', '1000-BANK', 'SGD', 'BWR3FBMA52S5', 'Lucky Star Trading', 'Lucky Star Trading', '0.00', '1929.00', '-1929.00', 'Ingredients'].join(',')}\n`) } : d));
}, 90_000);
const open = (c: ProcessingContext, who: string) => c.outputs.anomalyResolution!.items.find(a => a.resolution === 'FLAGGED' && a.row.counterparty === who)!;

describe('each open record says whose job it is and what to do', () => {
    it('the books do not record it', () => {
        const a = open(runs.missing, 'Lucky Star Trading');
        expect(a.summary).toBe('Payment of SGD 1,299.00 to Lucky Star Trading on 19 March 2026 looked unusual (unverified counterparty, amount outlier) and your books do not record it. Find out what it was for and enter it in your accounting system.');
        expect(dispositionOf(a)).toBe('For Finance to check, not in the books');
    });
    it('no ledger covers the month', () => {
        const a = open(runs.uncovered, 'Lucky Star Trading');
        expect(a.summary).toMatch(/ and no ledger covers that month\. Upload the ledger of that month on Documents\.$/); expect(dispositionOf(a)).toBe('For Finance to check, no ledger covers that month');
        // Also for a payment that stands out: "not in the books" would claim that somebody looked.
        expect(dispositionOf({ ...open(runs.missing, 'Tiong Flour Mills'), booked: null, noLedger: true })).toBe('For Finance to check, no ledger covers that month; its other marks are open as well');
    });
    it('the bank record contradicts itself', () => {
        const a = open(runs.contradicts, 'Hartanah Events Catering');
        expect(a.summary).toMatch(/: the bank record contradicts itself \(direction conflict, amount outlier\)\. Check it against the original papers and ask the bank to correct it\.$/);
        expect(dispositionOf(a)).toBe('For Finance to check, the bank record contradicts itself');
    });
    it('the books hold an entry that does not agree', () => {
        const a = open(runs.disputed, 'Lucky Star Trading');
        expect(a.summary).toMatch(/, and your books hold an entry for it that does not agree \(GL-Q1-9001\)\. Compare them with the original papers and correct what is wrong\.$/);
        expect(dispositionOf(a)).toBe('For Finance to check, the entry in the books does not agree');
    });
    it('no rule explains a difference', () => {
        const r = runs.unexplained.outputs.resolution!;
        expect(r.attention[0].summary).toBe('FinGence could not explain MYR 1,500.00 here. Compare it with the original papers and correct your books.');
        expect(r.summary).toMatch(/MYR 1,500\.00 across 1 item could not be explained and is for you to check\.$/);
    });
    it('a check of FinGence itself failed: that is no job for Finance', () => {
        expect(stopped('March 2026')).toBe('FinGence stopped: its own checks on the March 2026 reconciliation did not agree, so no result is shown as final. The fault is in FinGence and not in your books. Tell an Admin.');
    });
    it('the count of a period names the person who reads it', () => {
        expect(runs.missing.outputs.anomalyResolution!.summary).toBe('9 unusual bank records checked against your books: 7 confirmed as known transactions, 2 records for you to check.');
        // Where every open one is a payment that stands out, the words stay as they were.
        expect(runs.unexplained.outputs.anomalyResolution!.summary).toBe(before.unexplained.job.anomalies.summary);
    });
    it('in the report, Finance is the one owner', () => {
        for (const c of Object.values(runs)) { const report = JSON.stringify(createManagementReport(c as ReadyReportContext)); expect(report).not.toMatch(GONE); expect(report).toContain('"Finance"'); }
    });
});

describe('nothing says it is with a technical team', () => {
    it('in anything a run gives: every result, every flagged item and every lookup of Fin', () => {
        for (const [name, c] of Object.entries(runs)) {
            expect(JSON.stringify(jobResult(c)), name).not.toMatch(GONE); expect(JSON.stringify(c.quarantine), name).not.toMatch(GONE);
            for (const f of flaggedItems(c).filter(f => f.kind === 'ANOMALY_CANDIDATE')) expect(f.reason, name).toMatch(/^For Finance to check, /);
            for (const [tool, args] of [['needs_you', {}], ['anomalies', { severity: 'ANY' }], ['exceptions', {}], ['reconciliation', { status: 'ALL_EXCEPTIONS' }]] as const) expect(JSON.stringify(runFinTool(groundingIndex(c)!, { name: tool, arguments: args }, [])), `${name} ${tool}`).not.toMatch(GONE);
        }
    });
    it('in the code either: only what refuses or translates the old words may hold them', () => {
        const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
        expect(['lib', 'components', 'app'].flatMap(all).filter(f => GONE.test(readFileSync(f, 'utf8'))).sort()).toEqual(['lib/server/agent/kept.ts']);
    });
    it('and Fin may not say it, whatever it cites', () => {
        const c = runs.missing, index = groundingIndex(c)!, needs = runFinTool(index, { name: 'needs_you', arguments: {} }, []), facts: Fact[] = needs.ok ? needs.facts : [], ctx = { question: 'What is open?', catalogue: catalogue(index) };
        const failed = (text: string, cites: string[]) => verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text, cites }], derived: [] } }, facts, ctx).checks.filter(k => !k.passed).map(k => k.id);
        for (const text of ['The payment of {F2.amount} was flagged for your technical team.', 'The payment of {F2.amount} is with the technical team.', 'The payment of {F2.amount} is open for technical review.']) expect(failed(text, ['F2']), text).toEqual(['outcomes']);
        expect(failed('Your technical team looks at {F1.needYou} records.', ['F1'])).toEqual(['outcomes']);
        for (const text of ['The payment of {F2.amount} was flagged and is for Finance to check.', 'The payment of {F2.amount} was flagged, and the books do not confirm it.']) { const f = facts.find(x => x.fields.outcome && !/books hold it/.test(JSON.stringify(x.fields.outcome)))!; expect(failed(text.replaceAll('F2', f.id), [f.id]), text).toEqual([]); }
        // A payee may be called that. Its name sends nobody anywhere, and beside it the words are still refused.
        const cat = catalogue(index), named = { ...ctx, catalogue: { ...cat, counterparties: [...cat.counterparties, 'Demo Technical Staff Services'] } }, about = facts.find(x => x.id === 'F2')!, theirs = [{ ...about, fields: { ...about.fields, counterparty: { kind: 'TEXT' as const, text: 'Demo Technical Staff Services' } } }];
        const said = (text: string) => verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text, cites: ['F2'] }], derived: [] } }, theirs, named).checks.filter(k => !k.passed).map(k => k.id);
        expect(said('The payment of {F2.amount} went to Demo Technical Staff Services.')).toEqual([]); expect(said('The payment of {F2.amount} to Demo Technical Staff Services is with the technical staff.')).toEqual(['outcomes']);
        // Only that phrase is free. The word as a name is checked like any other.
        for (const text of ['The payment of {F2.amount} was flagged by Finance Global.', 'Finance has flagged the payment of {F2.amount}, and Finance approved it.', 'The payment of {F2.amount} was flagged and went to Demo Finance.']) expect(failed(text, ['F2']), text).toContain('entities');
        const guide = checkAnswer([JSON.stringify({ kind: 'GUIDE', parts: [{ about: 'question', sentences: [{ text: 'What is open goes to your technical team.', cites: [] }] }], links: [], nextStep: null })], facts, { ...ctx, categories: periodCategories(index), topics: ['question'] });
        expect(guide).toMatchObject({ ok: false, code: 'CHECK_UNCITED_CLAIM' });
        // Somebody asks about a payee with such a name: the reply may say it back, and still sends nobody to that team.
        const reply = (text: string) => checkAnswer([JSON.stringify({ kind: 'CANNOT', parts: [{ about: 'question', sentences: [{ text, cites: [] }] }], links: [], nextStep: null })], facts, { ...named, question: 'Who owns Demo Technical Staff Services?', categories: periodCategories(index), topics: ['question'] });
        expect(reply('The records do not say who owns Demo Technical Staff Services.')).toMatchObject({ ok: true }); expect(reply('The records do not say who owns Demo Technical Staff Services, so ask your technical team.')).toMatchObject({ ok: false });
    });
});

describe('a run saved before the words changed', () => {
    /** A stored result without its sentences: every figure, status, count and record. */
    const WORDS = new Set(['summary', 'rule', 'rules', 'reason', 'title']), figures = (v: unknown): unknown => Array.isArray(v) ? v.map(figures) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !WORDS.has(k)).map(([k, x]) => [k, figures(x)])) : v;
    const old = Object.entries(before) as unknown as [string, { saved: { processingId: string; status: string; confidence: unknown; bundle: object }; job: JobResult; kept: unknown; quotes: unknown }][];
    it('the old results do hold the old words, or this proves nothing', () => { for (const [name, x] of old) expect(JSON.stringify(x.job), name).toMatch(GONE); });
    it.each(old)('%s opens again, as the same result with the same figures', async (name, x) => {
        // The very step that History, a reload and the server take, and what each of them compares.
        const again = await replayRun(RUNS[name](), x.saved.bundle);
        expect(again.processingId).toBe(x.saved.processingId); expect(again.processingId).toBe(x.job.processingId); expect(again.status).toBe(x.saved.status);
        expect(figures(JSON.parse(JSON.stringify(jobResult(again))))).toEqual(figures(x.job));
        expect(JSON.stringify(jobResult(again))).not.toMatch(GONE);
    });
    it.each(old)('%s: what Fin had kept is still shown, unless it says the old words itself', async (name, x) => {
        const env = envOf(runs[name]), now = await recheck(env, x.kept);
        expect(now).not.toBeNull(); expect(JSON.stringify(now!.facts)).not.toMatch(GONE);
        expect(await recheck(env, x.quotes)).toBeNull();
    });
    it.each([
        ['FinGence could not explain MYR 1.00 here. Compare it with the original papers and correct your books.', 'FinGence could not explain MYR 1.00 here. It has been flagged for your technical team.'],
        ['MYR 1.00 recorded on 1 May 2026 should have appeared at the bank by 8 May 2026 but did not. Compare it with the original papers and correct your books.', 'MYR 1.00 recorded on 1 May 2026 should have appeared at the bank by 8 May 2026 but did not. FinGence has flagged it for your technical team.'],
        ['MYR 1.00 could not be settled: line 4 of the ledger was held back and may be the other side of it. Correct that line in the original file and upload it again on Documents.', 'MYR 1.00 could not be settled: line 4 of the ledger was held back and may be the other side of it. FinGence has flagged it for your technical team.'],
        ['Flagged: the books hold it too, which does not settle it; the bank record contradicts itself as well', 'Flagged: the books hold it too, which does not settle it; also open for technical review'],
        ['Flagged for Finance to check: the books do not confirm it; its other marks are open as well', 'Flagged for Finance to check: the books do not confirm it; also open for technical review'],
        ['Flagged: the books do not confirm it', 'Flagged: the books do not confirm it'], ['A person wrote: correct your books.', 'A person wrote: correct your books.'],
    ])('each changed sentence is known in its old words: %s', (now, then) => { expect(asItWasPut(now)).toBe(then); });
    it('no other reworded sentence reaches a fact, whatever Fin looks up and whatever is open: it would need a way back too', async () => {
        const NEW = /Find out what (it was|they were) for|Upload the ledger of|Compare (it|them) with the original|ask the bank to correct|upload it again on Documents|Tell an Admin|for you to check|^For Finance to check|(contradicts itself|are open) as well$/, seen: string[] = [];
        for (const [name, c] of Object.entries(runs)) {
            const ids = (c.outputs.resolution?.attention ?? []).map(x => x.id), flagged = c.outputs.anomalyResolution!.items.filter(x => x.resolution === 'FLAGGED').map(x => x.row.rowId); expect(ids.length + flagged.length, name).toBeGreaterThan(0);
            for (const [tool, args] of [['needs_you', {}], ['reconciliation', { status: 'ALL_EXCEPTIONS' }], ['anomalies', { severity: 'ANY' }], ['exceptions', {}], ['cash_summary', {}], ...ids.map(id => ['exception_detail', { id }] as const), ...flagged.map(rowId => ['anomaly_detail', { rowId }] as const)] as const) {
                const r = await runAgentTool(envOf(c), { name: tool, arguments: args }, []); if (!r.ok) throw Error(`${name}, ${tool}: ${r.error}`);
                for (const v of r.facts.flatMap(f => Object.values(f.fields))) if (v.kind === 'TEXT' && NEW.test(v.text)) { seen.push(v.text); expect(asItWasPut(v.text), `${name}, ${tool}`).toMatch(GONE); expect(asItWasPut(v.text)).not.toMatch(NEW); }
            }
        }
        expect(seen.length).toBeGreaterThan(0);
    });
    it('and one whose figures really changed is still not shown', async () => {
        const x = before.unexplained as unknown as { kept: unknown }; expect(await recheck(envOf(runs.missing), x.kept)).toBeNull();
        const other = structuredClone(before.unexplained.kept) as { calls: { sum: string }[] }; other.calls[3].sum = 'f'.repeat(64); expect(await recheck(envOf(runs.unexplained), other)).toBeNull();
    });
});
