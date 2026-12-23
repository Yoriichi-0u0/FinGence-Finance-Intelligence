'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Check, FileDown, FileText, Trash2 } from 'lucide-react';
import { PageHeader, Panel } from '@/components/ui';
import { button, chip, primaryButton } from '@/components/demo/shared';
import { useDemoProcessing } from '@/components/demo/context';
import { alsoIn, joinableRanges } from '@/lib/history/join';
import { monthsOf, onlyMine, teamWork, whoDid, type BusinessWork, type Piece, type TeamRun } from '@/lib/history/team';
import { atLeast, useTechnicalDetail, useWorkspace } from './context';
import { useWork, workWords } from './handling';
import { JoinMonths } from './join-months';
import { monthName, periodLabel, PieceRow, useOpenRun, useTeamRuns, when, type Usage } from './team-runs';
import { Waiting } from '@/components/waiting';

const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
/** "February 2026", "February and March 2026", "May, June and July 2026": the year once when they share it. */
function listMonths(months: string[]) {
    const oneYear = new Set(months.map(m => m.slice(0, 4))).size === 1, names = months.map((m, i) => oneYear && i < months.length - 1 ? monthName(m, { month: 'long' }) : monthName(m));
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * History: what the whole team has processed, so nobody repeats a teammate's work. For each business it shows the year with
 * the months that are done and the ones missing between them, then one line for each period with who did it. Opening one
 * brings its results back into every page (recomputed from the saved documents, exactly as when it ran). Everyone opens
 * everything; a person deletes only their own, and an Admin anyone's.
 */
export function HistoryPage() {
    const workspace = useWorkspace(), demo = useDemoProcessing(), admin = atLeast(workspace.viewRole ?? undefined, 'ADMIN');
    const { data, error, reload } = useTeamRuns(), { open, busy, problem } = useOpenRun(), work = useWork();
    const [mine, setMine] = useState(false), [removing, setRemoving] = useState<string | null>(null), [confirm, setConfirm] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
    const all = useMemo(() => teamWork(data?.runs ?? []), [data]), own = (list: Piece[]) => mine ? onlyMine(list) : list;
    const businesses = all.businesses.map(b => ({ ...b, pieces: own(b.pieces), joinable: demo.serverJobs ? joinableRanges(b) : [] })).filter(b => b.pieces.length), setAside = own(all.setAside);

    async function remove(run: TeamRun) {
        setRemoving(run.id); setNotice(null);
        const res = await fetch(`/api/workspace/history/${run.id}`, { method: 'DELETE' }).catch(() => null);
        setRemoving(null); setConfirm(null);
        if (!res?.ok) { setNotice('The run could not be deleted. Please try again.'); return; }
        if (demo.savedRun?.id === run.id) demo.clear();
        setNotice('Deleted, with any document no other saved run uses.');
        await reload();
    }
    const details = (piece: Piece) => <Details piece={piece} admin={admin} busy={busy ?? removing} confirm={confirm} setConfirm={setConfirm} onRemove={run => void remove(run)} onReport={run => void open(run, '/reports?print=1')} />;
    const rows = (pieces: Piece[]) => pieces.map(p => <PieceRow key={p.run.processingId} piece={p} handled={workWords(work, p.run.processingId)} inside={alsoIn(p.run, data?.runs ?? [])} busy={busy} onOpen={run => void open(run)} details={details(p)} />);

    const said = problem ?? notice;
    return <>
        <PageHeader eyebrow="History" title="The team’s work" description="Everything the team has processed. Check here before you start, and open any period to carry on from it." actions={<Link href="/data" className={primaryButton}>Process documents</Link>} />
        {said ? <p role="status" className="mb-5 rounded-xl bg-[var(--surface-subtle)] px-4 py-3 text-sm">{said}</p> : null}
        {error && !data ? <Panel><p className="p-4 text-sm sm:p-5">{error}</p></Panel>
            : !data ? <Waiting what="Loading the team’s work" shape="rows" />
            : !data.runs.length ? <Panel><p className="p-5 text-[16px] text-[var(--muted)]">Nobody has processed anything yet. The first run appears here by itself, for everyone in {workspace.session?.organization.name ?? 'the team'}.</p></Panel>
            : <>
                <div role="group" aria-label="Whose work" className="mb-6 flex flex-wrap gap-2">
                    {([[false, 'Everyone'], [true, 'Only mine']] as const).map(([k, label]) => <button key={label} type="button" aria-pressed={mine === k} className={chip(mine === k)} onClick={() => setMine(k)}>{label}</button>)}
                </div>
                {businesses.length || setAside.length ? null : <Panel><p className="p-5 text-[16px] text-[var(--muted)]">You have not processed anything yet. Choose Everyone to see what the team has done.</p></Panel>}
                <div className="space-y-12">{businesses.map(b => <section key={b.key} aria-label={`${b.name}, ${b.currency}`}>
                    <div className="mb-4 flex flex-wrap items-baseline gap-x-3"><h2 className="text-[24px] font-bold leading-tight tracking-[-0.02em]">{b.name}</h2><p className="text-[15px] text-[var(--muted)]">{b.currency}</p></div>
                    <Year business={b} />
                    {b.joinable.map(s => <JoinMonths key={s.map(x => x.run.id).join()} stretch={s} className="mt-5" />)}
                    <ol className="mt-5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">{rows(b.pieces)}</ol>
                </section>)}</div>
                {setAside.length ? <details className="mt-12"><summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-[var(--muted)] hover:text-[var(--ink)]">{setAside.length} {setAside.length === 1 ? 'run' : 'runs'} set aside, with no figures</summary>
                    <ol className="mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">{rows(setAside)}</ol></details> : null}
                <Storage usage={data.usage} admin={admin} />
            </>}
    </>;
}

/** A year as twelve months on a thread: done, missing between two that are done, or not started. A done month leads to its line. */
function Year({ business: b }: { business: BusinessWork }) {
    const at = (ym: string) => b.pieces.find(p => monthsOf(p.run.period).includes(ym));
    return <div className="space-y-3">
        {b.years.map(y => <div key={y.year} className="grid grid-cols-[1fr] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[3rem_1fr]">
            <p className="text-[15px] font-semibold tabular-nums">{y.year}</p>
            <ol aria-label={`Months of ${y.year}`} className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">{y.months.map((state, i) => {
                const ym = `${y.year}-${String(i + 1).padStart(2, '0')}`, name = monthName(ym, { month: 'short' }), piece = state === 'done' ? at(ym) : undefined, box = 'flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[13px]';
                return <li key={ym}>{state === 'done'
                    ? piece ? <a href={`#work-${piece.run.processingId}`} className={`${box} bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)] hover:outline-2 hover:outline-[var(--brand)]`}><Check aria-hidden="true" size={18} strokeWidth={2.75} />{name}<span className="sr-only">, processed</span></a>
                        : <span className={`${box} bg-[var(--brand-soft)] text-[var(--brand-ink)]`}><Check aria-hidden="true" size={18} strokeWidth={2.75} />{name}<span className="sr-only">, processed by a teammate</span></span>
                    : state === 'missing' ? <span className={`${box} border-2 border-dashed border-[var(--warn)] font-semibold text-[var(--warn-ink)]`}>{name}<span className="sr-only">, missing</span></span>
                    : <span className={`${box} bg-[var(--surface-subtle)] text-[var(--muted)]`}>{name}<span className="sr-only">, not processed</span></span>}</li>;
            })}</ol>
        </div>)}
        {b.missing.length ? <p className="text-[15px] font-medium text-[var(--warn-ink)] sm:pl-16">{b.missing.length > 4 ? `${b.missing.length} months in between are missing.` : `${listMonths(b.missing)} ${b.missing.length === 1 ? 'is' : 'are'} missing.`}</p> : null}
    </div>;
}

