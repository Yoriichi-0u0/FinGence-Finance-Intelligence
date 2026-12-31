'use client';
import { useState } from 'react';
import { CashLine } from '@/components/woven/cash-line';
import { button } from '@/components/demo/shared';
import { Sign } from '@/components/signs';
import { colour } from '@/components/woven/cloth';
import { Stitch } from '@/components/woven/stitch';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import type { ReadyReportContext } from '@/lib/reporting/management-report';
import type { Showcase } from '@/lib/showcase';
import { KIND, STITCH_KINDS } from '@/lib/woven/stitches';
import { byEntries } from '@/lib/woven/words';

const soft = 'text-[var(--muted)]', line = 'border-b border-[var(--border)] py-2.5 first:pt-0 last:border-0 last:pb-0', figure = 'shrink-0 text-right tabular-nums';
const press = `${button} min-h-12 px-5 text-base!`;

/** One stop on the way, a section of its own: what happens, and in the inset what it gave for this sample. The thread runs on to the next one. */
function Stop({ n, title, says, children }: { n: number; title: string; says: string; children: React.ReactNode }) {
    return <li className="card relative rounded-3xl px-4 py-5 sm:p-7">
        {n > 1 ? <span aria-hidden="true" className="absolute bottom-full left-[34px] h-3 w-[3px] sm:left-[46px]" style={{ background: colour((n - 2) % 6) }} /> : null}
        <div className="grid gap-x-10 gap-y-4 min-[820px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div><h3 className="flex items-start gap-3 text-balance text-[23px] font-bold leading-tight tracking-[-0.02em] sm:text-[26px]"><span aria-hidden="true" className="-my-0.5 grid size-9 shrink-0 place-items-center rounded-md text-[17px] tracking-normal text-[var(--on-thread)] sm:size-10" style={{ background: colour((n - 1) % 6) }}>{n}</span><span className="pt-0.5">{title}</span></h3><p className={`mt-2.5 max-w-[52ch] ${soft}`}>{says}</p></div>
            {children ? <div data-result="" className="min-w-0 self-start rounded-2xl bg-[var(--surface)] p-4 sm:p-5">{children}</div> : null}
        </div>
    </li>;
}
const Pairs = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl>{rows.map(([label, value]) => <div key={label} className={`flex items-baseline justify-between gap-6 ${line}`}><dt>{label}</dt><dd className={`${figure} font-semibold`}>{value}</dd></div>)}</dl>;

/**
 * The whole way from the files to the report, on the same sample and in the order the app does it. Until the run is in,
 * each stop says what it does and leaves its result empty. `meet` brings the two sheets of the cloth above together.
 */
export function Journey({ sample, context, meet }: { sample: Showcase | null; context: ProcessingContext | null; meet: () => void }) {
    const s = sample;
    return <ol className="mt-6 space-y-3 lg:mt-8">
        <Stop n={1} title="Choose your documents" says="A bank statement and a cash ledger are enough. Each can be one file, or one for every month as CSV or Excel. Add your bank history if you have it. Use CSV, Excel, PDF, a scan or a photo. You don’t label them: FinGence works out which is which.">
            {s ? <ul aria-label="The sample’s files">{s.files.map(f => <li key={f.name} className={`flex flex-wrap items-baseline justify-between gap-x-6 ${line}`}><span className="min-w-0 break-all text-[14px] sm:text-[15px]">{f.name}</span><span className="font-semibold">{f.as}</span></li>)}</ul> : null}
        </Stop>
        <Stop n={2} title="Every record is read and checked" says="Fixed rules read the layouts FinGence knows. For one it doesn’t, AI suggests what each column is, and code tests that on every row. You can see each reading beside its document, and how far to trust the result.">
            {s ? <Pairs rows={[['Bank records', s.read.bank], ['Entries in the books', s.read.books], ...(s.read.history ? [[`Bank history, ${s.read.months} months`, s.read.history] as [string, number]] : []), ['Checks passed', `${s.read.checks.passed} of ${s.read.checks.total}`], ...(s.read.confidence ? [['Confidence', s.read.confidence] as [string, string]] : [])]} /> : null}
        </Stop>
        <Stop n={3} title="The two sides are compared" says="Each payment and receipt is matched across both documents, and each difference gets a reason. Where the books need a correction, the entry is prepared for you to post.">
            {s ? <><ul aria-label="How the two sides compare">{STITCH_KINDS.filter(k => (k === 'agrees' ? s.both : k === 'dates' ? 0 : s.woven.counts[k])).map(k => <li key={k} className={`flex items-center gap-3 ${line}`}><Stitch kind={k} size={26} /><span className="min-w-0 flex-1">{k === 'agrees' ? `On both sides${s.woven.counts.dates ? `, ${s.woven.counts.dates} of them on different dates` : ''}` : `${KIND[k].title}${k === 'drafted' ? byEntries(s.woven) : ''}`}</span><span className={`${figure} font-semibold`}>{k === 'agrees' ? s.both : s.woven.counts[k]}</span></li>)}</ul>
                <button type="button" onClick={meet} className={`mt-5 ${press}`}>See it in the cloth</button></> : null}
        </Stop>
        <Stop n={4} title="Unusual payments are looked into" says="An odd payment is looked up in your books, and compared with what the same payee was paid before. An invoice paid twice is found even when it was booked twice. A mark is a reason to look, never a finding of fraud.">
            {s ? <><p className="mb-3 text-xl font-bold leading-snug">{s.unusual.total} looked unusual. The books settle {s.unusual.explained === s.unusual.total ? 'all of them' : s.unusual.explained}.{s.unusual.total - s.unusual.explained === 1 ? ' One needs a person to check it.' : s.unusual.total > s.unusual.explained ? ` ${s.unusual.total - s.unusual.explained} need a person to check them.` : ''}</p>
                <ul aria-label="Payments that looked unusual">{s.unusual.items.map(a => <li key={a.id} className={`grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-baseline gap-3 ${a.explained ? line : '-mx-2 my-1 rounded-xl border-2 border-[var(--need-edge)] bg-[var(--need)] px-2 py-2 text-[var(--on-need)]'}`}><span className={`text-[15px] ${a.explained ? soft : ''}`}>{a.day}</span><span>{a.who}{a.explained ? null : <b className="flex items-center gap-1.5 text-[15px] font-semibold"><Sign name="unknown" size={20} />Needs a person</b>}</span><span className={figure}>{a.amount}</span></li>)}</ul></> : null}
        </Stop>
        <Stop n={5} title="See where the money went" says="Payments and receipts are grouped by the categories your own books use, never by an AI’s guess. You also get a cash flow statement and what changed most since the period before.">
            {s ? <ul aria-label="Payments by category">{s.spending.map(x => <li key={x.name} className="py-2 first:pt-0 last:pb-0"><span className="flex items-baseline justify-between gap-6"><span>{x.name}</span><span className={figure}>{x.amount}</span></span><span aria-hidden="true" className="mt-1.5 block h-2 rounded-md" style={{ width: `${Math.max(2, x.share)}%`, background: colour(x.thread) }} /></li>)}</ul> : null}
        </Stop>
        <Stop n={6} title="Plan the months ahead" says="With a year of bank history, FinGence plans the next six months. It tests the plan on months that already happened, and shows how far off it was.">
            {s?.plan ? <><p className="mb-4 text-xl font-bold">{s.plan.month}: {s.plan.net}{s.plan.range ? <span className={`font-normal ${soft}`}>, give or take {s.plan.range}</span> : null}</p><CashLine line={s.plan.line} /></> : null}
        </Stop>
        <Stop n={7} title="Ask about the figures" says="Ask in plain words. If the documents can’t answer, FinGence says so. These answers come from fixed rules. With an account, an AI assistant can word them, and code still fills in every figure.">
            {s?.answers.length ? <Questions answers={s.answers} /> : null}
        </Stop>
        <Stop n={8} title="Take away the report" says="The month ends as a report, with the reconciliation, the reasons and the prepared entries. Every figure leads back to the record it came from. FinGence never posts to your accounting system.">
            <Report report={s?.report ?? null} context={s ? context : null} />
        </Stop>
    </ol>;
}

