'use client';
import { useId, useState } from 'react';
import { Coins } from 'lucide-react';
import { Panel } from '@/components/ui';
import type { DocumentInput, ProcessedDocument, ProcessingContext } from '@/lib/demo/pipeline';
import { setAside } from '@/lib/document-ingestion/set-aside';
import { primaryButton } from './shared';

/** The currencies people here are most likely to mean come first; every other one follows by name. */
const NEAR = ['MYR', 'SGD', 'IDR', 'BND', 'USD'];
const NAMES = new Intl.DisplayNames(['en'], { type: 'currency' });
const REST = Intl.supportedValuesOf('currency').filter(c => !NEAR.includes(c)).sort((a, b) => NAMES.of(a)!.localeCompare(NAMES.of(b)!));
/** The uploaded file a document came from: a worksheet belongs to its workbook. */
const fileOf = (d: ProcessedDocument) => d.source?.kind === 'WORKSHEET' ? d.source.workbook : d.name;

/**
 * Each document that was set aside: why, what to do next, and, when the only thing missing is the currency, the question
 * itself. Nothing is preselected, because a guess is what the check exists to prevent.
 */
export function SetAsideDocuments({ context, inputs, busy, process }: { context: ProcessingContext; inputs: DocumentInput[]; busy: boolean; process: (inputs: DocumentInput[]) => void }) {
    const id = useId(), [given, setGiven] = useState<Record<string, string>>({});
    const list = context.documents.flatMap(d => { const s = setAside(d); return s ? [{ d, s }] : []; });
    if (!list.length) return null;
    const asked = [...new Set(list.filter(x => x.s.asks === 'CURRENCY').map(x => fileOf(x.d)))], ready = asked.length > 0 && asked.every(f => given[f]);
    return <Panel need sign="aside" className="scroll-mt-20" id="set-aside" title={list.length === 1 ? 'One document was set aside' : `${list.length} documents were set aside`} eyebrow="Nothing was guessed">
        <ul className="divide-y divide-[var(--border)]">{list.map(({ d, s }, i) => <li key={`${d.name}-${i}`} className="space-y-1.5 px-4 py-4 text-[15px] sm:px-6 sm:text-[16px]">
            <p className="break-all font-semibold">{d.name}</p>
            <p className="leading-relaxed">{s.why}</p>
            <p className="leading-relaxed text-[var(--muted-strong)]">{s.next}</p>
            {s.asks === 'CURRENCY' && list.findIndex(x => x.s.asks && fileOf(x.d) === fileOf(d)) === i ? <div className="pt-1.5">
                <label htmlFor={`${id}-${i}`} className="mb-1 block text-note font-semibold">Currency of {fileOf(d)}</label>
                <select id={`${id}-${i}`} value={given[fileOf(d)] ?? ''} disabled={busy} onChange={e => setGiven(g => ({ ...g, [fileOf(d)]: e.target.value }))} className="min-h-11 w-full max-w-sm rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]">
                    <option value="">Choose a currency</option>
                    <optgroup label="Most used here">{NEAR.map(c => <option key={c} value={c}>{NAMES.of(c)} ({c})</option>)}</optgroup>
                    <optgroup label="All others">{REST.map(c => <option key={c} value={c}>{NAMES.of(c)} ({c})</option>)}</optgroup>
                </select>
            </div> : null}
        </li>)}</ul>
        {asked.length ? <div className="border-t border-[var(--border)] px-4 py-4 sm:px-5">
            <button type="button" className={primaryButton} disabled={busy || !ready} onClick={() => process(inputs.map(x => given[x.name] ? { ...x, currency: given[x.name] } : x))}><Coins aria-hidden="true" size={16} />{asked.length === 1 ? 'Use this currency and process again' : 'Use these currencies and process again'}</button>
            <p className="mt-2 text-xs text-[var(--muted)]">FinGence records that the currency came from you. If the document mentions another one, it is set aside again.</p>
        </div> : null}
    </Panel>;
}
