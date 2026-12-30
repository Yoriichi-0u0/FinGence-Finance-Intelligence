import Papa from 'papaparse';
import { normalizeCashSourceLenient, periodRange } from '../poc-reconciliation/engine';
import type { CashSource, FinancePoCReconciliationV1 } from '../poc-reconciliation/contracts';
import type { ReconciliationStatement } from '../poc-reconciliation/statement';
import { NOTHING_OPEN, outcomeOf, reconcile, RECONCILIATION_SCOPE, type ReconciliationOutcome, type ReconciliationResult } from '../reconciliation/reconcile';
import { identifyEntries } from '../reconciliation/identify';
import { noteSamePayments } from '../reconciliation/same-payment';
import { chooseOcrReferences, ocrReferenceAlternatives } from '../reconciliation/ocr-references';
import { paymentPatterns } from '../anomalies/patterns';
import { dispositionOf, resolveAnomalies, type AnomalyOutcome } from '../anomalies/resolve';
import { joinCandidates, patternsOf, type AnomalyCandidate } from '../anomalies/rules';
import { COUNTERPARTY_NOT_STATED, namesCounterparty, parseSource, parseSourceLenient, SourceError, fromCents, toCents, type SourceRow } from '../poc-anomalies/source';
import { readLedgerIndependently } from '../held-back/ledger';
import { accountedByHeldRows, fileLines, heldLinesAgree, tooManyHeld, type HeldLine, type HeldRow } from '../held-back/rows';
import { detectAnomalies, DETECTOR_VERSION } from '../poc-anomalies/detector';
import { readReconciliation, type ReconciliationView } from '../poc-anomalies/reconciliation';
import { cashTotals, type BankTotals } from '../poc-insights/model';
import { forecastBusiness, FORECAST_VERSION, type BusinessForecast } from '../poc-forecast/forecast';
import { bankToLedger, classifyCash, booksEntries, ledgerCategories, type CashClassification } from '../cash-classification/classify';
import { nextMonth, type NextMonth } from '../cash-forecast/next';
import { compareFigures, readFigures, type FigureRow, type MonthlyFigures } from '../monthly-figures';
import { planCash, verifiedClosingBalances, type CashForecastPlan } from '../cash-forecast/plan';
import type { LayoutInterpreter } from '../interpretation/contracts';
import type { AccountFacts } from '../interpretation/account-facts';
import type { Extractor } from '../interpretation/extract';
import { describeJoin, inDateOrder, joinedIds, joinSources, periodWords, whyNotJoined, type JoinedFiles, type JoinPart, type JoinSide, type NotJoined } from '../document-ingestion/join';
import { setAside } from '../document-ingestion/set-aside';
import { ingestDocuments, INGESTION_SCOPE, sha256Hex, type Check, type Decision, type Digest, type DocumentInput, type DocumentRole, type ProcessedDocument } from '../document-ingestion/ingest';

export { MAX_DOCUMENT_BYTES, sha256Hex } from '../document-ingestion/ingest';
export type { Check, Decision, Digest, DocumentInput, DocumentRole, InterpretationRecord, ProcessedDocument, Provenance } from '../document-ingestion/ingest';

/**
 * FinGence 2.0 Phase 1 processing pipeline: one action turns a bank statement and a cash-account
 * general ledger (plus an optional multi-month bank history) into one processing context that every
 * page reads. Pure and deterministic: the same document bytes always give the same processing ID and
 * outputs. Every stage records its checks and a decision; nothing is auto-accepted without an
 * independent check, and uncertain interpretations are quarantined instead of treated as facts.
 * Documents in the supported schemas are recognised deterministically. An optional layout interpreter (a
 * language model behind the server gateway) may PROPOSE how an unfamiliar document is laid out; such a
 * proposal is accepted only when deterministic gates re-derive it from every row of the original bytes.
 */
export const PIPELINE_VERSION = 'fingence-processing-v1' as const;
/** Fixed organization scope for the browser-only synthetic demo; it is never a real tenant identifier. */
export const DEMO_ORGANIZATION = 'synthetic-demo';

export type StageId = 'IDENTIFY' | 'EXTRACT' | 'INTERPRET' | 'VERIFY' | 'RECONCILE' | 'ANALYZE' | 'FORECAST' | 'REPORT';
export type Stage = { id: StageId; title: string; decision: Decision; method: string; summary: string; checks: Check[] };
/** `job`: the server job this run belongs to (the job itself, or the browser re-checking its result). */
export type ProcessingOptions = { interpreter?: LayoutInterpreter | null; job?: { id: string; runner: ProcessingRunner['kind'] } | null; extract?: Extractor };
/** `ROW`: one held-back row (#191), its reference `<document> line <n>`. It exists only in memory; a stored job records it as a DOCUMENT (lib/processing/job-result.ts). */
export type Quarantined = { kind: 'DOCUMENT' | 'RECONCILIATION_EXCEPTION' | 'ANOMALY_CANDIDATE' | 'HISTORY' | 'ROW'; reference: string; status: string; reason: string };
/** A row of the bank statement or ledger that a reader could not accept (#191): left out of every total, listed with its line and reason. Fields are null unless readable. */
export type HeldBackRow = { document: string; side: 'BANK' | 'LEDGER'; line: number; reason: string; recordId: string | null; date: string | null; reference: string | null; signedAmount: string | null };
export type ProcessingContext = {
    version: typeof PIPELINE_VERSION; processingId: string; runner: ProcessingRunner['kind'];
    /** Set when the run was processed by a server job: its ID. The browser's re-check of that job carries it too. */
    job: { id: string } | null;
    status: 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS' | 'QUARANTINED';
    documents: ProcessedDocument[];
    /** `period` is one month (YYYY-MM) or the range the bank statement covers (YYYY-MM/YYYY-MM); `months` lists every statement month. */
    scope: { organizationId: typeof DEMO_ORGANIZATION; businessId: string; businessName: string; period: string; months: string[]; currency: string } | null;
    stages: Stage[];
    conventions: string[];
    outputs: {
        bank: CashSource | null; ledger: CashSource | null; bankRows: SourceRow[];
        /** The matcher snapshot for the whole run: one month's snapshot, or every reconciled month's results combined. */
        reconciliation: FinancePoCReconciliationV1 | null; reconciliationView: ReconciliationView;
        /** Proposed bank reconciliation statement for a single-month run; per month in `periods`. */
        statement: ReconciliationStatement | null;
        /** Every reconciled month: its matcher snapshot and its statement (one entry for a one-month run). */
        periods: { period: string; snapshot: FinancePoCReconciliationV1; statement: ReconciliationStatement }[];
        /** Months only one side covers: reported, never reconciled against nothing. */
        notReconciled: ReconciliationResult['notReconciled'];
        /** Reconciliation layer outcome: every exception resolved by a stated rule, correcting entries, items flagged for attention. */
        resolution: ReconciliationOutcome | null;
        totals: BankTotals | null; anomalies: AnomalyCandidate[];
        /** Every anomaly candidate resolved against the books; only what they cannot confirm is flagged. */
        anomalyResolution: AnomalyOutcome | null;
        history: { accepted: boolean; rows: SourceRow[]; months: string[] };
        forecast: BusinessForecast | null; report: ManagementSummary | null;
        /** Every verified bank record classified by the books' own category (cash-classification v1); null before reconciliation. */
        classification: CashClassification | null;
        /** Category-driven cash plan for the next months with its tested range (cash-forecast v2); null before classification. */
        cashPlan: CashForecastPlan | null;
        /** A budget or a management report's figures held against the verified cash; null when none was given or it could not be used. */
        figures: MonthlyFigures | null;
        /** Rows held back from the bank statement and the ledger, in document then line order (#191). */
        heldBack: HeldBackRow[];
        /** The sides made of several files (monthly statements or ledgers), with what was checked; empty for one file a side. */
        joined: JoinedFiles[];
        /** Several files of one side that do not prove they belong together: nothing is processed, and this says why. */
        notJoined: NotJoined | null;
    };
    quarantine: Quarantined[];
};
export type ManagementSummary = {
    version: 'fingence-management-summary-v1'; processingId: string; scope: NonNullable<ProcessingContext['scope']>;
    sources: { role: DocumentRole; name: string; sha256: string }[];
    cash: BankTotals; reconciliation: Pick<FinancePoCReconciliationV1, 'cashMovement' | 'counts'>;
    anomalyCandidates: number; anomaliesFlagged: number; forecast: { status: 'AVAILABLE'; from: NextMonth['from']; period: string; credits: string; debits: string; net: string; range: string | null } | { status: 'UNAVAILABLE'; detail: string };
    limitations: string[];
};
export const STAGE_TITLES: Record<StageId, string> = {
    IDENTIFY: 'Identify documents and roles', EXTRACT: 'Extract and normalize records', INTERPRET: 'Interpret schema and accounting conventions',
    VERIFY: 'Independent verification', RECONCILE: 'Deterministic reconciliation', ANALYZE: 'Transaction analytics and anomaly candidates',
    FORECAST: 'Supported forecast', REPORT: 'Management summary',
};
const SERVER_LIMITATION = 'Processed on the FinGence server as a processing job. The documents were sent to the server for that job only and are not stored; their fingerprints, decisions, verified records, reconciliation and anomaly results are stored in the FinGence database, and this browser re-checked the result from the same documents.';
function limitations(models: string[], job: boolean) {
    return [
        job ? SERVER_LIMITATION : models.length
            ? 'All calculations ran in this browser. For AI-interpreted documents only the headings, column profiles and a few sample lines were sent to the FinGence server and Groq. The input documents are kept temporarily in this browser tab\'s sessionStorage until results are cleared or the tab is closed.'
            : 'Processed in this browser only; nothing is uploaded to a server or shared. The input documents are kept temporarily in this browser tab\'s sessionStorage until results are cleared or the tab is closed.',
        'Signed cash movement is bank cash in and out. It is not revenue, expenses, profit or a cash flow statement.',
        models.length
            ? `Layouts of unfamiliar documents were proposed by a language model (${models.join(', ')} on Groq) and accepted only after deterministic checks on every row of the original document; the model never supplied an amount. Other documents were recognised by exact schema signatures.`
            : 'Document roles and column meanings come from exact schema signatures and configured cash conventions, not from a language model.',
        'Every reconciliation exception is resolved automatically by a stated rule: a late match, a timing difference or a correcting entry prepared for the books (not posted to any accounting system). Only an exception no rule explains is flagged.',
        'Unusual bank records found by the anomaly rules are checked against the books: a record the ledger also shows is a known transaction. Payments are also compared with earlier ones to the same payee, and one that stands out there is flagged whether or not the books hold it. Findings are never fraud conclusions.',
        'Amounts stay in the documents\' own currency; nothing is converted.',
    ];
}