function Questions({ answers }: { answers: Showcase['answers'] }) {
    const [at, setAt] = useState(0), now = answers[at];
    return <>
        <div role="group" aria-label="Questions to try" className="flex flex-wrap gap-2">{answers.map((a, i) => <button key={a.question} type="button" aria-pressed={i === at} onClick={() => setAt(i)}
            className={`min-h-11 rounded-md border px-4 py-2 text-left text-[15px] font-medium ${i === at ? 'border-transparent bg-[var(--ink)] text-[var(--tone-section)]' : 'border-[var(--border-strong)] bg-[var(--press)] hover:bg-[var(--press-hover)]'}`}>{a.question}</button>)}</div>
        <div aria-live="polite" className="mt-4 min-h-[9rem]"><p className="text-xl font-bold leading-snug">{now.headline}</p><p className={`mt-2 ${soft}`}>{now.detail}</p></div>
    </>;
}

/** The short report on paper, and the app's own PDF of this run, made in the visitor's browser. */
function Report({ report, context }: { report: Showcase['report'] | null; context: ProcessingContext | null }) {
    const [state, setState] = useState<'ready' | 'making' | 'failed'>('ready');
    async function download() {
        setState('making');
        try {
            const [{ createManagementReport }, { renderManagementReportPdf }, { forVisitor }] = await Promise.all([import('@/lib/reporting/management-report'), import('@/lib/reporting/management-report-pdf'), import('@/lib/showcase')]);
            const bytes = await renderManagementReportPdf(createManagementReport(forVisitor(context!) as ReadyReportContext)), url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' })), a = document.createElement('a');
            a.href = url; a.download = 'fingence-sample-report.pdf'; document.body.append(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000); setState('ready');
        } catch { setState('failed'); }
    }
    return <>
        {/* Paper is white in both themes. */}
        <div className="border border-[#c7c5d0] bg-white p-4 text-[#1b1b21] sm:p-7">
            <p className="text-xl font-bold">Cash report{report ? `, ${report.month}` : ''}</p>
            <p className="mb-3 text-[15px] text-[#46464f]">A made-up business{report ? `. Amounts in ${report.currency}` : ''}.</p>
            <dl className="tabular-nums">{([['Money in', report?.moneyIn], ['Money out', report?.moneyOut], ['Net movement at the bank', report?.bank], ['Net movement in the books', report?.books], ['Difference', report?.difference]] as const).map(([label, value], i) =>
                <div key={label} className={`flex justify-between gap-6 py-2.5 ${i ? 'border-t border-[#d8d6df]' : ''} ${i === 2 ? 'font-bold' : ''}`}><dt>{label}</dt><dd>{value?.replace('-', '−') ?? '\u00a0'}</dd></div>)}</dl>
        </div>
        <button type="button" onClick={() => void download()} disabled={!context || state === 'making'} className={`mt-5 ${press}`}>{state === 'making' ? 'Making the PDF…' : 'Download the sample report (PDF)'}</button>
        {state === 'failed' ? <p role="alert" className="mt-3 text-[15px] text-[var(--bad-ink)]">The PDF could not be made in this browser. Reload the page to try again.</p> : null}
    </>;
}
