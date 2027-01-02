'use client';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, Check, ChevronRight, FileText, Fingerprint, HardDrive, LoaderCircle, Play, RotateCcw, Server, ShieldAlert, Sparkles, Upload } from 'lucide-react';
import { arriveAt } from '@/components/arrive';
import { Fold, useOpenedByLink } from '@/components/fold';
import { PageHeader, Panel } from '@/components/ui';
import { Waiting } from '@/components/waiting';
import { GettingStarted } from '@/components/help/getting-started';
import { needsYou } from '@/lib/demo/attention';
import { MAX_RUN_DOCUMENTS, onceEach, tooManyFiles } from '@/lib/document-ingestion/limits';
import { JoinedFilesPanel, NotJoinedPanel } from './joined-files';
import { STAGE_TITLES, type DocumentInput, type StageId } from '@/lib/demo/pipeline';
import { stageResult } from '@/lib/demo/stage-result';
import { entriesReady, tally } from '@/lib/reconciliation/tally';
import { nextNet, readToday } from '@/lib/today';
import { fellShort, traceOf } from '@/lib/fin/narrate';
import { keepsRun, useDemoProcessing } from './context';
import { useTurn } from './turn';
import { AlreadyDone } from '@/components/workspace/already-done';
import { JoinFromHere } from '@/components/workspace/join-months';
import { DocumentEvidenceEntry } from './document-evidence';
import { DocumentPreview } from './document-preview';
import { FilesDrawn } from '@/components/drawn/files';
import { ConfidenceCard } from './confidence';
import { InterpretationPanel } from './interpretation-panel';
import { FinStop } from '@/components/fin/round';
import { setAside } from '@/lib/document-ingestion/set-aside';
import { AT } from '@/lib/fin/guide';
import { SetAsideDocuments } from './set-aside';
import { SaveRun, SavedToHistory } from './save-run';
import { useTechnicalDetail, useWorkspace } from '@/components/workspace/context';
import { Callout, DecisionBadge, PendingBadge, Stat, Table, button, chip, money, needButton, primaryButton, resultsEyebrow } from './shared';
import { RunTrace } from '@/components/fin/run-trace';

