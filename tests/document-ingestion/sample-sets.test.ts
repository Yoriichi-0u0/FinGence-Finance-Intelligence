/**
 * LIVE run of every sample set on the Data page's "Choose documents" card through the ingestion layer, timed
 * (opt-in): FINGENCE_SAMPLES_RUN=1, with FINGENCE_INGESTION_PROVIDER=local or remote (a self-hosted model, see
 * lib/server/ai/local-model.ts) or GROQ_API_KEY (billable). Each file is ingested as the app ingests it (ingestion scope,
 * public synthetic sample); documents are independent, so ingesting them one by one gives the same decisions as one
 * set at a time, with a time for each. AI-read documents are compared, row by row, with the canonical March files they
 * were derived from (date and signed amount). Writes FINGENCE_SAMPLES_OUT (JSON; a .md summary beside it).
 */
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import Papa from 'papaparse';
vi.mock('server-only', () => ({}));
import { ingestDocuments, INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import type { LayoutInterpreter, ModelReceipt } from '../../lib/interpretation/contracts';
import { proposeLayout } from '../../lib/server/ai/groq-interpreter';
import { stopOcr } from '../../lib/interpretation/ocr';

const LIVE = process.env.FINGENCE_SAMPLES_RUN === '1' && (['local', 'remote'].includes(process.env.FINGENCE_INGESTION_PROVIDER ?? '') || !!process.env.GROQ_API_KEY);
const only = process.env.FINGENCE_SAMPLES_ONLY;
const D = 'public/demo', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
/** The card's sets, as in components/demo/data-workspace.tsx. */
export const SAMPLE_SETS: { label: string; paths: string[] }[] = [
    { label: 'Sample documents', paths: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', HISTORY] },
    { label: 'Quarter sample', paths: ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'] },
    { label: 'Full-year sample', paths: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'] },
    { label: 'Unfamiliar CSV', paths: ['unfamiliar/bank-statement-march-2026-export.csv', 'unfamiliar/general-ledger-cash-march-2026.csv', HISTORY] },
    { label: 'Excel workbook', paths: ['unfamiliar/rimba-demo-kitchen-march-2026.xlsx', HISTORY] },
    { label: 'PDF statements', paths: ['unfamiliar/bank-statement-march-2026.pdf', 'unfamiliar/general-ledger-cash-march-2026.pdf', HISTORY] },
    { label: 'Scanned (OCR)', paths: ['unfamiliar/bank-statement-march-2026-scan.pdf', 'unfamiliar/general-ledger-cash-march-2026-scan.jpg', HISTORY] },
];

const cents = (v: string) => { const s = v.trim(), [w, f = ''] = s.replace(/[-,]/g, '').split('.'); const n = BigInt(w) * 100n + BigInt((f + '00').slice(0, 2)); return s.startsWith('-') ? -n : n; };
const csvRows = (path: string) => Papa.parse<Record<string, string>>(readFileSync(path, 'utf8'), { header: true, skipEmptyLines: true }).data;
const truthOf = (path: string, date: string) => csvRows(path).map(r => ({ date: r[date], cents: cents(r.SignedCashMovementMYR) }));
const bankTruth = truthOf(join(D, 'demo-bank-statement-2026-03.csv'), 'ValueDate'), ledgerTruth = truthOf(join(D, 'demo-general-ledger-2026-03.csv'), 'PostingDate');

describe.skipIf(!LIVE)('live run of every sample set', () => {
    it('ingests every sample; zero false acceptances', async () => {
        const out = process.env.FINGENCE_SAMPLES_OUT ?? `.local/benchmark/samples-${new Date().toISOString().slice(0, 10)}.json`;
        const results: Record<string, unknown>[] = [], sets: Record<string, unknown>[] = [], started = Date.now();
        const save = (complete: boolean) => { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), provider: process.env.FINGENCE_INGESTION_PROVIDER || 'groq', model: process.env.FINGENCE_INGESTION_LOCAL_MODEL ?? process.env.FINGENCE_INGESTION_REMOTE_MODEL ?? null, complete, wallSeconds: (Date.now() - started) / 1000, sets, results }, null, 2)); };
        for (const set of SAMPLE_SETS.filter(s => !only || s.label === only)) {
            const setStarted = Date.now();
            for (const path of set.paths) {
                const calls: { receipt: ModelReceipt | null; ms: number; error: string | null }[] = [];
                const interpreter: LayoutInterpreter = { async propose(evidence) {
                    const t = Date.now();
                    try { const r = await proposeLayout(evidence); calls.push({ receipt: r.receipt, ms: Date.now() - t, error: null }); return r; }
                    catch (error) { calls.push({ receipt: null, ms: Date.now() - t, error: (error as { code?: string }).code ?? 'FAILED' }); throw error; }
                } };
                const t0 = Date.now();
                const { documents, effective } = await ingestDocuments([{ name: basename(path), bytes: new Uint8Array(readFileSync(join(D, path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }], { interpreter, scope: INGESTION_SCOPE });
                const seconds = (Date.now() - t0) / 1000;
                documents.forEach((d, i) => {
                    const ai = !!d.interpretation, accepted = d.decision === 'AUTO_ACCEPTED';
                    const rows = accepted ? Papa.parse<Record<string, string>>(new TextDecoder().decode(effective[i]), { header: true, skipEmptyLines: true }).data : [];
                    const truth = ai ? (/ledger/i.test(d.name) || d.role === 'GENERAL_LEDGER' ? ledgerTruth : bankTruth) : null;
                    const got = rows.map(r => ({ date: r.ValueDate ?? r.PostingDate ?? r.TransactionDate, cents: cents(r.SignedCashMovementMYR ?? '0') }));
                    const exactRows = truth ? got.filter((g, k) => truth[k] && g.date === truth[k].date && g.cents === truth[k].cents).length : null;
                    const exact = !truth ? accepted : accepted && got.length === truth.length && exactRows === truth.length;
                    const outcome = !accepted ? 'QUARANTINED' : exact ? 'ACCEPTED_EXACT' : 'FALSE_ACCEPTANCE';
                    const mine = ai ? calls.splice(0, d.interpretation?.firstAttempt ? 2 : 1) : [];
                    results.push({
                        set: set.label, file: path, document: d.name, method: ai ? 'AI_LAYOUT' : d.role ? 'EXACT_SCHEMA' : 'NONE', role: d.role, decision: d.decision, outcome,
                        rows: rows.length, truthRows: truth?.length ?? null, exactRows, source: d.source && 'kind' in d.source ? d.source.kind : null,
                        seconds: documents.length > 1 ? null : seconds, fileSeconds: seconds,
                        modelCalls: mine.length, modelSeconds: mine.reduce((n, c) => n + c.ms, 0) / 1000,
                        inputTokens: mine.reduce((n, c) => n + (c.receipt?.inputTokens ?? 0), 0), outputTokens: mine.reduce((n, c) => n + (c.receipt?.outputTokens ?? 0), 0),
                        finishReasons: mine.map(c => c.receipt?.finishReason ?? c.error), model: mine.find(c => c.receipt)?.receipt?.model ?? null,
                        retried: d.interpretation?.firstAttempt?.check ?? null, error: d.interpretation?.error ?? null,
                        failedGates: d.interpretation?.checks.filter(k => !k.passed).map(k => `${k.id}: ${k.detail}`.slice(0, 200)) ?? [], reason: d.reason.slice(0, 300),
                    });
                    console.log(JSON.stringify({ set: set.label, document: d.name, outcome, rows: rows.length, truth: truth?.length ?? null, seconds, modelCalls: mine.length }));
                });
                save(false);
            }
            sets.push({ label: set.label, files: set.paths.length, seconds: (Date.now() - setStarted) / 1000 });
            save(false);
        }
        save(true);
        await stopOcr();
        const ai = results.filter(r => r.method === 'AI_LAYOUT'), sum = (rs: Record<string, unknown>[], k: string) => rs.reduce((n, r) => n + (r[k] as number), 0);
        const md = ['# FinGence sample sets through the ingestion layer', '',
            `Run ${new Date().toISOString()} · provider ${process.env.FINGENCE_INGESTION_PROVIDER || 'groq'} · model ${ai.find(r => r.model)?.model ?? '—'} · ${results.length} documents from ${sets.length} sets · wall ${((Date.now() - started) / 1000).toFixed(1)} s`, '',
            `AI-read documents: ${ai.length}; accepted exactly ${ai.filter(r => r.outcome === 'ACCEPTED_EXACT').length}; quarantined ${ai.filter(r => r.outcome === 'QUARANTINED').length}; false acceptances ${ai.filter(r => r.outcome === 'FALSE_ACCEPTANCE').length}; model calls ${sum(ai, 'modelCalls')}; model time ${sum(ai, 'modelSeconds').toFixed(1)} s; tokens in ${sum(ai, 'inputTokens')} / out ${sum(ai, 'outputTokens')}.`, '',
            '| Set | Files | Seconds |', '| --- | --- | --- |', ...sets.map(s => `| ${s.label} | ${s.files} | ${(s.seconds as number).toFixed(1)} |`), '',
            '| Set | Document | Method | Outcome | Rows (truth) | Exact rows | File seconds | Model calls | Model seconds | Tokens in/out | Finish | Why quarantined |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
            ...results.map(r => `| ${r.set} | ${r.document} | ${r.method} | ${r.outcome} | ${r.rows} (${r.truthRows ?? '—'}) | ${r.exactRows ?? '—'} | ${(r.fileSeconds as number).toFixed(1)} | ${r.modelCalls} | ${(r.modelSeconds as number).toFixed(1)} | ${r.inputTokens}/${r.outputTokens} | ${(r.finishReasons as string[]).join(', ')} | ${r.outcome === 'QUARANTINED' ? String((r.failedGates as string[])[0] ?? r.reason).replace(/\|/g, '/').slice(0, 140) : ''} |`)];
        writeFileSync(out.replace(/\.json$/, '.md'), md.join('\n') + '\n');
        expect(results.filter(r => r.outcome === 'FALSE_ACCEPTANCE')).toEqual([]);
    }, 7_200_000);
});