/** What a person looks for only sometimes: the files, every time it was processed, the report and Delete. */
function Details({ piece, admin, busy, confirm, setConfirm, onRemove, onReport }: { piece: Piece; admin: boolean; busy: string | null; confirm: string | null; setConfirm: (id: string | null) => void; onRemove: (run: TeamRun) => void; onReport: (run: TeamRun) => void }) {
    const technical = useTechnicalDetail(), { run, copies } = piece, label = 'mb-2 text-[14px] font-semibold';
    return <div className="grid gap-x-10 gap-y-5 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
        <div className="min-w-0"><p className={label}>Documents</p>
            <ul className="space-y-1.5 text-[14px] text-[var(--muted)]">{run.documents.map((d, i) => <li key={i} className="flex min-w-0 items-center gap-2"><FileText aria-hidden="true" size={15} className="shrink-0" /><span className="min-w-0 break-all">{d.name}</span></li>)}</ul>
            {run.businessName ? <button type="button" className={`${button} mt-4`} disabled={!run.filesKept || !!busy} onClick={() => onReport(run)}><FileDown aria-hidden="true" size={16} />Download report</button> : null}
        </div>
        <div className="min-w-0"><p className={label}>{copies.length > 1 ? `Processed ${copies.length} times` : 'Processed once'}</p>
            <ul className="space-y-1 text-[14px] text-[var(--muted)]">{copies.map(c => <li key={c.id} className="flex min-h-9 flex-wrap items-center gap-x-3">
                <span className="min-w-0">{whoDid(c)}, {when(c.at)}</span>
                {c.mine || admin ? confirm === c.id ? <span className="flex items-center gap-1"><button type="button" className="min-h-11 rounded-lg px-2 font-semibold text-[var(--bad-ink)] hover:bg-[var(--bad-soft)]" disabled={!!busy} onClick={() => onRemove(c)}>Delete for everyone</button><button type="button" className="min-h-11 rounded-lg px-2 font-medium hover:bg-[var(--press)]" onClick={() => setConfirm(null)}>Keep</button></span>
                    : <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 font-medium hover:bg-[var(--press)] hover:text-[var(--ink)]" disabled={!!busy} onClick={() => setConfirm(c.id)} aria-label={`Delete the run of ${when(c.at)}`}><Trash2 aria-hidden="true" size={14} />Delete</button> : null}
            </li>)}</ul>
            {technical ? <p className="mt-3 text-[13px] text-[var(--muted)]">Processing ID <code className="break-all">{run.processingId}</code>{run.businessName ? `, ${periodLabel(run.period)}` : ''}</p> : null}
        </div>
    </div>;
}

/** Silent until it matters to the reader: an Admin can always see how full the storage is, everyone is told when it is nearly full. */
function Storage({ usage, admin }: { usage: Usage; admin: boolean }) {
    const share = usage.filesCap ? usage.filesBytes / usage.filesCap : 0, full = share >= 0.8;
    if (!admin && !full) return null;
    return <p className={`mt-12 border-t border-[var(--border)] pt-4 text-[14px] ${full ? 'font-medium text-[var(--warn-ink)]' : 'text-[var(--muted)]'}`}>
        Saved documents use {mb(usage.filesBytes)} of {mb(usage.filesCap)}, in {usage.runs} {usage.runs === 1 ? 'run' : 'runs'}.{full ? admin ? ' Delete old runs to make room. Once full, new runs keep their results but not their documents.' : ' Ask your Admin to make room.' : ''}</p>;
}
