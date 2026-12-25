'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, FileSearch, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { Panel } from '@/components/ui';
import type { DocumentInput, ProcessedDocument, ProcessingContext } from '@/lib/demo/pipeline';
import { setAside } from '@/lib/document-ingestion/set-aside';
import type { PageCoords } from '@/lib/interpretation/extract';
import type { CellBox, RowGeometry } from '@/lib/interpretation/positioned';
import { chip, money } from './shared';
import { Waiting } from '@/components/waiting';

/**
 * Side by side: the document as supplied (left) and what FinGence read from it (right). Each verified record points to
 * the line it came from; hovering either side highlights the other. Columns are coloured by the field read from them,
 * lines the AI model was shown are marked, and lines nothing was read from stay dim. Everything here is computed in
 * this browser from the processing's own reading: nothing is sent anywhere.
 */
const FIELD: Record<string, { label: string; color: string; fill: string }> = {
    date: { label: 'Date', color: 'bg-sky-100 text-sky-950', fill: 'rgba(14,165,233,0.28)' },
    description: { label: 'Description', color: 'bg-violet-100 text-violet-950', fill: 'rgba(139,92,246,0.24)' },
    amount: { label: 'Amount', color: 'bg-emerald-100 text-emerald-950', fill: 'rgba(16,185,129,0.30)' },
    reference: { label: 'Reference', color: 'bg-amber-100 text-amber-950', fill: 'rgba(245,158,11,0.28)' },
    counterparty: { label: 'Counterparty', color: 'bg-rose-100 text-rose-950', fill: 'rgba(244,63,94,0.22)' },
    recordId: { label: 'Record ID', color: 'bg-slate-200 text-slate-900', fill: 'rgba(100,116,139,0.25)' },
    balance: { label: 'Balance', color: 'bg-teal-100 text-teal-950', fill: 'rgba(20,184,166,0.22)' },
};
const MONEY = new Set(['amount', 'unsignedAmount', 'moneyIn', 'moneyOut', 'debit', 'credit', 'direction']);
const fieldKey = (f: string) => MONEY.has(f) ? 'amount' : FIELD[f] ? f : null;
const ROLE: Record<string, string> = { BANK_STATEMENT: 'Bank statement', GENERAL_LEDGER: 'General ledger', BANK_HISTORY: 'Bank history', MONTHLY_FIGURES: 'Monthly figures' };
type Row = { id: string; line: number; date: string; text: string; reference: string; signed: string };

/**
 * Brings a highlighted line or record into view inside its own pane only. The page itself never scrolls, so a
 * selection made by hovering cannot move other lines under a still pointer and start a hover-scroll loop.
 */
function reveal(el: HTMLElement | null, tries = 3) {
    const box = el?.closest<HTMLElement>('[data-scroll]');
    if (!el || !box) return;
    const e = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (!b.height) return;
    const outY = e.top < b.top || e.bottom > b.bottom, outX = e.left < b.left || e.right > b.right;
    if (outY) box.scrollTop += e.top - b.top - Math.max(0, (b.height - e.height) / 2);
    if (outX) box.scrollLeft += e.left - b.left - Math.max(0, (b.width - e.width) / 2);
    // Records not drawn yet hold an estimated height (.defer-row), so once the ones around this record are drawn at
    // their real height it may have moved: look again once a frame has been drawn (the browser decides which deferred
    // records to draw while rendering, after this frame's callbacks).
    if ((outY || outX) && tries > 1) requestAnimationFrame(() => requestAnimationFrame(() => reveal(el, tries - 1)));
}

