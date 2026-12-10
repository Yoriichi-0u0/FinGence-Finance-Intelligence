import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { InterpreterUnavailable, type LayoutInterpreter } from '../../lib/interpretation/contracts';
import { CORRECT, wire } from './proposals';
import { receiptModelLabel } from '../../lib/interpretation/receipt-labels';

const doc = (dir: string, name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join(dir, name))), provenance: 'USER_SUPPLIED' });
const sample = (name: string) => doc('public/demo', name), unfamiliar = (name: string) => doc('public/demo/unfamiliar', name);
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
/** Recorded test double: returns the hand-written correct proposal for the evidence's file. */
const recorded: LayoutInterpreter = { async propose(evidence) { const p = CORRECT[evidence.fileName]; return { proposal: p ? wire(p) : { layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }, receipt }; } };
const figures = (c: ProcessingContext) => ({
    status: c.status, scope: c.scope, counts: c.outputs.reconciliation?.counts, cash: c.outputs.reconciliation?.cashMovement, totals: c.outputs.totals,
    anomalies: c.outputs.anomalies.map(a => [a.row.date, a.row.amount, a.severity]), forecast: c.outputs.forecast?.forecast,
});

describe('AI-interpreted unfamiliar layouts reproduce the Phase 1 results', () => {
    it.each([
        ['bank export + ledger export', 'bank-statement-march-2026-export.csv', 'general-ledger-cash-march-2026.csv'],
        ['Malay statement + signed ledger', 'penyata-bank-mac-2026.csv', 'ledger-signed-march-2026.csv'],
    ])('%s', async (_, bankName, ledgerName) => {
        const baseline = await processDocuments([sample(BANK), sample(LEDGER), sample(HISTORY)]);
        const c = await processDocuments([unfamiliar(bankName), unfamiliar(ledgerName), sample(HISTORY)], undefined, undefined, { interpreter: recorded });
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(baseline.stages.map(s => `${s.id}:${s.decision}`));
        expect(figures(c)).toEqual(figures(baseline));
        expect(c.outputs.reconciliation!.cashMovement.signedDifference).toBe('-2692.92');
        expect(c.outputs.forecast!.forecast).toMatchObject({ period: '2026-04', net: '35446.45' });
        expect(c.documents.slice(0, 2).every(d => d.interpretation?.decision === 'AUTO_ACCEPTED' && d.interpretation.mappingHash)).toBe(true);
        expect(c.processingId).not.toBe(baseline.processingId);
        expect(c.stages.find(s => s.id === 'VERIFY')!.checks.filter(k => k.id.endsWith('roundtrip')).map(k => k.passed)).toEqual([true, true]);
        expect(c.outputs.report!.limitations.join(' ')).toMatch(/proposed by a language model \(recorded-test on Groq\)/);
    });
    it('is deterministic for the same documents and accepted mapping', async () => {
        const inputs = [unfamiliar('bank-statement-march-2026-export.csv'), unfamiliar('general-ledger-cash-march-2026.csv')];
        const a = await processDocuments(inputs, undefined, undefined, { interpreter: recorded }), b = await processDocuments([...inputs].reverse(), undefined, undefined, { interpreter: recorded });
        expect(b.processingId).toBe(a.processingId);
    });
});

describe('the report names where the layout model ran', () => {
    it('names a Groq model "on Groq" and a self-hosted model as hosted by FinGence, never "on Groq"', () => {
        expect(receiptModelLabel({ provider: 'GROQ', model: 'openai/gpt-oss-120b' })).toBe('openai/gpt-oss-120b on Groq');
        expect(receiptModelLabel({ provider: 'REMOTE', model: 'qwen4-35b-a3b-compact' })).toBe('qwen4-35b-a3b-compact, hosted by FinGence');
        expect(receiptModelLabel({ provider: 'LOCAL', model: 'qwen4-35b-a3b-compact' })).toBe('qwen4-35b-a3b-compact, hosted by FinGence');
    });
    it('says a self-hosted model proposed the layouts when Qwen4 read them', async () => {
        const remote: LayoutInterpreter = { async propose(e) { return { proposal: wire(CORRECT[e.fileName]), receipt: { ...receipt, provider: 'REMOTE', model: 'qwen-test', estimatedUsd: 0 } }; } };
        const c = await processDocuments([unfamiliar('bank-statement-march-2026-export.csv'), unfamiliar('general-ledger-cash-march-2026.csv')], undefined, undefined, { interpreter: remote });
        const text = c.outputs.report!.limitations.join(' ');
        expect(text).toMatch(/proposed by a language model \(qwen-test, hosted by FinGence\)/);
        expect(text).not.toMatch(/Groq/);
    });
});