const SAMPLE = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];
/** A second fictional business: one quarter (January to March 2026) in SGD, with timing differences that clear across months. */
const QUARTER = ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'];
/** A third fictional business: a full financial year (January to December 2025) in MYR, with two years of bank history. */
const FULL_YEAR = ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'];
/** The same fictional transactions in unfamiliar layouts (needs the AI gateway), plus the canonical history for the forecast. */
const UNFAMILIAR = ['unfamiliar/bank-statement-march-2026-export.csv', 'unfamiliar/general-ledger-cash-march-2026.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];
/** The same documents as an Excel workbook, as text PDFs and as scans (all need the AI gateway), plus the canonical history. */
const FORMATS = [
    { label: 'Unfamiliar CSV', paths: UNFAMILIAR },
    { label: 'Excel workbook', paths: ['unfamiliar/rimba-demo-kitchen-march-2026.xlsx', 'demo-bank-history-2025-04-to-2026-03.csv'] },
    { label: 'PDF statements', paths: ['unfamiliar/bank-statement-march-2026.pdf', 'unfamiliar/general-ledger-cash-march-2026.pdf', 'demo-bank-history-2025-04-to-2026-03.csv'] },
    { label: 'Scanned (OCR)', paths: ['unfamiliar/bank-statement-march-2026-scan.pdf', 'unfamiliar/general-ledger-cash-march-2026-scan.jpg', 'demo-bank-history-2025-04-to-2026-03.csv'] },
];
const ROLE: Record<string, string> = { BANK_STATEMENT: 'Bank statement', GENERAL_LEDGER: 'General ledger (cash account)', BANK_HISTORY: 'Bank transaction history', MONTHLY_FIGURES: 'Budget or reported figures' };
/** After this long, a page that is still reading its kept run gives the chooser back. */
const SLOW_MS = 4000;
const never = () => () => undefined, inBand = 'font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 whitespace-nowrap';
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

/** A result starts at its headline. The address may still name the part the person came from, which would open again. */
function startAtTop() { if (location.hash) history.replaceState(history.state, '', location.pathname + location.search); arriveAt('/data'); }

async function hex(bytes: Uint8Array) {
    const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', copy.buffer))].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Phase 1 Data experience: select documents once, process once, inspect every stage's evidence. */
export default function DemoDataWorkspace() {
    const { status, context, liveStages, processedAt, persisted, error, process, clear, ai, aiWait, serverJobs, serverState, inputs } = useDemoProcessing();
    const [selected, setSelected] = useState<DocumentInput[]>([]);
    const [notice, setNotice] = useState<string | null>(null), [counted, setCounted] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    // Paused by an Admin (signed in) or, without sign-in, by server processing's own pause switch: either stops new processing.
    const workspace = useWorkspace(), technical = useTechnicalDetail(), paused = workspace.session?.processing.paused ? workspace.session.processing : serverState?.paused ? serverState : null;
    const busy = status === 'processing' || loading;

    async function loadSample(paths = SAMPLE) {
        setLoading(true); setNotice(null); setCounted(null);
        try {
            const manifests = Object.fromEntries(await Promise.all(['', 'unfamiliar/', 'quarter/', 'full-year/'].map(async dir => [dir, (await (await fetch(`/demo/${dir}manifest.json`, { cache: 'no-store' })).json() as { files: Record<string, { sha256: string }> }).files] as const)));
            const files = await Promise.all(paths.map(async path => {
                const bytes = new Uint8Array(await (await fetch(`/demo/${path}`, { cache: 'no-store' })).arrayBuffer());
                const [dir, name] = path.includes('/') ? [path.slice(0, path.lastIndexOf('/') + 1), path.slice(path.lastIndexOf('/') + 1)] : ['', path];
                // The published manifest pins each sample's bytes; a mismatch is reported instead of processed as the sample.
                if (manifests[dir]?.[name]?.sha256 !== await hex(bytes)) throw Error(name);
                return { name, bytes, provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const };
            }));
            setSelected(files);
        } catch { setNotice('The synthetic sample documents could not be loaded or did not match their published fingerprints.'); }
        finally { setLoading(false); }
    }
    async function choose(list: FileList | null) {
        if (!list?.length) return;
        const refusal = tooManyFiles(list.length, selected.length);
        if (refusal) { setNotice(refusal); return; }
        const once = onceEach(await Promise.all([...list].map(async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), provenance: 'USER_SUPPLIED' as const }))));
        setSelected(once.files); setCounted(once.notice); setNotice(null);
    }
    const stages = (Object.keys(STAGE_TITLES) as StageId[]).map(id => ({ id, title: STAGE_TITLES[id], stage: liveStages.find(s => s.id === id) }));
    const ended = status === 'ready' || status === 'failed';
    const scope = context?.scope, out = context?.outputs, next = out ? nextNet(out) : null, sides = tally(context), toExplain = needsYou(context).filter(x => x.reconciliation).length;

    const stageDone = stages.filter(x => x.stage).length;
    const quarantinedRun = ended && (status === 'failed' || context?.status === 'QUARANTINED');
    // The assistant narrates the run (RunTrace); the full stage list with every check folds away unless asked for. A
    // quarantined run keeps it open to show exactly why.
    const [showStages, setShowStages] = useState(false), listOpen = quarantinedRun || showStages;
    // The tab keeps a run and reads it again: until then it is not a page without one. Scans can take long, and then other files can be chosen meanwhile.
    const restoring = useSyncExternalStore(never, keepsRun, () => false) && status === 'loading', [slow, setSlow] = useState(false), waiting = restoring && !slow, worked = useRef(false);
    useEffect(() => { if (!restoring) return; const timer = setTimeout(() => setSlow(true), SLOW_MS); return () => { clearTimeout(timer); setSlow(false); }; }, [restoring]);
    useEffect(() => { if (status !== 'ready') worked.current = status === 'processing'; }, [status]);
    const finished = status === 'ready' && !!context, { running, settling } = useTurn(status === 'processing' || (status === 'loading' && !waiting), finished, () => {
        if (worked.current) { startAtTop(); return; }
        // A kept run came late, while files were being chosen: the person stays with those.
        if (selected.length) history.replaceState(history.state, '', '#choose');
        arriveAt(`/data${location.hash}`);
    }), done = finished && !running;
    const current: Step = finished ? 3 : selected.length || status === 'processing' ? 2 : 1;
    // Asked to process again from the end of a result, the page gets short: the steps that are running come into view.
    const wasDone = useRef(done);
    useLayoutEffect(() => {
        if (wasDone.current && running && status === 'processing') document.getElementById('process')?.scrollIntoView({ behavior: 'instant', block: 'start' });
        wasDone.current = done;
    }, [running, done, status]);
    // While the steps and the preview under them grow, the browser would hold what is lower still and push the steps off the screen.
    useLayoutEffect(() => {
        if (!running) return;
        const page = [document.documentElement.style, document.body.style];
        for (const x of page) x.overflowAnchor = 'none';
        return () => { for (const x of page) x.overflowAnchor = ''; };
    }, [running]);
    useOpenedByLink(done);
    /** Something is chosen, running or done: before that, the page is only the question of which documents. */
    const begun = !!selected.length || status === 'processing' || ended;
    const checks = liveStages.flatMap(x => x.checks), passed = checks.filter(c => c.passed).length;
    const steps = traceOf(liveStages, false), notRun = steps.filter(l => l.state === 'not-run').length, short = fellShort(steps);

    const aiOff = workspace.session ? !workspace.session.ai.enabled : !workspace.enabled && !!ai && !ai.available;
    const handled = <section role="note" aria-label={workspace.session || workspace.enabled ? 'Test version data notice' : 'Public prototype data notice'} className="text-[14px] leading-relaxed">
            <div className="flex gap-2.5">
                <ShieldAlert aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--warn)]" />
                {workspace.session || workspace.enabled
                    ? <p><strong>Test version{workspace.session ? ` for ${workspace.session.organization.name}` : ''}: use the sample documents or test files, not confidential records.</strong> The built-in samples are fictional.</p>
                    : <p><strong>Public prototype: do not submit confidential or real financial documents.</strong> The built-in sample documents are fictional.</p>}
            </div>
            {/* It decides which files are worth choosing, so it stands before the choice and not in the fold below. */}
            {aiOff ? <p className="mt-1.5 pl-7"><strong>AI is off.</strong> PDFs, scans and unfamiliar layouts will be set aside.</p> : null}
            <details className="group open:mt-1 open:overflow-hidden open:rounded-2xl open:border open:border-[var(--border)] open:bg-[var(--surface)]">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center gap-1.5 pr-3 font-medium text-[var(--muted)] hover:text-[var(--ink)] group-open:px-4"><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron transition-transform" />How your documents are handled</summary>
                <ul className="grid gap-px border-y border-[var(--border)] bg-[var(--border)] sm:grid-cols-3" aria-label="How your documents are handled">
                    <li className="flex gap-3 bg-[var(--surface)] px-4 py-3"><Server aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" /><span className="text-note leading-snug"><strong className="block text-sm">{serverJobs ? 'Processed on the FinGence server' : 'Processed in this browser'}</strong><span className="text-[var(--muted)]">{workspace.session ? 'This browser re-checks the result.' : serverJobs ? 'Files are not stored there; this browser re-checks the result.' : 'Your own files are not uploaded to a server.'}</span></span></li>
                    <li className="flex gap-3 bg-[var(--surface)] px-4 py-3"><Sparkles aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" /><span className="text-note leading-snug"><strong className="block text-sm">{ai?.available ? 'AI suggests layouts only' : 'Fixed rules, not live AI'}</strong><span className="text-[var(--muted)]">{ai?.available ? 'It sees part of an unfamiliar document and never supplies an amount.' : 'Every figure is computed deterministically.'}</span></span></li>
                    <li className="flex gap-3 bg-[var(--surface)] px-4 py-3"><HardDrive aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" /><span className="text-note leading-snug"><strong className="block text-sm">{workspace.session ? 'Saved to your History' : 'Kept in this tab only'}</strong><span className="text-[var(--muted)]">{workspace.session ? 'With its documents. Some data stays after you delete it.' : 'Until you press Clear results or close the tab.'}</span></span></li>
                </ul>
                <div className="space-y-2 px-4 py-3 text-note leading-relaxed text-[var(--muted-strong)]">
                    {workspace.session ? <p><strong>Every run is saved to your team&apos;s History.</strong> Its documents are kept in private storage (once each), with the AI&apos;s accepted readings, so opening the run later recomputes exactly the same results. Everyone in your organization can open it, so nobody repeats the work. It stays there until you delete it on History. The verified records and results stay after you delete the run, with no automatic deletion yet.</p> : null}
                    {serverJobs
                        ? <p><strong>Processing runs on the FinGence server.</strong> Your files are sent to the server for one processing job and are not stored there; the server stores their fingerprints, decisions, verified records, reconciliation and anomaly results. This browser then re-checks the result from the same files. Their contents are kept temporarily in this tab&apos;s sessionStorage so results survive a reload, until you press Clear results or close the tab.</p>
                        : <p>If you choose your own files, they are read and processed locally in this browser{workspace.session ? ', then saved to your History as above' : ' and are not uploaded to a server'}; scans and images are read by OCR here too, with an engine that FinGence itself serves. Their contents are kept temporarily in this tab&apos;s sessionStorage so results survive a reload, until you press Clear results or close the tab.</p>}
                    {ai?.available
                        ? <p><strong>AI layout interpretation is on.</strong> Documents in the supported layouts are recognised by fixed schema rules. For an unfamiliar layout, its file name, up to 25 of its lines and five examples from each column are sent (a short document can be sent whole) through the FinGence server to {ai.model} on Groq, which proposes the layout. Deterministic checks on every row of the original file decide whether it is accepted; the model never supplies an amount, and every figure is computed {serverJobs ? 'on the server and re-checked in this browser' : 'in this browser'}.</p>
                        : <p>Roles and columns are recognised by fixed schema rules and every figure is computed deterministically. This is not live AI inference.</p>}
                    <p><Link href="/help#privacy" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">See everything that is kept, for how long, and what AI sees</Link></p>
                </div>
            </details>
        </section>;
    const chooser = <div className="space-y-4 p-4 sm:p-5">
                    <label className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-4 text-center text-sm transition-colors hover:border-[var(--brand)] hover:bg-[var(--brand-soft)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                        <span className="inline-flex items-center gap-2 text-[17px] font-semibold text-[var(--brand-ink)]"><Upload aria-hidden="true" size={19} />Choose files</span>
                        <span className="text-[14px] text-[var(--muted)]">CSV, Excel, PDF, or a scan or photo · up to {MAX_RUN_DOCUMENTS} files · no labels needed</span>
                        <input className="sr-only" type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.pdf,application/pdf,.png,.jpg,.jpeg,image/png,image/jpeg" multiple disabled={busy} onChange={e => { void choose(e.target.files); e.target.value = ''; }} />
                    </label>
                    <div role="group" aria-label="Samples" className="flex flex-wrap items-center gap-2">
                        <p className="mr-1 text-[14px] text-[var(--muted)]">Or try a fictional sample:</p>
                        {([['One month', 'March 2026, MYR', SAMPLE], ['A quarter', 'January to March 2026, SGD', QUARTER], ['A full year', '2025, MYR', FULL_YEAR]] as const).map(([label, detail, paths]) => <button key={label} type="button" title={detail} className={chip(false)} disabled={busy} onClick={() => void loadSample([...paths])}>{label}<span className="sr-only">: {detail}</span></button>)}
                    </div>
                    <details className="text-[14px] text-[var(--muted)]">
                        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron transition-transform" />Add a budget or a management report</summary>
                        <p className="mt-1 leading-relaxed">Choose it together with your bank statement and books, as a CSV or Excel table with one row for each category and month: <strong>Month</strong> (2026-03), <strong>Category</strong> as your books name it, <strong>Direction</strong> (Credit or Debit), and <strong>Budget</strong>, <strong>Reported</strong>, or both. Analytics and the report then show it beside the cash that really moved. Examples for the full-year sample: <a download href="/demo/full-year/demo-budget-2025-fy-myr.csv" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">a budget</a> and <a download href="/demo/full-year/demo-management-report-2025-fy-myr.csv" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">a management report</a>.</p>
                    </details>
                    {ai?.available ? <details className="text-[14px] text-[var(--muted)]">
                        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron transition-transform" />The same sample in other formats, read with AI</summary>
                        <div role="group" aria-label="Samples in other formats (AI)" className="mt-1 flex flex-wrap gap-2">{FORMATS.map(f => <button key={f.label} type="button" className={chip(false)} disabled={busy} onClick={() => void loadSample(f.paths)}>{f.label}</button>)}</div>
                    </details> : null}
                    <details className="text-[14px] text-[var(--muted)]">
                        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron transition-transform" />About the samples and your own files</summary>
                        <p className="mt-1 leading-relaxed">Sample: a fictional bank statement and cash-account ledger for March 2026, plus 12 months of bank history (generated by <code>scripts/generate-demo-documents.mjs</code>). The quarter sample is a second fictional business with three months in Singapore dollars, where timing differences clear from one month to the next (<code>scripts/generate-quarter-documents.mjs</code>). The full-year sample is a third fictional business, a furniture maker, with a whole financial year in ringgit and two years of bank history: seasonal sales, a new trade customer from July, an equipment purchase and a year-end bonus (<code>scripts/generate-full-year-documents.mjs</code>). You may instead choose your own files: CSV, Excel (.xlsx), PDF statements, or scans and photos (PDF, PNG, JPEG); you do not need to label them. Use only fictional or non-confidential test data.{ai?.available ? ` The unfamiliar-layout samples are the same fictional transactions exported with other headings, date and number formats; the Excel, PDF and scanned samples hold the same documents in those formats. They are read by the AI interpreter and checked against the arithmetic in each document. Scans are read by OCR ${serverJobs ? 'on the server and again in this browser' : 'in this browser'}, which can take up to a minute, and an OCR misreading of a reference code shows up as a reconciliation item to review.` : ''}</p>
                    </details>
                    {notice ? <Callout role="alert" tone="bad">{notice}</Callout> : null}
                    {counted ? <Callout role="status">{counted}</Callout> : null}
                    {selected.length ? <div>
                        <p className="mb-2 text-[14px] font-semibold">{selected.length} {selected.length === 1 ? 'document' : 'documents'} {finished && sameDocuments(selected, inputs) ? 'in the result now' : 'chosen'}</p>
                        <ul aria-label="Selected documents" className="space-y-1.5">{selected.map(d => <li key={d.name} className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"><FileText aria-hidden="true" size={16} className="shrink-0 text-[var(--muted)]" /><span className="min-w-0 flex-1 break-all">{d.name}</span><span className="shrink-0 text-xs text-[var(--muted)]">{kb(d.bytes.byteLength)} · {d.provenance === 'PUBLIC_SYNTHETIC_SAMPLE' ? 'sample' : 'yours'}</span></li>)}</ul>
                    </div> : null}
                    {workspace.session && selected.length && !sameDocuments(selected, inputs) ? <AlreadyDone documents={selected} /> : null}
                    {begun ? <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-4 sm:flex-row">
                        <button type="button" className={`${primaryButton} sm:flex-1`} disabled={busy || !selected.length || !!paused} onClick={() => void process(selected)}>{status === 'processing' ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <Play aria-hidden="true" size={16} />}Process Financial Documents</button>
                        <button type="button" className={button} disabled={busy || (status !== 'ready' && status !== 'failed')} onClick={() => { clear(); setSelected([]); startAtTop(); }}><RotateCcw aria-hidden="true" size={16} />Clear results</button>
                    </div> : null}
                </div>;
    const processed = <>
                <div className="border-b border-[var(--border)] px-4 py-3 sm:px-5">
                    <div className="flex items-center justify-between gap-3 text-xs"><span className="font-semibold text-[var(--ink)]">{status === 'processing' ? `Stage ${Math.min(stageDone + 1, stages.length)} of ${stages.length}: ${stages[stageDone]?.title ?? 'finishing'}` : stageDone ? `${stageDone} of ${stages.length} stages · ${passed} of ${checks.length} checks passed` : 'Not started'}</span>{stageDone ? <button type="button" className="min-h-9 shrink-0 font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2" aria-expanded={listOpen} onClick={() => setShowStages(v => !v)}>{listOpen ? 'Hide every check' : 'Show every check'}</button> : null}</div>
                    <div role="progressbar" aria-label="Processing progress" aria-valuemin={0} aria-valuemax={stages.length} aria-valuenow={stageDone} className="mt-2 h-1.5 overflow-hidden rounded-md bg-[var(--surface-sunken)]"><span className={`block h-full rounded-md transition-[width] duration-500 ${quarantinedRun ? 'bg-[var(--warn)]' : status === 'ready' ? 'bg-[var(--good)]' : 'bg-[var(--brand)]'}`} style={{ width: `${(stageDone / stages.length) * 100}%` }} /></div>
                </div>
                <RunTrace stages={liveStages} processing={status === 'processing'} ended={ended && stageDone > 0} failed={status === 'failed'} />
                {context && technical ? <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2 text-xs text-[var(--muted)] sm:px-5"><Fingerprint aria-hidden="true" size={14} className="text-[var(--brand)]" /><span>Processing ID <code className="break-all text-[var(--ink)]">{context.processingId}</code> · same documents always give the same ID{context.job ? <> · server job <code className="break-all text-[var(--ink)]">{context.job.id}</code>, results stored, re-checked in this browser</> : null}</span></p> : null}
                {listOpen ? <ol className="px-4 py-3 sm:px-5" aria-label="Every stage and its checks">
                    {stages.map(({ id, title, stage }, i) => {
                        const tone = stage ? stage.decision === 'AUTO_ACCEPTED' ? 'bg-[var(--good)] text-white' : stage.decision === 'QUARANTINED' ? 'bg-[var(--warn)] text-white' : 'bg-[var(--border-strong)] text-[var(--ink)]' : status === 'processing' && i === stageDone ? 'bg-[var(--brand-soft)] text-[var(--brand)] ring-2 ring-[var(--brand)]' : 'bg-[var(--surface-sunken)] text-[var(--muted)]';
                        return <li key={id} className="relative flex gap-3 pb-3 last:pb-0">
                            {i < stages.length - 1 ? <span aria-hidden="true" className={`absolute left-[13px] top-8 bottom-0 w-px ${stage ? 'bg-[var(--good-line)]' : 'bg-[var(--border)]'}`} /> : null}
                            <span aria-hidden="true" className={`relative z-[1] grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold ${tone}`}>{stage?.decision === 'AUTO_ACCEPTED' ? <Check size={15} strokeWidth={3} /> : status === 'processing' && !stage && i === stageDone ? <LoaderCircle size={14} className="animate-spin" /> : i + 1}</span>
                            <div className="min-w-0 flex-1 pt-0.5">
                                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                    <p className="text-sm font-semibold"><span className="sr-only">{i + 1} </span>{title}</p>
                                    {stage ? <DecisionBadge decision={stage.decision} /> : ended || status === 'processing' ? <span className="text-xs text-[var(--muted)]">{status === 'processing' ? 'Waiting' : 'Not run'}</span> : <PendingBadge />}
                                </div>
                                {stage ? <details className="mt-1 text-sm">
                                    <summary className="flex cursor-pointer gap-1 text-note leading-snug text-[var(--muted-strong)]"><ChevronRight aria-hidden="true" size={14} className="disclosure-chevron mt-0.5 shrink-0 transition-transform" /><span>{stageResult(stage)}</span></summary>
                                    <div className="mt-2 rounded-xl bg-[var(--surface-subtle)] p-3 ring-1 ring-inset ring-[var(--edge)]">
                                        <p className="text-xs text-[var(--muted)]">Method: {stage.method}</p>
                                        <ul className="mt-2 space-y-1.5 text-xs">{stage.checks.map(c => <li key={c.id} className="flex gap-2"><span aria-hidden="true" className={`mt-px grid size-4 shrink-0 place-items-center rounded-md text-xs font-bold ${c.passed ? 'bg-[var(--good-soft)] text-[var(--good)]' : 'bg-[var(--warn-soft)] text-[var(--warn)]'}`}>{c.passed ? '✓' : '!'}</span><span><strong>{c.label}</strong> <span className="sr-only">{c.passed ? 'passed' : 'not passed'}</span>· {c.detail}</span></li>)}</ul>
                                    </div>
                                </details> : null}
                            </div>
                        </li>;
                    })}
                </ol> : stageDone || status === 'processing' ? null : <p className="px-4 py-4 text-sm leading-relaxed text-[var(--muted-strong)] sm:px-5">Press <strong className="text-[var(--ink)]">Process Financial Documents</strong>. FinGence identifies them, checks every record in {stages.length} stages and reconciles the bank against the ledger. It takes a few seconds.</p>}
                {aiWait && status === 'processing' ? <Callout role="status" tone="warn" className="m-4"><span className="inline-flex items-center gap-2"><LoaderCircle aria-hidden="true" className="shrink-0 animate-spin" size={16} />Waiting about {aiWait} s for the AI provider&apos;s per-minute limit before interpreting the next document.</span></Callout> : null}
                {error ? <Callout role="alert" tone="bad" className="m-4">{error}</Callout> : null}
    </>;
    /** The documents as chosen, until they have been processed (then the side-by-side view shows them). */
    const preview = selected.length && !(finished && sameDocuments(selected, inputs)) ? <DocumentPreview documents={selected} /> : null;
    const pausedNotice = paused ? <Callout role="alert" tone="bad" title="Processing is paused by your administrator.">You can still look at earlier results; new documents cannot be processed until they resume it.{paused.reason ? ` Their note: ${paused.reason}` : ''}</Callout> : null;
    if (waiting) return <><PageHeader eyebrow="Documents" title="Documents" />{pausedNotice ? <div className="mb-6">{pausedNotice}</div> : null}<Waiting what="Loading your results" shape="cards" /></>;
    if (!done) return <>
        <PageHeader eyebrow="Documents" title="Process documents" description={`Choose your bank statements and general ledgers, one file each or one for every month. Process them once, and every page shows the checked results.`} />
        {restoring ? <Waiting className="mb-6" what="Loading your results. You can choose other files meanwhile" shape="none" /> : null}
        <GettingStarted />
        <Steps current={current} reach={context ? 3 : begun ? 2 : 1} progress={status === 'processing' ? { done: stageDone, total: stages.length } : null} />
        <div className="mb-6">{handled}</div>
        {pausedNotice ? <div className="mb-6">{pausedNotice}</div> : null}
        <div className={`grid min-w-0 items-start gap-5 ${begun ? 'xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : ''}`}>
            <Panel sign="papers" className="scroll-mt-20" id="choose" title="Choose documents" eyebrow="Step 1">{chooser}</Panel>
            {begun ? <Panel sign="checks" className="scroll-mt-20" id="process" title="Process and check" eyebrow={`Step 2 · ${serverJobs ? 'on the FinGence server' : 'in this browser'}`}>{processed}</Panel> : null}
        </div>
        {preview}
    </>;

    // Done: how it went and the way on, then what needs a person, the figures and the documents. The finished steps are a line each.
    const figures = scope && out?.reconciliation && out.totals ? { ...out, scope, totals: out.totals, reconciliation: out.reconciliation } : null, said = `${stageDone} of ${stages.length} stages, ${passed} of ${checks.length} checks passed${notRun ? `, ${notRun} ${notRun === 1 ? 'step' : 'steps'} not run` : ''}`, read = context.documents.filter(d => d.decision === 'AUTO_ACCEPTED').length;
    const checked = <Panel sign="checks" className="scroll-mt-20" id="process" title="Process and check" eyebrow={serverJobs ? 'On the FinGence server' : 'In this browser'}>{processed}</Panel>;
    const again = <div className="space-y-1 pt-1">
        <p className="px-4 pt-3 text-[15px] leading-relaxed text-[var(--muted-strong)] sm:px-5">Bank statements and general ledgers, one file each or one for every month.{figures ? ' The result above stays until you process them.' : ''}</p>
        <div className="px-4 pt-3 sm:px-5">{handled}</div>{chooser}{preview ? <div className="px-4 pb-4 sm:px-5 sm:pb-5 [&>*]:mt-0">{preview}</div> : null}
    </div>;
    return <div className={settling ? 'pointer-events-none' : undefined}>
        <section id={out?.notJoined ? undefined : 'results'} className="scroll-mt-20">
            <PageHeader eyebrow={scope ? `Documents · ${resultsEyebrow(scope)}` : 'Documents'} title={figures ? readToday(context)?.headline ?? 'Your documents are checked' : 'No result from these files'}
                description={figures ? <><strong className="font-semibold text-[var(--ink)]">{figures.scope.businessName}.</strong> FinGence read {read} {read === 1 ? 'document' : 'documents'} with {figures.totals.rows} bank records. <a href="#process" className={inBand}>{passed} of {checks.length} checks passed</a>.</>
                    : out?.notJoined ? <>The files do not fit together, so nothing was processed. The exact check is under <a href="#process" className={inBand}>Process and check</a>.</> : <>No figures are shown, because a document was set aside or the documents do not belong together. The exact check is under <a href="#process" className={inBand}>Process and check</a>.</>}
                actions={<div className="flex flex-wrap gap-2.5 print:hidden">{figures ? <Link href="/" className={toExplain ? needButton : primaryButton}>{toExplain ? 'See what needs you' : 'See the result on Today'}</Link> : null}<a href="#choose" className={button}><Upload aria-hidden="true" size={16} />Choose new files</a></div>} />
            <div className="-mt-1 space-y-4 sm:-mt-2">
                {pausedNotice}
                {out?.notJoined ? <NotJoinedPanel why={out.notJoined} /> : null}
            {context.documents.some(d => setAside(d)) ? <FinStop at={AT.setAside} /> : null}<SetAsideDocuments key={context.processingId} context={context} inputs={inputs} busy={busy} process={files => void process(files)} />
            {/* Rows a reader could not accept (#191): every one listed with its line and why, for everyone, since they are in no total. */}
            {out?.heldBack.length ? <FinStop at={AT.heldBack} /> : null}
            {out?.heldBack.length ? <Panel need sign="aside" className="scroll-mt-20" id="held-back" title={out.heldBack.length === 1 ? 'Row held back' : `${out.heldBack.length} rows held back`} eyebrow="Left out of every total">
                <p className="px-4 pt-4 text-sm leading-relaxed text-[var(--muted-strong)] sm:px-5">FinGence could not read {out.heldBack.length === 1 ? 'this row' : 'these rows'}, so {out.heldBack.length === 1 ? 'it is' : 'they are'} in no total and no match. Correct {out.heldBack.length === 1 ? 'it' : 'them'} in the original document, then process again. Records {out.heldBack.length === 1 ? 'it' : 'they'} could be the other side of are flagged, not explained away.</p>
                <div className="p-4 sm:p-5"><Table caption="Rows held back" numeric={[1, 5]} columns={['Document', 'Line', 'Why', 'Record', 'Date', 'Amount']} rows={out.heldBack.map(h => [
                    <span key="d" className="break-all">{h.document}</span>, h.line, h.reason, h.recordId ?? 'Unreadable', h.date ?? 'Unreadable', h.signedAmount === null ? 'Unknown' : money(scope?.currency ?? '', h.signedAmount),
                ])} /></div>
            </Panel> : null}
                {figures ? <div>
                    <h2 className="sr-only">Verified outputs</h2>
                    <div>
                        <FilesDrawn context={context} />
                        <ConfidenceCard context={context} />
                        <div className="card mt-4 ruled grid-cols-2 rounded-3xl xl:grid-cols-4">
                    <Stat plain label="Net movement" value={money(figures.scope.currency, figures.totals.net)} detail={`${figures.totals.rows} bank records`} />
                    <Stat plain label="Bank − ledger difference" value={money(figures.scope.currency, figures.reconciliation.cashMovement.signedDifference)} detail={`Ledger ${money(figures.scope.currency, figures.reconciliation.cashMovement.ledger)}`} />
                    <Stat plain label="On both sides" value={sides ? String(sides.both) : 'Not compared'} detail={sides ? [entriesReady(sides.entries), ...(sides.notAtBank ? [`${sides.notAtBank} not at the bank yet`] : []), `${sides.open} open`].join(' · ') : undefined} />
                    <Stat plain label="Next month, expected net" value={next ? money(figures.scope.currency, next.net) : 'Unavailable'} detail={next?.detail ?? 'Needs 7 consecutive months'} />
                        </div>
                    </div>
                    <nav aria-label="Connected results" className="mt-3 flex flex-wrap items-center gap-x-5 px-1">
                    {([['/transactions', 'Transactions'], ['/reconciliation', 'Reconciliation'], ['/analytics', 'Analytics'], ['/anomalies', 'Anomalies'], ['/forecasting', 'Forecasting'], ['/reports', 'Reports'], ['/ask', 'Finance Q&A']] as const).map(([href, label]) => <Link key={href} href={href} className="inline-flex min-h-11 items-center text-[15px] font-medium text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-4 hover:decoration-[var(--brand)]">{label}</Link>)}
                    </nav>
                    <div className="mt-1 overflow-hidden rounded-2xl card empty:hidden [&>*]:border-t-0 [&>*]:py-2.5">{context.job ? <SavedToHistory processingId={context.processingId} /> : <SaveRun context={context} />}</div>
                </div> : null}
            </div>
        </section>
        <div className="mt-5 space-y-5">
            {scope && serverJobs && workspace.session ? <JoinFromHere processingId={context.processingId} /> : null}
            {figures ? short ? checked : null : <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">{checked}<Panel sign="papers" className="scroll-mt-20" id="choose" title="Choose documents" eyebrow="Try again">{again}</Panel></div>}
            {/* What FinGence read, next to each document as supplied: open at once, as SAIC asked. */}
            <DocumentEvidenceEntry context={context} inputs={inputs} defaultOpen />
            <div className="ledger">
                {out?.joined.length ? <JoinedFilesPanel joined={out.joined} /> : null}
                {figures && !short ? <Fold sign="checks" id="process" title="Process and check" say={said} about={serverJobs ? 'On the FinGence server' : 'In this browser'}>{processed}</Fold> : null}
                {figures ? <Fold sign="papers" id="choose" title="Choose new files" say="Sample or test files only. Or clear these results">{again}</Fold> : null}
                <GettingStarted line />
            </div>
            {/* The documents table, the AI layout panel (model, tokens, cost) and the like are for Admins; a Finance user has the confidence above. */}
            {technical ? <details className="group rounded-2xl card shadow-[var(--shadow-panel)]">
                <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold sm:px-5"><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron transition-transform" />Technical details<span className="ml-auto text-xs font-normal text-[var(--muted)]">Admins and Superadmins</span></summary>
                <div className="space-y-5 border-t border-[var(--border)] p-4 sm:p-5">
                    <Panel sign="papers" title="Documents identified" eyebrow={processedAt ? `Details · processed ${new Date(processedAt).toLocaleString()}${persisted ? '' : ' · not kept after reload'}` : 'Details'}>
                        <Table caption="Identified documents" columns={['Document', 'Role', 'Decision', 'Records', 'Scope', ...(technical ? ['SHA-256'] : [])]} rows={context.documents.map(d => [
                            <span key="n" className="grid gap-1"><span className="break-all">{d.name}</span>{d.source?.kind === 'WORKSHEET' ? <span className="text-xs font-normal text-[var(--muted)]">Worksheet {d.source.sheetNumber} of {d.source.workbook}{technical ? <> · workbook SHA-256 <code>{d.source.workbookSha256.slice(0, 12)}…</code></> : null}</span>
                                : d.source ? <span className="text-xs font-normal text-[var(--muted)]">{d.source.kind === 'OCR' ? `Read by OCR ${context.job ? 'on the server' : 'in this browser'} · ${d.source.confidence}% mean confidence` : 'PDF text layer'} · {d.source.pages} page{d.source.pages === 1 ? '' : 's'}{technical ? <> · file SHA-256 <code>{d.source.fileSha256.slice(0, 12)}…</code></> : null}</span> : null}</span>, d.role ? ROLE[d.role] : 'Not identified',
                            <span key="d" className="grid justify-items-start gap-1"><DecisionBadge decision={d.decision} label={d.decision === 'AUTO_ACCEPTED' && context.status === 'QUARANTINED' ? 'Identified · run quarantined' : undefined} /><span className="text-xs text-[var(--muted)]">{d.reason}</span></span>,
                            d.rows ?? '—', d.businessId ? `${d.businessId} · ${d.periods.length > 1 ? `${d.periods[0]} to ${d.periods.at(-1)}` : d.periods[0] ?? ''} · ${d.currency}` : '—',
                            ...(technical ? [<code key="s" className="break-all text-xs" title={d.sha256}>{d.sha256.slice(0, 16)}…</code>] : []),
                        ])} />
                    </Panel>
                    <InterpretationPanel context={context} />
                </div>
            </details> : null}
            <p><a href="#results" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-4 print:hidden"><ArrowUp aria-hidden="true" size={16} />Back to the result</a></p>
        </div>
    </div>;
}

type Step = 1 | 2 | 3;
const STEPS: { n: Step; label: string; href: string }[] = [{ n: 1, label: 'Choose', href: '#choose' }, { n: 2, label: 'Process', href: '#process' }, { n: 3, label: 'See results', href: '#results' }];
/** Where the person is in the three steps; while processing, the second step shows how far it has got. A step links to its panel once that is on the page (`reach`). */
function Steps({ current, reach, progress }: { current: Step; reach: Step; progress: { done: number; total: number } | null }) {
    return <nav aria-label="Steps" className="mb-5">
        <ol className="card ruled grid-cols-3">{STEPS.map(({ n, label, href }) => {
            const done = n < current, here = n === current;
            const look = `flex h-full min-h-12 flex-col items-center gap-1.5 px-1.5 py-2.5 text-center text-sm transition-colors focus-visible:-outline-offset-4 sm:flex-row sm:gap-2.5 sm:px-3 sm:py-2 sm:text-left ${here ? 'bg-[var(--brand-soft)]' : n <= reach ? 'hover:bg-[var(--tone-part)]' : ''}`, inside = <>
                <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold ${done ? 'bg-[var(--good)] text-white' : here ? 'bg-[var(--brand-solid)] text-white' : 'bg-[var(--surface-sunken)] text-[var(--muted)]'}`}>{done ? <Check size={14} strokeWidth={3} /> : n}</span>
                <span className="min-w-0"><span className={`block truncate font-semibold ${here ? 'text-[var(--brand-ink)]' : done ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}>{label}</span>{here && progress ? <span className="block text-xs text-[var(--muted)] tabular-nums">{progress.done} of {progress.total}</span> : <span className="sr-only">{done ? ' (done)' : here ? ' (current)' : ''}</span>}</span>
            </>;
            return <li key={n} className="p-0!">{n <= reach ? <a href={href} aria-current={here ? 'step' : undefined} className={look}>{inside}</a> : <span aria-current={here ? 'step' : undefined} className={look}>{inside}</span>}</li>;
        })}</ol>
    </nav>;
}

/** The chosen documents are exactly the ones the current results came from: same names and the same bytes, in order. */
const sameBytes = (x: Uint8Array, y: Uint8Array) => x.byteLength === y.byteLength && x.every((v, i) => v === y[i]);
const sameDocuments = (a: DocumentInput[], b: DocumentInput[]) => a.length === b.length && a.every((d, i) => !!b[i] && d.name === b[i].name && sameBytes(d.bytes, b[i].bytes));