const check = (id: string, label: string, passed: boolean, detail: string): Check => ({ id, label, passed, detail });
const listLines = (lines: number[]) => lines.length > 1 ? `${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}` : String(lines[0]);
/** The held-back rows for a check: each document's lines with their reasons, at most ten, then how many more. */
function heldSummary(rows: HeldBackRow[]) {
    const shown = rows.slice(0, 10).map(h => `${h.document} line ${h.line}: ${h.reason}`);
    return `${shown.join('; ')}${rows.length > 10 ? `; and ${rows.length - 10} more` : ''}.`;
}
const sumCents = (values: string[]) => values.reduce((n, v) => n + toCents(v), 0n);
/** The whole run's matcher snapshot: a one-month run's own snapshot, or every reconciled month's results combined. */
export function combinedSnapshot(layer: { periods: { snapshot: FinancePoCReconciliationV1 }[]; scope: { periods: string } }): FinancePoCReconciliationV1 {
    const list = layer.periods.map(p => p.snapshot);
    if (list.length === 1) return list[0];
    const total = (k: 'bank' | 'ledger' | 'signedDifference') => fromCents(list.reduce((n, x) => n + toCents(x.cashMovement[k]), 0n));
    const counts = Object.fromEntries(Object.keys(list[0].counts).map(k => [k, list.reduce((n, x) => n + x.counts[k as keyof typeof x.counts], 0)])) as FinancePoCReconciliationV1['counts'];
    return {
        ...list[0], scope: { ...list[0].scope, period: layer.scope.periods }, counts,
        cashMovement: { bank: total('bank'), ledger: total('ledger'), signedDifference: total('signedDifference') },
        results: list.flatMap(x => x.results), evidence: Object.assign({}, ...list.map(x => x.evidence)),
        rows: { bank: list.flatMap(x => x.rows.bank), ledger: list.flatMap(x => x.rows.ledger) },
    };
}
/** Deterministic, order-independent processing identity: pipeline version plus each accepted role and source fingerprint. */
async function processingIdentity(digest: Digest, parts: string[]) {
    return (await digest(new TextEncoder().encode([PIPELINE_VERSION, ...parts.sort()].join('\n')))).slice(0, 24);
}