describe('processing identity follows the verified content, not the proposal wording', () => {
    it('two different proposals that read the documents identically give the same processing ID', async () => {
        const inputs = [unfamiliar('bank-statement-march-2026-export.csv'), unfamiliar('general-ledger-cash-march-2026.csv')];
        const variant: LayoutInterpreter = { async propose(e) { const p = structuredClone(CORRECT[e.fileName]); p.rationale = 'Different wording.'; p.scope.statementPeriod = null; p.unresolved = ['none']; return { proposal: wire(p), receipt }; } };
        const a = await processDocuments(inputs, undefined, undefined, { interpreter: recorded }), b = await processDocuments(inputs, undefined, undefined, { interpreter: variant });
        expect(b.processingId).toBe(a.processingId);
    });
    it('a proposal that leaves the record ID column unmapped gives the same processing ID (live M1 variance)', async () => {
        const inputs = [unfamiliar('bank-statement-march-2026-export.csv'), unfamiliar('general-ledger-cash-march-2026.csv')];
        const noIds: LayoutInterpreter = { async propose(e) { const p = structuredClone(CORRECT[e.fileName]); p.columns.recordId = null; return { proposal: wire(p), receipt }; } };
        const a = await processDocuments(inputs, undefined, undefined, { interpreter: recorded }), b = await processDocuments(inputs, undefined, undefined, { interpreter: noIds });
        expect(b.status).toBe(a.status);
        expect(b.processingId).toBe(a.processingId);
        expect(figures(b)).toEqual(figures(a));
    });
});