async function hex(bytes: Uint8Array) {
    const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', copy.buffer))].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** The verified values of each record, from the same outputs every page reads. */
function recordRows(c: ProcessingContext, d: ProcessedDocument): Row[] {
    const o = c.outputs, lines = new Map(d.reading?.records.map(r => [r.id, r.line]) ?? []);
    const source = d.role === 'BANK_STATEMENT' ? o.bankRows : d.role === 'BANK_HISTORY' ? o.history.rows : [];
    const rows: Row[] = d.role === 'GENERAL_LEDGER'
        ? (o.ledger?.rows ?? []).map(r => ({ id: r.recordId, line: lines.get(r.recordId) ?? -1, date: r.date, text: r.description, reference: r.reference, signed: (Number(r.signedCents) / 100).toFixed(2) }))
        : source.map(r => ({ id: r.rowId, line: lines.get(r.rowId) ?? -1, date: r.date, text: r.counterparty ? `${r.description} · ${r.counterparty}` : r.description, reference: r.reference, signed: r.signedAmount }));
    return rows.filter(r => r.line >= 0);
}

export function DocumentEvidence({ context, inputs }: { context: ProcessingContext; inputs: DocumentInput[] }) {
    const docs = context.documents.filter(d => d.reading);
    const [index, setIndex] = useState(0), [active, setActive] = useState<number | null>(null);
    // On a phone the document and the records each get the full width, one at a time; a drawn page starts zoomed in.
    const [view, setView] = useState<'document' | 'records'>('document');
    const [zoom, setZoom] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches ? 2 : 1);
    const doc = docs[Math.min(index, docs.length - 1)];
    const [file, setFile] = useState<{ sha: string; input: DocumentInput } | null>(null);
    const fileSha = doc?.source?.kind === 'WORKSHEET' ? doc.source.workbookSha256 : doc?.source ? doc.source.fileSha256 : doc?.sha256;
    useEffect(() => {
        let live = true;
        void (async () => { for (const input of inputs) if (await hex(input.bytes) === fileSha) { if (live) setFile({ sha: fileSha!, input }); return; } })();
        return () => { live = false; };
    }, [inputs, fileSha]);
    const original = file?.sha === fileSha ? file.input : null;
    const rows = doc ? recordRows(context, doc) : [];
    // Selecting a line on the document scrolls the record list to it (and the reverse, in the document panes).
    useEffect(() => { if (active !== null && doc) reveal(document.getElementById(`rec-${doc.sha256.slice(0, 8)}-${active}`)); }, [active, doc]);
    if (!doc?.reading) return null;
    // Held-back lines (#191) were read but not accepted: they stay dim like lines nothing was read from, and are counted apart.
    // A reading counts the file's lines from 0; a held-back row's line counts them from 1.
    const heldLines = context.outputs.heldBack.filter(h => doc.role === (h.side === 'BANK' ? 'BANK_STATEMENT' : 'GENERAL_LEDGER')).map(h => h.line), held = new Set(heldLines.map(l => l - 1));
    const r = doc.reading, read = new Set(r.records.map(x => x.line).filter(l => !held.has(l))), ai = new Set(r.aiLines);
    const cellField = new Map(r.columns.map(c => [c.column, fieldKey(c.field)]));
    const disputes = new Set((doc.source?.kind === 'OCR' ? doc.source.disputes : []).map(x => `${x.line}:${x.column}`));
    const extracted = doc.source && doc.source.kind !== 'WORKSHEET' ? doc.source : null;
    const currency = context.scope?.currency ?? doc.currency ?? '';
    const shown = [...new Set(r.columns.map(c => fieldKey(c.field)).filter(Boolean))] as string[];
    const drawn = !!(extracted?.geometry && extracted.coords && original);

    const selected = active === null ? null : rows.find(x => x.line === active) ?? null;
    const pick = (line: number) => { setActive(line); setView('document'); };

    return <Panel id="document-evidence" title="What FinGence read" eyebrow="Document and reading, side by side">
        <div className="space-y-4 p-4 sm:p-5">
            <div role="tablist" aria-label="Documents" className="thin-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {docs.map((d, i) => <button key={d.sha256} type="button" role="tab" aria-selected={d === doc} className={`${chip(d === doc)} shrink-0`} onClick={() => { setIndex(i); setActive(null); }}><FileText aria-hidden="true" size={14} />{d.role ? ROLE[d.role] : 'Not identified'} · <span className="max-w-[11rem] truncate font-medium">{d.name}</span></button>)}
            </div>
            <p className="text-sm leading-relaxed text-[var(--muted-strong)]">
                {r.records.length ? <>FinGence read <strong>{read.size} records</strong> from {r.rows.length} lines of this document{r.aiLines.length ? <>; the AI model was shown <strong>{r.aiLines.length} lines</strong> (headings and samples) to propose the layout, and the code then read and checked every line</> : doc.interpretation?.reusedFrom ? <>, with the layout AI read in <span className="break-words">{doc.interpretation.reusedFrom}</span>; none of its lines were shown to the AI model, and the code checked every line</> : <>, by its exact column names (no AI)</>}.{heldLines.length ? <> <a href="#held-back" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">{heldLines.length === 1 ? `Line ${heldLines[0]} was` : `${heldLines.length} lines were`} held back</a> and {heldLines.length === 1 ? 'is' : 'are'} in no total.</> : null} Lines nothing was read from (headings, totals, page text) stay dim.</>
                    : doc.role === 'MONTHLY_FIGURES' && doc.decision === 'AUTO_ACCEPTED' ? <>These figures are compared with your cash on Analytics. They hold no bank or book records.</> : <>No records were taken from this document. {setAside(doc)?.why ?? doc.reason}</>}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Legend">
                {shown.map(f => <span key={f} className={`rounded-md px-1.5 py-0.5 font-medium ${FIELD[f].color}`}>{FIELD[f].label}</span>)}
                {r.aiLines.length ? <span className="rounded-md border border-dashed border-[var(--brand)] px-1.5 py-0.5 text-[var(--brand-ink)]">AI was shown this line</span> : null}
                {disputes.size ? <span className="rounded-md px-1.5 py-0.5 outline outline-2 -outline-offset-2 outline-red-500">Two OCR passes disagreed</span> : null}
            </div>
            <div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-sunken)] p-1 lg:hidden">
                {(['document', 'records'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-10 rounded-lg text-sm font-semibold transition-colors ${view === v ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'}`}>{v === 'document' ? 'Document' : `Records · ${rows.length}`}</button>)}
            </div>
            {rows.length ? <div aria-live="polite" className={`flex h-[3.25rem] min-w-0 items-center gap-3 rounded-xl border px-3 text-sm lg:hidden ${selected ? 'border-[var(--brand-line)] bg-[var(--brand-soft)]' : 'border-dashed border-[var(--border-strong)] text-[var(--muted)]'}`}>
                {selected ? <>
                    <span className="min-w-0 flex-1"><span className="block truncate text-xs text-[var(--muted)]">Selected · line {selected.line + 1} · {selected.id}</span><span className="block truncate font-medium">{selected.date} · {selected.text}</span></span>
                    <span className="shrink-0 font-semibold tabular-nums">{money(currency, selected.signed)}</span>
                </> : <span className="text-xs">Tap a highlighted line or a record to see it here.</span>}
            </div> : null}
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <section aria-label="Document as supplied" className={`defer-block max-sm:[contain-intrinsic-size:auto_none_auto_calc(52vh+2rem)]! min-w-0 overflow-hidden rounded-xl border border-[var(--border)] ${view === 'records' ? 'hidden lg:block' : ''}`}>
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5">
                        <h3 className="text-[12px] font-semibold text-[var(--muted)]">Document as supplied</h3>
                        {drawn ? <div role="group" aria-label="Zoom" className="flex items-center gap-1">
                            <button type="button" className={zoomButton} aria-label="Zoom out" disabled={zoom <= ZOOMS[0]} onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}><ZoomOut aria-hidden="true" size={15} /></button>
                            <button type="button" className={`${zoomButton} w-14 text-xs font-semibold`} aria-label="Fit page width" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
                            <button type="button" className={zoomButton} aria-label="Zoom in" disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}><ZoomIn aria-hidden="true" size={15} /></button>
                        </div> : null}
                    </div>
                    <div data-scroll className="thin-scrollbar max-h-[52vh] sm:max-h-[68vh] overflow-auto lg:max-h-[72vh]">
                        {drawn
                            ? <Pages input={original!} coords={extracted!.coords!} geometry={extracted!.geometry!} read={read} ai={ai} active={active} setActive={setActive} cellField={cellField} disputes={disputes} zoom={zoom} />
                            : <Grid rows={r.rows} read={read} ai={ai} active={active} setActive={setActive} cellField={cellField} disputes={disputes} />}
                    </div>
                    {extracted && !extracted.geometry ? <p className="border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">This processing kept no word positions; showing the lines as read.</p> : null}
                    {drawn ? <p className="border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)] lg:hidden">Drag to move around the page. Tap a highlighted line to see its record.</p> : null}
                </section>
                <section aria-label="What FinGence read" className={`defer-block max-sm:[contain-intrinsic-size:auto_none_auto_calc(52vh+2rem)]! min-w-0 overflow-hidden rounded-xl border border-[var(--border)] ${view === 'document' ? 'hidden lg:block' : ''}`}>
                    <h3 className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-[12px] font-semibold text-[var(--muted)]">Verified records</h3>
                    <ol data-scroll className="thin-scrollbar max-h-[52vh] sm:max-h-[68vh] divide-y divide-[var(--border)] overflow-auto text-sm lg:max-h-[72vh]">
                        {rows.map(x => <li key={x.id} id={`rec-${doc.sha256.slice(0, 8)}-${x.line}`} tabIndex={0} onMouseEnter={() => setActive(x.line)} onFocus={() => setActive(x.line)} onClick={() => pick(x.line)} onKeyDown={e => { if (e.key === 'Enter') pick(x.line); }}
                            className={`defer-row cursor-pointer px-3 py-2.5 transition-colors ${active === x.line ? 'bg-[var(--brand-soft)] shadow-[inset_3px_0_0_var(--brand)]' : 'hover:bg-[var(--surface-subtle)]'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${FIELD.date.color}`}>{x.date}</span>
                                <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${FIELD.amount.color}`}>{money(currency, x.signed)}</span>
                            </div>
                            <p className="mt-1 break-words leading-snug">{x.text}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--muted)]">{x.reference ? <span className={`rounded px-1 ${FIELD.reference.color}`}>{x.reference}</span> : null}<span className="break-all">{x.id}</span><span>· line {x.line + 1}</span></p>
                        </li>)}
                        {!rows.length ? <li className="px-3 py-3 text-[var(--muted)]">No verified records.</li> : null}
                    </ol>
                </section>
            </div>
        </div>
    </Panel>;
}

const ZOOMS = [1, 1.5, 2, 2.5, 3];
const zoomButton = 'grid size-8 place-items-center rounded-lg text-[var(--muted-strong)] hover:bg-[var(--surface)] disabled:opacity-40';

type Shared = { read: Set<number>; active: number | null; setActive: (line: number | null) => void; cellField: Map<number, string | null>; disputes: Set<string> };

/** A CSV, worksheet, or a PDF without positions: the table line by line, each read cell coloured by its field. */
function Grid({ rows, read, ai, active, setActive, cellField, disputes }: Shared & { rows: string[][]; ai: Set<number> }) {
    const ref = useRef<HTMLTableRowElement>(null);
    useEffect(() => { reveal(ref.current); }, [active]);
    return <table className="w-full text-xs"><tbody>
        {rows.map((cells, line) => {
            const used = read.has(line);
            return <tr key={line} ref={active === line ? ref : undefined} onMouseEnter={() => used && setActive(line)} onClick={() => used && setActive(line)}
                className={`border-b border-[var(--border)] align-top ${active === line ? 'bg-[var(--teal-soft)]' : ''} ${used ? '' : 'text-[var(--muted)] opacity-80'} ${ai.has(line) ? 'outline outline-1 -outline-offset-1 outline-dashed outline-indigo-400' : ''}`}>
                <td className="sticky left-0 w-9 select-none bg-[var(--surface-subtle)] px-1.5 py-1 text-right text-[11px] text-[var(--muted)]">{line + 1}</td>
                {cells.map((c, k) => { const f = used ? cellField.get(k) : null; return <td key={k} className={`whitespace-nowrap px-1.5 py-1 ${f ? FIELD[f].color : ''} ${disputes.has(`${line}:${k}`) ? 'outline outline-2 -outline-offset-2 outline-red-500' : ''}`}>{c}</td>; })}
            </tr>;
        })}
    </tbody></table>;
}

/** A PDF or image: each page drawn as supplied, with a box over every cell read, coloured by its field. */
function Pages({ input, coords, geometry, read, ai, active, setActive, cellField, disputes, zoom }: Shared & { input: DocumentInput; coords: PageCoords[]; geometry: RowGeometry[]; ai: Set<number>; zoom: number }) {
    const [pages, setPages] = useState<{ number: number; src: string; width: number; height: number }[] | null>(null), [failed, setFailed] = useState(false);
    useEffect(() => {
        let live = true;
        void (async () => {
            try {
                const isPdf = input.bytes[0] === 0x25 && input.bytes[1] === 0x50;
                if (!isPdf) {
                    const src = URL.createObjectURL(new Blob([input.bytes.slice()])), c = coords[0];
                    if (live && c?.coords === 'PIXELS') setPages([{ number: 1, src, width: c.width, height: c.height }]);
                    return;
                }
                const { readPdf } = await import('@/lib/interpretation/pdf');
                const pdf = await readPdf(input.bytes), out = [];
                try {
                    for (const p of pdf.pages) {
                        const scale = Math.min(2, 1100 / p.width), canvas = await pdf.render(p.number, scale);
                        if (!(canvas instanceof HTMLCanvasElement)) continue;
                        const c = coords.find(x => x.number === p.number);
                        // The box coordinates: PDF points times the reading's scale, or the stored scan's pixels (spanning the page).
                        const [w, h] = c?.coords === 'PIXELS' ? [c.width, c.height] : [p.width * (c?.scale ?? 1), p.height * (c?.scale ?? 1)];
                        out.push({ number: p.number, src: canvas.toDataURL('image/jpeg', 0.85), width: w, height: h });
                    }
                } finally { await pdf.close(); }
                if (live) setPages(out);
            } catch { if (live) setFailed(true); }
        })();
        return () => { live = false; };
    }, [input, coords]);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => { reveal(ref.current); }, [active, zoom]);
    if (failed) return <p className="p-3 text-sm text-[var(--muted)]">The document could not be drawn in this browser.</p>;
    if (!pages) return <Waiting what="Drawing the document" shape="page" className="p-3" />;
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    return <div className="space-y-3 bg-[var(--surface-sunken)] p-2 sm:p-3" style={{ width: `${zoom * 100}%` }}>
        {pages.map(p => <div key={p.number} className="relative mx-auto w-full bg-white shadow-md ring-1 ring-black/5">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL of the user's own page, drawn in this browser */}
            <img src={p.src} alt={`Page ${p.number} of ${input.name}`} className="block w-full" />
            {geometry.map((g, line) => {
                // A line the AI model was shown is outlined whether or not a record came from it (headings, samples).
                if (!g || g.page !== p.number || !ai.has(line)) return null;
                const all = g.cells.filter(Boolean) as [number, number, number, number][];
                if (!all.length) return null;
                const [x0, y0, x1, y1] = [Math.min(...all.map(b => b[0])), Math.min(...all.map(b => b[1])), Math.max(...all.map(b => b[2])), Math.max(...all.map(b => b[3]))];
                return <div key={`ai-${line}`} aria-hidden="true" className="pointer-events-none absolute rounded-sm border border-dashed border-[var(--brand)]"
                    style={{ left: pct(x0 - 5, p.width), top: pct(y0 - 4, p.height), width: pct(x1 - x0 + 10, p.width), height: pct(y1 - y0 + 8, p.height) }} />;
            })}
            {geometry.map((g, line) => {
                if (!g || g.page !== p.number) return null;
                const used = read.has(line), boxes = g.cells.map((b, k) => [b, k] as [CellBox, number]).filter(([b]) => b);
                if (!used && !boxes.some(([, k]) => disputes.has(`${line}:${k}`))) return null;
                return boxes.map(([b, k]) => {
                    const f = used ? cellField.get(k) : null, [x0, y0, x1, y1] = b!, on = active === line;
                    return <div key={`${line}:${k}`} ref={on && k === boxes[0][1] ? ref : undefined} onMouseEnter={() => used && setActive(line)} onClick={() => used && setActive(line)}
                        className={`absolute rounded-[2px] ${disputes.has(`${line}:${k}`) ? 'outline outline-2 outline-red-500' : ''} ${on ? 'ring-2 ring-[var(--teal)]' : ''}`}
                        style={{ left: pct(x0 - 2, p.width), top: pct(y0 - 2, p.height), width: pct(x1 - x0 + 4, p.width), height: pct(y1 - y0 + 4, p.height), background: f ? FIELD[f].fill : 'transparent', opacity: active === null || on ? 1 : 0.55 }} />;
                });
            })}
        </div>)}
    </div>;
}

/** The entry on the Documents page: shown once a processing has documents read as tables. */
export function DocumentEvidenceEntry({ context, inputs, defaultOpen = false }: { context: ProcessingContext; inputs: DocumentInput[]; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    if (!context.documents.some(d => d.reading)) return null;
    return open ? <DocumentEvidence context={context} inputs={inputs} />
        : <button type="button" onClick={() => setOpen(true)} className="group flex w-full items-center gap-4 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 text-left transition-colors hover:border-[var(--brand)] sm:p-5">
            <span className="brand-gradient grid size-11 shrink-0 place-items-center rounded-xl text-white"><FileSearch aria-hidden="true" size={20} /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold text-[var(--ink)]">Compare each document with what FinGence read</span><span className="block text-sm text-[var(--muted-strong)]">See every page as supplied next to the verified records, with each value it read highlighted.</span></span>
            <ArrowRight aria-hidden="true" size={18} className="shrink-0 text-[var(--brand)] transition-transform group-hover:translate-x-0.5" />
        </button>;
}