export async function processDocuments(inputs: DocumentInput[], digest: Digest = sha256Hex, onStage?: (stage: Stage) => void | Promise<void>, options: ProcessingOptions = {}): Promise<ProcessingContext> {
    const stages: Stage[] = [], quarantine: Quarantined[] = [];
    const emit = async (id: StageId, decision: Decision, method: string, summary: string, checks: Check[]) => { const stage = { id, title: STAGE_TITLES[id], decision, method, summary, checks }; stages.push(stage); await onStage?.(stage); return stage; };
    const outputs: ProcessingContext['outputs'] = { bank: null, ledger: null, bankRows: [], reconciliation: null, reconciliationView: { status: 'UNAVAILABLE', reason: 'Documents were not processed.' }, statement: null, periods: [], notReconciled: [], resolution: null, totals: null, anomalies: [], anomalyResolution: null, history: { accepted: false, rows: [], months: [] }, forecast: null, report: null, classification: null, figures: null, cashPlan: null, heldBack: [], joined: [], notJoined: null };
    const conventions = ['Bank: Credit adds cash, Debit removes cash; SignedCashMovementMYR must equal the signed BankAmountMYR.', 'Ledger: cash account 1000-BANK; Debit adds cash, Credit removes cash; SignedCashMovementMYR must equal Debit − Credit.', 'One currency per processing, as the documents state it; no foreign-exchange conversion.'];
    const finish = async (status: ProcessingContext['status'], scope: ProcessingContext['scope']) => {
        // An AI-interpreted document is identified by its bytes AND the accepted mapping, so a different accepted reading is a different processing.
        const accepted = documents.filter(d => d.decision === 'AUTO_ACCEPTED' && d.role).map(d => `${d.role}:${d.sha256}${d.interpretation?.mappingHash ? `:${d.interpretation.mappingHash}` : ''}`);
        if (outputs.report) outputs.report.limitations = limitations(aiModels(), !!options.job);
        const processingId = await processingIdentity(digest, accepted.length ? accepted : documents.map(d => `INPUT:${d.sha256}`));
        if (outputs.report) outputs.report.processingId = processingId;
        return { version: PIPELINE_VERSION, processingId, runner: options.job?.runner ?? 'BROWSER_DEMO_RUNNER', job: options.job ? { id: options.job.id } : null, status, documents, scope, stages, conventions, outputs, quarantine };
    };

    // 1. Identify each document's role from its exact column signature; an unfamiliar layout may be interpreted by the model and gates.
    // Ingestion scope: several months and any stated currency; one business and one currency per pair is enforced below.
    const { documents, effective, facts } = await ingestDocuments(inputs, { digest, interpreter: options.interpreter, scope: INGESTION_SCOPE, extract: options.extract });
    const aiModels = () => [...new Set(documents.filter(d => d.interpretation?.decision === 'AUTO_ACCEPTED' && d.interpretation.receipt).map(d => d.interpretation!.receipt!.model))];
    const byRole = (role: DocumentRole) => documents.filter(d => d.role === role);
    // Several statements or ledgers are joined further down; two histories say the same thing twice, so neither is chosen.
    if (byRole('BANK_HISTORY').length > 1) for (const d of byRole('BANK_HISTORY')) { d.decision = 'QUARANTINED'; d.reason = 'More than one bank history supplied; the intended document is ambiguous.'; }
    for (const d of documents) if (d.decision === 'QUARANTINED') quarantine.push({ kind: 'DOCUMENT', reference: d.name, status: 'UNIDENTIFIED_OR_AMBIGUOUS', reason: d.reason });
    const acceptedOf = (role: DocumentRole) => byRole(role).filter(d => d.decision === 'AUTO_ACCEPTED');
    const bankDocs = acceptedOf('BANK_STATEMENT'), ledgerDocs = acceptedOf('GENERAL_LEDGER'), historyDoc = acceptedOf('BANK_HISTORY')[0] as ProcessedDocument | undefined;
    const several = bankDocs.length > 1 || ledgerDocs.length > 1;
    /** Stops a run whose files do not prove they belong together, with the reason a person reads. */
    const notJoined = async (stage: 'IDENTIFY' | 'EXTRACT', why: NotJoined) => {
        // One side may have fitted together already; with the other refused, nothing was joined.
        outputs.notJoined = why; outputs.joined = [];
        quarantine.push({ kind: 'DOCUMENT', reference: why.side ? `${(why.side === 'BANK' ? bankDocs : ledgerDocs).length} ${why.side === 'BANK' ? 'bank statements' : 'ledgers'}` : 'documents', status: `NOT_JOINED_${why.code}`, reason: why.why });
        await emit(stage, 'QUARANTINED', 'Files of one side joined only when they prove they belong together', `The months were not joined. ${why.why}`, [check('join', 'The files belong together', false, `${why.why} ${why.next}`)]);
        return finish('QUARANTINED', null);
    };
    /** Why a file among the months was not read: its own reason where FinGence tried to read it, so the person can act on that file. */
    const notRead = (d: ProcessedDocument): Pick<NotJoined, 'why' | 'next'> => {
        const own = d.interpretation || /^(?:Workbook )?not read/i.test(d.reason) ? setAside(d) : null;
        if (own?.asks === 'CURRENCY') return { why: `${d.name} never says which currency it is in, so the months were not joined.`, next: own.next };
        return { why: `${d.name} could not be read, so the months were not joined.${own ? ` ${own.why}` : ''}`, next: own?.next ?? 'Remove it if it does not belong here, or correct it, and process again.' };
    };
    const interpreted = documents.filter(d => d.interpretation);
    const identifyMethod = interpreted.length ? `Exact schema signature; AI layout proposal + deterministic gates for ${interpreted.length} document${interpreted.length === 1 ? '' : 's'}` : 'Exact schema signature';
    const filesOf = (docs: ProcessedDocument[], one: string, many: string) => docs.length > 1 ? `${docs.length} ${many}` : `${one[0].toUpperCase()}${one.slice(1)}`;
    if (bankDocs.length && ledgerDocs.length && several) {
        // A file nobody could read may be one of the months, so the others are not joined around it.
        const unread = documents.find(d => d.decision !== 'AUTO_ACCEPTED' && d.role !== 'BANK_HISTORY');
        if (unread) return notJoined('IDENTIFY', { side: null, code: 'NOT_READ', ...notRead(unread) });
    }
    const found = bankDocs.length > 0 && ledgerDocs.length > 0;
    const identified = await emit('IDENTIFY', found ? 'AUTO_ACCEPTED' : 'QUARANTINED', identifyMethod, found ? several ? `${filesOf(bankDocs, 'bank statement', 'bank statements')} and ${ledgerDocs.length > 1 ? `${ledgerDocs.length} general ledgers` : 'general ledger'} identified${historyDoc ? ', plus bank history' : ''}.` : `Bank statement and general ledger identified${historyDoc ? ', plus bank history' : ''}.` : several ? 'Bank statements and cash-account general ledgers are both required.' : 'A single bank statement and a single cash-account general ledger are both required.', [
        check('bank', bankDocs.length > 1 ? 'Bank statements' : 'Exactly one bank statement', bankDocs.length > 0, bankDocs.length > 1 ? `${bankDocs.length} files` : bankDocs[0]?.name ?? `${byRole('BANK_STATEMENT').length} identified`),
        check('ledger', ledgerDocs.length > 1 ? 'Cash-account general ledgers' : 'Exactly one cash-account general ledger', ledgerDocs.length > 0, ledgerDocs.length > 1 ? `${ledgerDocs.length} files` : ledgerDocs[0]?.name ?? `${byRole('GENERAL_LEDGER').length} identified`),
        check('unidentified', 'No unidentified or evaluation documents', documents.every(d => d.decision === 'AUTO_ACCEPTED'), `${documents.filter(d => d.decision !== 'AUTO_ACCEPTED').length} quarantined`),
        ...interpreted.map(d => check(`ai-${d.sha256.slice(0, 8)}`, `AI layout proposal for ${d.name}`, d.interpretation!.decision === 'AUTO_ACCEPTED', d.interpretation!.receipt ? `${d.interpretation!.receipt.model}${d.interpretation!.receipt.mode === 'REPLAYED' ? ' (replayed)' : ''} · ${d.interpretation!.summary}` : d.interpretation!.summary)),
    ]);
    if (identified.decision !== 'AUTO_ACCEPTED') return finish('QUARANTINED', null);
    // AI-interpreted documents continue as their verified canonical form; the original fingerprint stays the document identity.
    const continuesAs = new Map(documents.map((d, i): [ProcessedDocument, { bytes: Uint8Array; facts: AccountFacts | null }] => [d, { bytes: effective[i], facts: facts[i] }])), bytesOf = (d: ProcessedDocument) => continuesAs.get(d)!.bytes;

    // 2. Extract and normalize with the shared reconciliation normalizer and the history reader.
    // A row that breaks a rule is held back and listed (#191); the file stops only when it cannot be read as one document.
    // Every file is read on its own, by the same rules whether it is the only one of its side or one of twelve.
    let bank: CashSource, ledger: CashSource, bankParts: JoinPart[] = [], ledgerParts: JoinPart[] = [], history: SourceRow[] = [], historyProblem: string | null = null;
    const readAs = (kind: 'bank' | 'ledger') => (d: ProcessedDocument): JoinPart => ({ doc: d, bytes: bytesOf(d), facts: continuesAs.get(d)!.facts, read: normalizeCashSourceLenient(bytesOf(d), kind, d.name.endsWith('.csv') ? d.name : `${d.name}.csv`, d.sha256, RECONCILIATION_SCOPE) });
    let reading: ProcessedDocument | null = null;
    try {
        bankParts = bankDocs.map(d => { reading = d; return readAs('bank')(d); });
        ledgerParts = ledgerDocs.map(d => { reading = d; return readAs('ledger')(d); });
    } catch (error) {
        const code = error instanceof Error ? error.message : 'UNREADABLE', at = reading as ProcessedDocument | null;
        if (several && at) return notJoined('EXTRACT', { side: at.role === 'BANK_STATEMENT' ? 'BANK' : 'LEDGER', code: 'NOT_READ', why: `${at.name} could not be read, so the months were not joined.`, next: code === 'MIXED_SOURCE_SCOPE' ? 'It holds more than one business or currency. Correct it and process again.' : 'Correct it or export it again, then process again.' });
        quarantine.push({ kind: 'DOCUMENT', reference: 'bank statement / general ledger', status: code, reason: 'Records could not be normalized under the supported schema and cash conventions.' });
        await emit('EXTRACT', 'QUARANTINED', 'Shared normalizer', `Normalization refused the documents (${code}).`, [check('normalize', 'Rows normalize under the supported schema', false, code)]);
        return finish('QUARANTINED', null);
    }
    // More than 10% of a document's rows held back stops it. So does any held row in a document whose rows were rebuilt
    // (read from a PDF or a scan, or laid out by AI): its line could not be pointed to in the original, and there every row
    // is part of what proves the reading. A worksheet keeps its rows, so there the line is the row in Excel.
    for (const { doc: d, read } of [...bankParts, ...ledgerParts]) {
        const stop = tooManyHeld(read.heldBack.length, read.rows) ? { status: 'TOO_MANY_BAD_ROWS', reason: `${read.heldBack.length} of its ${read.rows} rows could not be read, more than 10%, so the document is not processed.` }
            : (d.interpretation || (d.source && d.source.kind !== 'WORKSHEET')) && read.heldBack.length ? { status: 'HELD_ROWS_IN_READ_DOCUMENT', reason: 'Some rows could not be read, and this document\'s rows were rebuilt from a PDF, scan or AI layout, so they cannot be pointed to in the original.' } : null;
        if (!stop) continue;
        if (several) return notJoined('EXTRACT', { side: d.role === 'BANK_STATEMENT' ? 'BANK' : 'LEDGER', code: 'NOT_READ', why: `${d.name} could not be read, so the months were not joined.`, next: `Correct it and process again: ${read.heldBack.length} of its ${read.rows} rows could not be read.` });
        quarantine.push({ kind: 'DOCUMENT', reference: d.name, ...stop });
        await emit('EXTRACT', 'QUARANTINED', 'Shared normalizer', `${d.name}: ${stop.reason}`, [check('held-back-share', 'No more than 10% of rows held back', false, `${d.name}: ${read.heldBack.length} of ${read.rows} rows`)]);
        return finish('QUARANTINED', null);
    }
    // Several files of one side become one period only when they prove that they belong together.
    bankParts = inDateOrder(bankParts); ledgerParts = inDateOrder(ledgerParts);
    for (const [side, parts] of [['BANK', bankParts], ['LEDGER', ledgerParts]] as const) {
        if (parts.length < 2) continue;
        const why = whyNotJoined(side, parts);
        if (why) return notJoined('EXTRACT', why);
        outputs.joined.push(describeJoin(side, parts));
    }
    // Joined files are listed in date order everywhere, whatever order they were chosen in; one file a side keeps the order given.
    if (outputs.joined.length) {
        const order = [...bankParts, ...ledgerParts].map(p => p.doc), place = (d: ProcessedDocument) => order.includes(d) ? order.indexOf(d) : order.length;
        documents.sort((a, b) => place(a) - place(b));
    }
    const names: Record<JoinSide, ReturnType<typeof joinedIds>> = { BANK: joinedIds(bankParts), LEDGER: joinedIds(ledgerParts) };
    const sourceOf = async (side: JoinSide, parts: JoinPart[]) => parts.length < 2 ? parts[0].read.source : joinSources(parts, await digest(new TextEncoder().encode(parts.map(p => p.doc.sha256).join('\n'))), names[side]);
    bank = await sourceOf('BANK', bankParts); ledger = await sourceOf('LEDGER', ledgerParts);
    /** A record's ID in the joined period: its own, unless several files number their records alike. */
    const idIn = (side: JoinSide, part: number, id: string, line: number) => names[side]?.(part, id, line) ?? id;
    for (const [side, parts] of [['BANK', bankParts], ['LEDGER', ledgerParts]] as const) if (names[side]) parts.forEach((p, i) => {
        const lineOf = new Map(p.read.source.rows.map(r => [r.recordId, r.row]));
        if (p.doc.reading) p.doc.reading = { ...p.doc.reading, records: p.doc.reading.records.map(r => ({ ...r, id: idIn(side, i, r.id, lineOf.get(r.id) ?? r.line + 1) })) };
    });
    // A held row is shown by its line in the file, and by which document it is in when another has the same file name.
    const linesOf = (d: ProcessedDocument) => fileLines(new TextDecoder().decode(bytesOf(d)));
    const labelOf = (d: ProcessedDocument, part: JoinPart, side: JoinSide) => {
        const alike = [...bankDocs, ...ledgerDocs].filter(x => x.name === d.name).length > 1, kind = side === 'BANK' ? 'bank statement' : 'general ledger';
        return !alike ? d.name : several ? `${d.name} (${kind}, ${periodWords([...new Set(part.read.source.rows.map(r => r.date.slice(0, 7)))].sort())})` : `${d.name} (${kind})`;
    };
    /** The lines that the readers of FinGence's own columns held back, for the check that both held back the same ones. */
    const byReaders: Record<JoinSide, { line: number }[]> = { BANK: [], LEDGER: [] };
    outputs.heldBack = ([['BANK', bankParts], ['LEDGER', ledgerParts]] as const).flatMap(([side, parts]) => parts.flatMap((p, i) => {
        // A file that AI read names its rows itself; what continues from it is the canonical form, which no longer has them.
        const lines = p.read.heldBack.length ? linesOf(p.doc) : [], document = labelOf(p.doc, p, side), byLayout = p.doc.interpretation?.heldBack;
        if (!byLayout) byReaders[side].push(...p.read.heldBack.map(h => ({ line: lines[h.line - 1] ?? h.line })));
        return (byLayout ?? p.read.heldBack).map((h): HeldBackRow => ({ document, side, line: (byLayout ? undefined : lines[h.line - 1]) ?? h.line, reason: h.reason, recordId: h.recordId === null ? null : idIn(side, i, h.recordId, h.line), date: h.date, reference: h.reference, signedAmount: h.signedCents === null ? null : fromCents(BigInt(h.signedCents)) }));
    }));
    for (const h of outputs.heldBack) quarantine.push({ kind: 'ROW', reference: `${h.document} line ${h.line}`, status: 'ROW_HELD_BACK', reason: h.reason });
    const heldLines: HeldLine[] = outputs.heldBack.map(h => ({ side: h.side, document: h.document, line: h.line, reason: h.reason, recordId: h.recordId, date: h.date, reference: h.reference, signedCents: h.signedAmount === null ? null : toCents(h.signedAmount).toString() }));
    if (historyDoc) {
        try { history = parseSource(bytesOf(historyDoc)).rows; }
        catch (error) { historyProblem = error instanceof SourceError ? `${error.code}${error.details.length ? `: ${error.details[0]}` : ''}` : 'UNREADABLE'; }
    }
    // The anomaly-source reader's view of the bank statement; verification below compares it with the normalized records.
    let bankRows: SourceRow[] = [];
    const bankSeconds = bankParts.map(p => { try { return parseSourceLenient(p.bytes); } catch { return null; /* reported by verification below */ } });
    if (bankSeconds.every(x => x)) bankRows = bankSeconds.flatMap((x, i) => { const line = new Map(bankParts[i].read.source.rows.map(r => [r.recordId, r.row])); return names.BANK ? x!.rows.map(r => ({ ...r, rowId: idIn('BANK', i, r.rowId, line.get(r.rowId) ?? 0) })) : x!.rows; });
    const unnamed = { bank: bankRows.filter(r => !namesCounterparty(r)).length, history: history.filter(r => !namesCounterparty(r)).length };
    const monthsOf = (s: CashSource) => [...new Set(s.rows.map(r => r.date.slice(0, 7)))].sort();
    for (const { doc: d, read: { source: s } } of [...bankParts, ...ledgerParts]) Object.assign(d, { rows: s.rows.length, businessId: s.businessId, currency: s.currency, periods: monthsOf(s) });
    if (historyDoc && !historyProblem) Object.assign(historyDoc, { rows: history.length, businessId: [...new Set(history.map(r => r.businessId))].join(', '), currency: [...new Set(history.map(r => r.currency))].join(', '), periods: [...new Set(history.map(r => r.period))].sort() });
    await emit('EXTRACT', 'AUTO_ACCEPTED', 'Shared normalizer (lib/poc-reconciliation/engine.ts)', `${outputs.joined.map(j => `${j.files.length} ${j.side === 'BANK' ? 'bank statements' : 'ledgers'} joined, ${periodWords(j.months)}. `).join('')}${bank.rows.length} bank records and ${ledger.rows.length} ledger cash entries normalized${outputs.heldBack.length ? `; ${outputs.heldBack.length} row${outputs.heldBack.length === 1 ? '' : 's'} held back` : ''}${historyDoc ? historyProblem ? '; bank history unreadable' : `; ${history.length} history records read` : ''}.`, [
        check('bank-rows', 'Bank records normalized', true, `${bank.rows.length} rows, unique record IDs, ISO dates, ${bank.currency}`),
        check('ledger-rows', 'Ledger cash entries normalized', true, `${ledger.rows.length} rows, cash account 1000-BANK`),
        ...outputs.joined.flatMap(j => j.checks),
        ...(historyDoc ? [check('history-rows', 'Bank history readable', !historyProblem, historyProblem ?? `${history.length} rows`)] : []),
        ...(outputs.heldBack.length ? [check('held-back', 'Rows that break a rule are held back and listed', true, heldSummary(outputs.heldBack))] : []),
        ...(unnamed.bank || unnamed.history ? [check('counterparty-not-stated', 'Rows without a counterparty are kept and marked', true, `${unnamed.bank} bank rows${historyDoc ? ` and ${unnamed.history} history rows` : ''} have no counterparty; recorded as "${COUNTERPARTY_NOT_STATED}".`)] : []),
    ]);

    // 3. Interpret: one business and one currency across documents, and at least one month both cover, under the configured conventions.
    const businessName = bankRows[0]?.businessName ?? bank.businessId;
    const bankMonths = monthsOf(bank), ledgerMonths = monthsOf(ledger), common = bankMonths.filter(m => ledgerMonths.includes(m));
    const scope: NonNullable<ProcessingContext["scope"]> = { organizationId: DEMO_ORGANIZATION, businessId: bank.businessId, businessName, period: periodRange(bankMonths), months: bankMonths, currency: bank.currency };
    const sameScope = ledger.businessId === bank.businessId && ledger.currency === bank.currency && common.length > 0;
    conventions[2] = `Currency ${bank.currency}, as the documents state it; one currency per processing and no foreign-exchange conversion.`;
    const historyScoped = history.filter(r => r.businessId === scope.businessId && r.currency === scope.currency);
    for (const j of outputs.joined) conventions.push(`${j.files.length} ${j.side === 'BANK' ? 'bank statements' : 'ledgers'} joined in date order, ${periodWords(j.months)}.${j.notes.length ? ` ${j.notes.join(' ')}` : ''}`);
    const aiAccepted = [...bankDocs, ...ledgerDocs].filter(d => d.interpretation?.decision === 'AUTO_ACCEPTED');
    for (const d of aiAccepted) if (d.interpretation!.disclosures.some(x => x.startsWith('The document does not print its currency'))) conventions.push(`${d.name}: prints no currency; ${d.interpretation!.statedCurrency} was given by the person who processed it.`);
    for (const d of aiAccepted) conventions.push(d.interpretation!.reusedFrom ? `${d.name}: the same layout as ${d.interpretation!.reusedFrom}, checked again on this file.` : `${d.name}: layout proposed by ${d.interpretation!.receipt?.model ?? 'the AI interpreter'} — ${d.interpretation!.mapping.map(m => `${m.heading} → ${m.field}`).join(', ')}.`);
    const scoped = await emit('INTERPRET', sameScope ? 'AUTO_ACCEPTED' : 'QUARANTINED', aiAccepted.length ? 'AI layout proposal verified by deterministic gates; configured cash conventions' : 'Configured cash conventions (deterministic)', sameScope ? `${scope.businessId} · ${scope.period} · ${scope.currency}; bank and ledger describe the same business${bankMonths.length > 1 || ledgerMonths.length > 1 ? ` and currency, with ${common.length} month${common.length === 1 ? '' : 's'} in common` : ', month and currency'}.` : 'Bank and ledger describe different businesses or currencies, or share no month; no pairing is assumed.', [
        check('scope', 'Bank and ledger share business and currency, and at least one month', sameScope, `bank ${bank.businessId}/${bank.period}/${bank.currency}; ledger ${ledger.businessId}/${ledger.period}/${ledger.currency}`),
        check('conventions', 'Cash sign conventions hold on every row', true, 'Enforced row by row during normalization'),
        ...(historyDoc && !historyProblem ? [check('history-scope', 'History covers the same business and currency', historyScoped.length > 0, `${historyScoped.length} of ${history.length} rows`)] : []),
        // Several files of one side: one line for each, because the same checks ran on every one of them.
        ...aiAccepted.flatMap(d => (d.role === 'BANK_STATEMENT' ? bankDocs : ledgerDocs).length > 1 ? [check(`ai-checks-${d.sha256.slice(0, 16)}`, `${d.name} (AI layout): every check on the original document`, d.interpretation!.checks.every(k => k.passed), `${d.interpretation!.checks.filter(k => k.passed).length} of ${d.interpretation!.checks.length} passed`)] : d.interpretation!.checks.map(k => check(`${d.role === 'BANK_STATEMENT' ? 'bank' : 'ledger'}-ai-${k.id}`, `${d.role === 'BANK_STATEMENT' ? 'Bank' : 'Ledger'} (AI layout): ${k.label}`, k.passed, k.detail))),
    ]);
    const bothNames = [bankDocs, ledgerDocs].map((l, i) => l.length > 1 ? `${l.length} ${i ? 'ledgers' : 'bank statements'}` : l[0].name).join(' + ');
    if (scoped.decision !== 'AUTO_ACCEPTED') {
        quarantine.push({ kind: 'DOCUMENT', reference: bothNames, status: 'SCOPE_MISMATCH', reason: 'Bank and ledger scope differ.' });
        return finish('QUARANTINED', null);
    }

    // 4. Independent verification: a second parser and independent sums must agree with the normalized records.
    // The second ledger reader keeps and holds back rows by its own rules; only the rows it keeps are summed and used below.
    const ledgerSeconds = ledgerParts.map(p => readLedgerIndependently(new TextDecoder().decode(p.bytes)));
    const ledgerRaw = ledgerSeconds.flatMap((x, i) => x.rows.map(r => names.LEDGER ? { ...r.raw, LedgerEntryID: idIn('LEDGER', i, r.raw.LedgerEntryID, r.line) } : r.raw));
    const heldIn = (list: ({ heldBack: HeldRow[] } | null)[]) => list.flatMap(x => x?.heldBack ?? []);
    const layoutHeld = (parts: JoinPart[]) => parts.flatMap(p => p.doc.interpretation?.heldBack ?? []);
    const bankHeld = heldIn(bankParts.map(p => p.read)), ledgerHeld = heldIn(ledgerParts.map(p => p.read));
    const bankNormalized = bank.rows.reduce((n, r) => n + BigInt(r.signedCents), 0n), ledgerNormalized = ledger.rows.reduce((n, r) => n + BigInt(r.signedCents), 0n);
    const bankIndependent = bankRows.length ? sumCents(bankRows.map(r => r.signedAmount)) : null;
    let ledgerSides: bigint | null = null, ledgerColumn: bigint | null = null;
    try { ledgerSides = ledgerRaw.reduce((n, r) => n + toCents(r.CashAccountDebitMYR.trim()) - toCents(r.CashAccountCreditMYR.trim()), 0n); ledgerColumn = sumCents(ledgerRaw.map(r => r.SignedCashMovementMYR.trim())); } catch { /* recorded as a failed check */ }
    const sameIds = bankRows.length === bank.rows.length && bankRows.every((r, i) => r.rowId === bank.rows[i].recordId);
    // Every statement month must appear in the history with exactly the statement's records and net.
    // A month that may hold a held-back statement line (#191): every accepted statement row must be in the history (same date,
    // reference and signed amount). Any other history row must be a held-back line by every field that was readable, one
    // line for one row across the whole statement; otherwise the history is set aside.
    const heldBank = outputs.heldBack.filter(h => h.side === 'BANK');
    const unmatched: SourceRow[] = [];
    const monthAgreement = bankMonths.map(m => {
        const h = historyScoped.filter(r => r.period === m), b = bank.rows.filter(r => r.date.startsWith(m));
        const hNet = h.length ? sumCents(h.map(r => r.signedAmount)) : null, bNet = b.reduce((n, r) => n + BigInt(r.signedCents), 0n);
        const possible = heldBank.filter(x => x.date === null || x.date.startsWith(m)).length;
        if (!possible || hNet === null) return { m, ok: hNet === bNet && h.length === b.length, detail: hNet === null ? `${m} absent from history` : `${m}: history ${fromCents(hNet)} over ${h.length} rows; statement ${fromCents(bNet)} over ${b.length} rows` };
        const pool = new Map<string, SourceRow[]>(), key = (date: string, reference: string, cents: bigint) => `${date}|${reference.trim()}|${cents}`;
        for (const r of h) { const k = key(r.date, r.reference, toCents(r.signedAmount)); pool.set(k, [...(pool.get(k) ?? []), r]); }
        const found = b.filter(r => !!pool.get(key(r.date, r.reference, BigInt(r.signedCents)))?.pop()).length, extra = h.length - b.length;
        unmatched.push(...[...pool.values()].flat());
        return { m, ok: found === b.length, detail: `${m}: ${found} of the statement's ${b.length} accepted rows found in the history, which has ${extra} more row${extra === 1 ? '' : 's'}; ${possible} held-back line${possible === 1 ? '' : 's'} may fall in this month` };
    });
    const extrasAccounted = accountedByHeldRows(unmatched.map(r => ({ date: r.date, reference: r.reference, signedCents: toCents(r.signedAmount).toString() })), [...bankHeld, ...layoutHeld(bankParts)]);
    const historyChecks = historyDoc && !historyProblem ? [check('history-period', bankMonths.length > 1 ? 'History months equal the verified statement' : 'History month equals the verified statement', monthAgreement.every(a => a.ok), monthAgreement.map(a => a.detail).join('; ')),
        ...(heldBank.length ? [check('history-held-lines', 'Every other history row is a held-back statement line', extrasAccounted, `${unmatched.length} history row${unmatched.length === 1 ? '' : 's'} beyond the accepted statement rows; ${extrasAccounted ? 'each is one held-back line by every field that was readable' : 'not every one can be identified as a held-back line'}`)] : [])] : [];
    // Both readers of each document must hold back the same lines and between them account for every row.
    const words = (rows: { line: number }[]) => rows.length ? `line${rows.length === 1 ? '' : 's'} ${listLines(rows.map(r => r.line))}` : 'none';
    const bankAgree = bankParts.every((p, i) => heldLinesAgree(p.read, bankSeconds[i] && { heldBack: bankSeconds[i]!.heldBack, rows: bankSeconds[i]!.total }));
    const ledgerAgree = ledgerParts.every((p, i) => heldLinesAgree(p.read, { heldBack: ledgerSeconds[i].heldBack, rows: ledgerSeconds[i].rows.length + ledgerSeconds[i].heldBack.length }));
    const anyHeld = bankHeld.length + ledgerHeld.length + heldIn(bankSeconds).length + heldIn(ledgerSeconds).length > 0;
    const coreChecks = [
        ...(anyHeld ? [check('held-lines', 'Both readers of each document held back the same lines', bankAgree && ledgerAgree, bankAgree && ledgerAgree
            ? `Both bank readers held back ${words(byReaders.BANK)}; the ledger readers held back ${words(byReaders.LEDGER)}.`
            : `Counting no blank lines. Bank: normalizer ${words(bankHeld)}, second reader ${bankSeconds.every(x => x) ? words(heldIn(bankSeconds)) : 'unreadable'}. Ledger: normalizer ${words(ledgerHeld)}, second reader ${words(heldIn(ledgerSeconds))}.`)] : []),
        check('bank-parser', 'Second bank parser reads the same records', sameIds, `${bankRows.length} rows from the anomaly-source reader vs ${bank.rows.length} normalized`),
        check('bank-total', 'Bank signed total agrees across parsers', bankIndependent === bankNormalized, `${bankIndependent === null ? 'unavailable' : fromCents(bankIndependent)} vs ${fromCents(bankNormalized)}`),
        check('ledger-sides', 'Ledger Debit − Credit equals the signed column', ledgerSides !== null && ledgerSides === ledgerColumn, `${ledgerSides === null ? 'unavailable' : fromCents(ledgerSides)} vs ${ledgerColumn === null ? 'unavailable' : fromCents(ledgerColumn)}`),
        check('ledger-total', 'Ledger total agrees with normalized entries', ledgerSides === ledgerNormalized && ledgerRaw.length === ledger.rows.length, `${ledgerRaw.length} raw rows; ${ledgerSides === null ? 'unavailable' : fromCents(ledgerSides)} vs ${fromCents(ledgerNormalized)}`),
    ];
    // An AI-interpreted document's canonical form must carry exactly the total the gates computed from the original bytes.
    // Each file is held against its own total, so an error in one month cannot be hidden by another.
    for (const [side, parts] of [['bank', bankParts], ['ledger', ledgerParts]] as const) for (const { doc: d, read } of parts) {
        const original = d.interpretation?.canonicalNet;
        if (!original) continue;
        const normalized = fromCents(read.source.rows.reduce((n, r) => n + BigInt(r.signedCents), 0n)), detail = `original ${original} vs normalized ${normalized}`;
        coreChecks.push(parts.length > 1 ? check(`${side}-roundtrip-${d.sha256.slice(0, 16)}`, `${d.name}: verified records equal the original document`, original === normalized, detail)
            : check(`${side}-roundtrip`, `${side === 'bank' ? 'Bank' : 'Ledger'} canonical form equals the original document`, original === normalized, detail));
    }
    const verified = coreChecks.every(c => c.passed);
    outputs.history.accepted = verified && historyChecks.length > 0 && historyChecks.every(c => c.passed) && historyScoped.length > 0;
    if (historyDoc && !outputs.history.accepted) {
        historyDoc.decision = 'QUARANTINED'; historyDoc.reason = historyProblem ?? (historyScoped.length ? 'History does not agree with the verified statement month.' : 'History does not cover the statement business and currency.');
        quarantine.push({ kind: 'HISTORY', reference: historyDoc.name, status: 'NOT_CONSISTENT', reason: historyDoc.reason });
    }
    await emit('VERIFY', verified ? 'AUTO_ACCEPTED' : 'QUARANTINED', 'Independent parser and sums', verified ? `Bank and ledger figures independently verified${historyDoc ? outputs.history.accepted ? `; history agrees with the statement month${bankMonths.length > 1 ? 's' : ''}` : '; history quarantined' : ''}.` : 'Independent checks disagree; nothing downstream is computed.', [...coreChecks, ...historyChecks]);
    if (!verified) { quarantine.push({ kind: 'DOCUMENT', reference: bothNames, status: 'VERIFICATION_FAILED', reason: 'Independent checks disagree with the normalized records.' }); return finish('QUARANTINED', scope); }
    // A reference the two OCR passes read differently takes the other reading only when the other document carries
    // exactly that reference and the matcher pairs neither record as read (lib/reconciliation/ocr-references.ts).
    // References only, never amounts or dates; disclosed below.
    // Who each record names, for payments that carry another reference at the bank than in the books.
    const payees = { bank: new Map(bankRows.map(r => [r.rowId, r.counterparty])), ledger: new Map(ledgerRaw.map(r => [r.LedgerEntryID, r.Counterparty ?? ''])) };
    const reconciliation = { organizationId: DEMO_ORGANIZATION, scope: RECONCILIATION_SCOPE, heldBack: heldLines, payees };
    const asRead = reconcile(bank, ledger, reconciliation);
    const pairs = asRead.periods.flatMap(p => p.snapshot.results).filter(r => r.bankRecordId && r.ledgerRecordIds.length);
    /** The other readings of one side: every file's, each record under the name of the file it is in. */
    const readTwice = (docs: ProcessedDocument[]) => ({ document: docs[0].name, documentOf: new Map(docs.length > 1 ? docs.flatMap(d => (d.reading?.records ?? []).map((r): [string, string] => [r.id, d.name])) : []), alternatives: new Map(docs.flatMap(d => [...ocrReferenceAlternatives(d)])) });
    const references = chooseOcrReferences(
        { ...readTwice(bankDocs), rows: bank.rows, paired: new Set(pairs.map(r => r.bankRecordId!)) },
        { ...readTwice(ledgerDocs), rows: ledger.rows, paired: new Set(pairs.flatMap(r => r.ledgerRecordIds)) });
    if (references.choices.length) {
        bank = { ...bank, rows: references.bank }; ledger = { ...ledger, rows: references.ledger };
        const chosen = new Map(references.choices.filter(c => c.side === 'BANK').map(c => [c.recordId, c.chosen]));
        bankRows = bankRows.map(r => chosen.has(r.rowId) ? { ...r, reference: chosen.get(r.rowId)! } : r);
    }
    outputs.bank = bank; outputs.ledger = ledger; outputs.bankRows = bankRows;
    if (outputs.history.accepted) { outputs.history.rows = historyScoped; outputs.history.months = [...new Set(historyScoped.map(r => r.period))].sort(); }

    // 5. Reconcile through the reconciliation layer: every month both documents cover goes through the unchanged
    //    matcher, then every exception is resolved by a stated rule. Only what no rule explains is quarantined.
    const layer = references.choices.length ? reconcile(bank, ledger, reconciliation) : asRead;
    const snapshot = combinedSnapshot(layer), multi = layer.periods.length > 1;
    const view = readReconciliation(snapshot, { ...scope, period: layer.scope.periods, bankSha256: bank.sha256 });
    outputs.reconciliation = snapshot; outputs.reconciliationView = view; outputs.resolution = outcomeOf(layer);
    outputs.periods = layer.periods.map(p => ({ period: p.period, snapshot: p.snapshot, statement: p.statement }));
    outputs.statement = multi ? null : layer.periods[0].statement; outputs.notReconciled = layer.notReconciled;
    for (const i of layer.attention) quarantine.push({ kind: 'RECONCILIATION_EXCEPTION', reference: i.bankRecordId ?? i.ledgerRecordIds.join(', '), status: 'UNEXPLAINED', reason: i.rule });
    const allItems = layer.periods.flatMap(p => p.items);
    const matchedCount = layer.totals.matched, resolvedCount = allItems.length - layer.attention.length, exceptions = layer.attention.length;
    const layerPassed = layer.checks.every(k => k.passed) && layer.periods.every(p => p.checks.every(k => k.passed));
    const reconciledBank = layer.periods.reduce((n, p) => n + toCents(p.snapshot.cashMovement.bank), 0n);
    const bankOutside = bank.rows.filter(r => !layer.scope.months.includes(r.date.slice(0, 7))).reduce((n, r) => n + BigInt(r.signedCents), 0n);
    const notReconciledText = layer.notReconciled.map(n => `${n.period} (${n.side === 'BANK' ? 'bank only' : 'ledger only'}, ${n.records} records)`).join(', ');
    await emit('RECONCILE', view.status === 'AVAILABLE' && layerPassed ? 'AUTO_ACCEPTED' : 'QUARANTINED', 'Deterministic matching rules; reconciliation layer v1 resolution rules', `${multi ? `${layer.periods.length} months reconciled (${layer.scope.periods}); ` : ''}${matchedCount} outcomes matched automatically; ${resolvedCount} exceptions resolved by stated rules (${layer.totals.entries} correcting entries prepared); ${exceptions} unexplained${exceptions ? ' and flagged' : ''}.${notReconciledText ? ` Not reconciled, one side only: ${notReconciledText}.` : ''}`, [
        check('contract', 'Snapshot passes the reconciliation contract', view.status === 'AVAILABLE', view.status === 'AVAILABLE' ? 'Counts equal row-level results; difference equals bank − ledger' : view.reason),
        check('bank-movement', 'Reconciled bank movement equals the verified bank total', reconciledBank + bankOutside === bankNormalized && snapshot.cashMovement.bank === fromCents(reconciledBank), `${snapshot.cashMovement.bank}${bankOutside ? ` reconciled + ${fromCents(bankOutside)} in months without a ledger` : ''}`),
        ...layer.periods.flatMap(p => p.checks.map(k => check(`statement-${multi ? `${p.period}-` : ''}${k.id}`, multi ? `${p.period}: ${k.label}` : k.label, k.passed, k.detail))),
        ...layer.checks.map(k => check(`layer-${k.id}`, k.label, k.passed, k.detail)),
        ...(references.choices.length ? [check('ocr-references', 'References the two OCR passes read differently, settled by the other document', true, references.choices.map(c =>
            `${c.document}, ${c.recordId}: "${c.chosen}" not "${c.read}", as ${c.partner} in the ${c.side === 'BANK' ? 'ledger' : 'bank statement'} reads it`).join('; '))] : []),
    ]);

    // 6. Analytics and anomaly candidates from the same verified bank records; each candidate is checked against the books.
    outputs.totals = cashTotals(bankRows);
    // What the books say about each payment, for the invoice number that many banks leave out.
    const memos = new Map(ledger.rows.map(r => [r.recordId, r.description])), booksSay = new Map([...bankToLedger(layer.periods)].map(([id, entries]) => [id, entries.map(e => memos.get(e) ?? '').join(' ; ')]));
    outputs.anomalies = joinCandidates(detectAnomalies(bankRows), paymentPatterns(bankRows, outputs.history.accepted ? outputs.history.rows : [], booksSay));
    outputs.anomalyResolution = resolveAnomalies(outputs.anomalies, layer, { heldBack: heldBank.length });
    outputs.classification = classifyCash({ bankRows, months: scope.months, ledger: ledgerCategories(ledgerRaw), periods: layer.periods, historyRows: outputs.history.accepted ? outputs.history.rows : [] });
    // Money the books do not show is named where the books or the bank's own wording prove what it was for.
    const flaggedRows = new Set(outputs.anomalyResolution.items.filter(a => a.resolution === 'FLAGGED').map(a => a.row.rowId));
    outputs.resolution = noteSamePayments(identifyEntries(outputs.resolution, outputs.classification, booksEntries(ledgerRaw), flaggedRows), bankRows, booksSay, flaggedRows);
    for (const a of outputs.anomalyResolution.items) if (a.resolution === 'FLAGGED') quarantine.push({ kind: 'ANOMALY_CANDIDATE', reference: a.row.rowId, status: a.severity, reason: `${patternsOf(a).length ? `${dispositionOf(a)}. ` : ''}${a.rule} ${a.findings.map(f => f.rationale).join(' ')}` });
    const ar = outputs.anomalyResolution;
    // The books agree, and a payment is still to be checked: then "nothing needs your attention" is not the last word.
    if (ar.flagged && outputs.resolution.summary.endsWith(NOTHING_OPEN)) outputs.resolution = { ...outputs.resolution, summary: outputs.resolution.summary.slice(0, -NOTHING_OPEN.length).trimEnd() };
    await emit('ANALYZE', 'AUTO_ACCEPTED', `Exact cent arithmetic; ${DETECTOR_VERSION}; ${ar.version}`, `Net signed bank movement ${scope.currency} ${outputs.totals.net}; ${outputs.anomalies.length} anomaly candidate${outputs.anomalies.length === 1 ? '' : 's'}: ${ar.corroborated} confirmed by the books, ${ar.flagged} flagged.`, [
        check('consistency', 'Analytics total equals the verified bank movement', toCents(outputs.totals.net) === bankNormalized, `${outputs.totals.net}${bankOutside ? ` (${snapshot.cashMovement.bank} reconciled + ${fromCents(bankOutside)} in months without a ledger)` : ''}`),
        check('anomalies-resolved', 'Every anomaly candidate has exactly one resolution', ar.items.length === outputs.anomalies.length && ar.corroborated + ar.flagged === ar.items.length, `${ar.corroborated} confirmed by the books, ${ar.flagged} flagged`),
    ]);

    // 7. Forecast only from an accepted consecutive monthly history; otherwise the engine's own refusal is shown.
    // A budget or reported figures are compared with what was verified, and go into no other figure.
    const figureDocs = acceptedOf('MONTHLY_FIGURES');
    if (figureDocs.length) {
        const read = figureDocs.map(d => ({ d, name: d.name, got: readFigures(bytesOf(d)) })), bad = read.find(x => 'problem' in x.got);
        const compared = bad ? { file: bad.name, problem: (bad.got as { problem: string }).problem } : compareFigures(read.map(x => ({ name: x.name, rows: (x.got as { rows: FigureRow[] }).rows })), outputs.classification, scope);
        if ('figures' in compared) {
            outputs.figures = compared.figures;
            for (const { d, got } of read) { const rows = (got as { rows: FigureRow[] }).rows; Object.assign(d, { rows: rows.length, businessId: scope.businessId, currency: scope.currency, periods: [...new Set(rows.map(x => x.period))].sort() }); }
        } else for (const d of figureDocs) {
            // Not even the good one of two: figures that were meant to be read together say something else apart.
            d.decision = 'QUARANTINED'; d.reason = d.name === compared.file ? `These monthly figures were not used. ${compared.problem}` : `These monthly figures were not used, because ${compared.file} could not be.`;
            quarantine.push({ kind: 'DOCUMENT', reference: d.name, status: 'FIGURES_NOT_USED', reason: d.reason });
        }
    }
    outputs.forecast = forecastBusiness(outputs.history.accepted ? outputs.history.rows : bankRows);
    if (outputs.classification && outputs.classification.checks.every(k => k.passed)) {
        // Month-end balances only from a history whose running balances agree with every one of its records.
        let closing: Record<string, bigint> | null = null;
        if (outputs.history.accepted && historyDoc) {
            const raw = Papa.parse<Record<string, string>>(new TextDecoder().decode(bytesOf(historyDoc)).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' }).data;
            // The history's running balances include any held-back statement line (#191), while every total here leaves it
            // out: balance and movement would not foot, so no month-end balance is shown then.
            if (history.length === historyScoped.length && !heldBank.length) closing = verifiedClosingBalances(raw, history);
        }
        outputs.cashPlan = planCash({ classification: outputs.classification, historyRows: outputs.history.accepted ? outputs.history.rows : bankRows, months: outputs.history.accepted ? outputs.history.months : scope.months, currency: scope.currency, closing, balanceSource: closing && historyDoc ? historyDoc.name : null });
    }
    const f = outputs.forecast.forecast;
    await emit('FORECAST', f.status === 'AVAILABLE' ? 'AUTO_ACCEPTED' : 'UNAVAILABLE', `${FORECAST_VERSION} (six-month mean, rolling backtests)`, f.status === 'AVAILABLE' ? `${f.period} baseline from ${f.basis.months} months with ${f.tests} backtests.` : f.detail, [
        check('history', 'At least seven consecutive observed months', f.status === 'AVAILABLE', `${outputs.forecast.history.length} month${outputs.forecast.history.length === 1 ? '' : 's'} observed`),
    ]);

    // 8. Management summary from the same outputs.
    const next = nextMonth(outputs);
    outputs.report = {
        version: 'fingence-management-summary-v1', processingId: '', scope,
        sources: documents.filter(d => d.decision === 'AUTO_ACCEPTED' && d.role).map(d => ({ role: d.role!, name: d.name, sha256: d.sha256 })),
        cash: outputs.totals, reconciliation: { cashMovement: snapshot.cashMovement, counts: snapshot.counts }, anomalyCandidates: outputs.anomalies.length, anomaliesFlagged: ar.flagged,
        forecast: next ? { status: 'AVAILABLE', from: next.from, period: next.period, credits: next.receipts, debits: next.payments, net: next.net, range: next.range } : { status: 'UNAVAILABLE', detail: f.status === 'UNAVAILABLE' ? f.detail : 'No forecast.' },
        limitations: limitations(aiModels(), !!options.job),
    };
    await emit('REPORT', 'AUTO_ACCEPTED', 'Generated from the processing context', 'Summary, JSON evidence and printable report use the same figures.', [check('same-source', 'Every figure comes from this processing context', true, `${outputs.report.sources.length} source fingerprints`)]);
    return finish(exceptions || ar.flagged || quarantine.length ? 'COMPLETED_WITH_EXCEPTIONS' : 'COMPLETED', scope);
}

/** Both runners execute the same pure pipeline: the browser demo runner, and the server job runner (lib/server/processing/jobs.ts). */
export interface ProcessingRunner {
    readonly kind: 'BROWSER_DEMO_RUNNER' | 'BACKEND_JOB_RUNNER';
    run(inputs: DocumentInput[], onStage?: (stage: Stage) => void | Promise<void>, options?: ProcessingOptions): Promise<ProcessingContext>;
}
export const browserDemoRunner: ProcessingRunner = { kind: 'BROWSER_DEMO_RUNNER', run: (inputs, onStage, options) => processDocuments(inputs, sha256Hex, onStage, options) };
