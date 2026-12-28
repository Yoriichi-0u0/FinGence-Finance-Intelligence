'use client';
import { useMemo } from 'react';
import { periodLabel } from '@/components/demo/shared';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { filesOf, type File, type Flow } from '@/lib/drawn/flows';

const NAME: Record<File['role'], [string, string]> = { BANK: ['Bank statement', 'bank statements'], BOOKS: ['General ledger', 'general ledgers'], HISTORY: ['Bank history', 'bank histories'] };
const long = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A bar's height: the square root, as in the cloth, so a small day beside payday can still be seen. */
const tall = (cents: number, most: number) => cents ? Math.max(1.5, Math.sqrt(cents / most) * 28) : 0;

/** Money in above the line and money out below it, one bar for each day or month of the file. */
function Bars({ flow }: { flow: Flow }) {
    const w = 100 / flow.steps.length;
    return <svg aria-hidden="true" width="100%" height="60" viewBox="0 0 100 60" preserveAspectRatio="none" className="mt-2.5 block overflow-visible">
        <line x1="0" x2="100" y1="30" y2="30" stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {flow.steps.map((s, i) => <g key={s.at}>{s.in ? <rect x={i * w + w * 0.15} width={w * 0.7} y={30 - tall(s.in, flow.most)} height={tall(s.in, flow.most)} fill="var(--chart-in)" /> : null}{s.out ? <rect x={i * w + w * 0.15} width={w * 0.7} y="30" height={tall(s.out, flow.most)} fill="var(--chart-out)" /> : null}</g>)}
    </svg>;
}

/**
 * What was handed in, drawn as what it holds, and a thread from each into the result under it: bank and books that agree look alike, and one that
 * is missing something shows it. Files of one kind are one sheet, so thirty files are three sheets too.
 */
export function FilesDrawn({ context }: { context: ProcessingContext }) {
    const files = useMemo(() => filesOf(context), [context]), n = files.length;
    if (!n) return null;
    return <figure className="m-0 print:mb-3 print:break-inside-avoid">
        <ul className="grid gap-2 sm:gap-4" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>{files.map(({ role, files: many, flow }) => <li key={role} data-sheet={role} className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
            <p className="text-[13px] leading-tight text-[var(--muted)] sm:text-[14px]">{many > 1 ? `${many} ${NAME[role][1]}` : NAME[role][0]}</p>
            <p className="mt-0.5 leading-tight"><b className="text-[20px] font-bold tracking-[-0.02em] tabular-nums sm:text-[24px]">{flow.records}</b> <span className="text-[13px] text-[var(--muted)] sm:text-[14px]">{flow.records === 1 ? 'record' : 'records'}</span></p>
            <Bars flow={flow} />
            <p className="mt-2 text-pretty text-[12px] text-[var(--muted)] sm:text-[13px]"><span className="sr-only">From {long(flow.from)} to {long(flow.to)}. The drawing shows money in and money out by {flow.by}.</span><span aria-hidden="true">{periodLabel(flow.from.slice(0, 7) === flow.to.slice(0, 7) ? flow.from.slice(0, 7) : `${flow.from.slice(0, 7)}/${flow.to.slice(0, 7)}`)}</span></p>
        </li>)}</ul>
        <svg aria-hidden="true" width="100%" height="44" viewBox="0 0 100 44" preserveAspectRatio="none" fill="none" strokeWidth="2.5" className="thread-in block print:hidden">{files.map(({ role }, i) => { const x = (i + 0.5) * 100 / n, to = 50 + (i - (n - 1) / 2) * 1.6; return <path key={role} d={`M${x} 0C${x} 28 ${to} 16 ${to} 44`} vectorEffect="non-scaling-stroke" stroke={`var(--thread-${[1, 5, 6][i]})`} />; })}</svg>
        <figcaption className="sr-only">These files were read, checked and compared. The result follows.</figcaption>
    </figure>;
}