describe('without a usable interpreter the Phase 1 behaviour is unchanged', () => {
    it('quarantines unfamiliar layouts when no interpreter is configured', async () => {
        const c = await processDocuments([unfamiliar('bank-statement-march-2026-export.csv'), sample(LEDGER)]);
        expect(c.status).toBe('QUARANTINED');
        expect(c.documents[0]).toMatchObject({ role: null, interpretation: null });
    });
    it('reports an unavailable interpreter instead of guessing', async () => {
        const down: LayoutInterpreter = { async propose() { throw new InterpreterUnavailable('RATE_LIMITED'); } };
        const c = await processDocuments([unfamiliar('bank-statement-march-2026-export.csv'), sample(LEDGER)], undefined, undefined, { interpreter: down });
        expect(c.status).toBe('QUARANTINED');
        expect(c.documents[0].reason).toMatch(/AI interpretation unavailable \(RATE_LIMITED\)/);
    });
    it('never sends canonical or evaluator documents to the interpreter', async () => {
        const seen: string[] = [];
        const spy: LayoutInterpreter = { async propose(e) { seen.push(e.fileName); return recorded.propose(e); } };
        const c = await processDocuments([sample(BANK), sample(LEDGER), unfamiliar('general-ledger-cash-march-2026.csv')], undefined, undefined, { interpreter: spy });
        expect(seen).toEqual(['general-ledger-cash-march-2026.csv']);
        expect(c.status).toBe('QUARANTINED'); // two ledgers: ambiguous, as in Phase 1
    });
    it('a second bank statement passed off as the ledger never yields a reconciliation', async () => {
        const name = 'bank-debit-credit-no-balance.csv';
        const asLedger: LayoutInterpreter = { async propose() { const p = structuredClone(CORRECT[name]); Object.assign(p, { role: 'GENERAL_LEDGER', representation: 'DEBIT_CREDIT' }); Object.assign(p.columns, { debit: 5, credit: 6, moneyIn: null, moneyOut: null }); return { proposal: wire(p), receipt }; } };
        const c = await processDocuments([sample(BANK), doc('tests/fixtures/interpretation', name)], undefined, undefined, { interpreter: asLedger });
        expect(c.status).toBe('QUARANTINED');
        expect(c.outputs.reconciliation).toBeNull();
        expect(c.documents[1].interpretation!.checks.filter(k => !k.passed).map(k => k.id)).toEqual(['role-evidence']);
    });
    it('renaming an ambiguous bank statement as a ledger cannot make it reconcile with inverted signs', async () => {
        const bytes = new Uint8Array(readFileSync('tests/fixtures/interpretation/bank-ambiguous-debit-credit.csv'));
        // A model may well follow the name: this interpreter always proposes the sign-inverting ledger reading.
        const followsName: LayoutInterpreter = { async propose() { const p = structuredClone(CORRECT['bank-debit-credit-no-balance.csv']); Object.assign(p, { role: 'GENERAL_LEDGER', representation: 'DEBIT_CREDIT', headerLine: 7 }); Object.assign(p.columns, { debit: 5, credit: 6, moneyIn: null, moneyOut: null }); p.scope = { businessId: { line: 2, literal: 'DEMO-001' }, businessName: null, currency: { line: 5, literal: 'MYR' }, statementPeriod: { line: 4, literal: '01/03/2026 to 31/03/2026' } }; return { proposal: wire(p), receipt }; } };
        const verdicts = [];
        for (const name of ['general-ledger-cash-march-2026.csv', 'GL journal.csv', 'statement.csv', 'export.csv']) {
            const c = await processDocuments([sample(BANK), { name, bytes, provenance: 'USER_SUPPLIED' }], undefined, undefined, { interpreter: followsName });
            expect(c.status).toBe('QUARANTINED');
            expect(c.outputs.reconciliation).toBeNull();
            verdicts.push(JSON.stringify(c.documents[1].interpretation!.checks));
        }
        expect(new Set(verdicts).size).toBe(1); // identical gate outcome whatever the name
    });
    it('the same accepted documents give the same processing ID and figures under any file names', async () => {
        const renamed = (name: string, as: string) => ({ ...unfamiliar(name), name: as });
        const a = await processDocuments([unfamiliar('penyata-bank-mac-2026.csv'), unfamiliar('ledger-signed-march-2026.csv')], undefined, undefined, { interpreter: recorded });
        const byName: LayoutInterpreter = { async propose(e) { return recorded.propose({ ...e, fileName: e.fileName === 'a.csv' ? 'penyata-bank-mac-2026.csv' : 'ledger-signed-march-2026.csv' }); } };
        const b = await processDocuments([renamed('penyata-bank-mac-2026.csv', 'a.csv'), renamed('ledger-signed-march-2026.csv', 'b.csv')], undefined, undefined, { interpreter: byName });
        expect(a.status).not.toBe('QUARANTINED');
        expect(b.processingId).toBe(a.processingId);
        expect(figures(b)).toEqual(figures(a));
    });
    it('a wrong model proposal quarantines the run with the failed gate visible', async () => {
        const wrong: LayoutInterpreter = { async propose(e) { const p = structuredClone(CORRECT[e.fileName]); if (p.columns.moneyIn !== null) { p.columns.moneyIn = 5; p.columns.moneyOut = 6; } return { proposal: wire(p), receipt }; } };
        const c = await processDocuments([unfamiliar('bank-statement-march-2026-export.csv'), sample(LEDGER)], undefined, undefined, { interpreter: wrong });
        expect(c.status).toBe('QUARANTINED');
        expect(c.outputs.reconciliation).toBeNull();
        expect(c.documents[0].interpretation!.checks.find(k => !k.passed)!.id).toBe('balance');
    });
});
