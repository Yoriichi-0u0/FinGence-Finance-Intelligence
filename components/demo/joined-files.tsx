import { Check, CircleSlash } from 'lucide-react';
import { Fold } from '@/components/fold';
import { Panel } from '@/components/ui';
import { periodWords, type JoinedFiles, type NotJoined } from '@/lib/document-ingestion/join';

/** The files that were put together, what proves they belong together, and what could not be checked. */
export function JoinedFilesPanel({ joined }: { joined: JoinedFiles[] }) {
    const notes = joined.reduce((n, j) => n + j.notes.length, 0);
    return <Fold sign="papers" id="joined-files" title="Files joined into one period" about="Checked before joining" say={`${joined.map(j => `${j.files.length} ${j.side === 'BANK' ? 'bank statements' : 'ledgers'}`).join(' and ')}${notes ? `, ${notes} ${notes === 1 ? 'thing' : 'things'} not checked` : ''}`}>
        <div className="divide-y divide-[var(--border)]">{joined.map(j => <section key={j.side} className="px-4 py-4 text-sm sm:px-5">
            <h3 className="text-[15px] font-semibold">{j.files.length} {j.side === 'BANK' ? 'bank statements' : 'ledgers'} joined, {periodWords(j.months)}</h3>
            <ul className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {j.checks.map(k => <li key={k.id} className="flex gap-2"><Check aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[var(--good)]" /><span>{k.label}<span className="block text-note text-[var(--muted)]">{k.detail}</span></span></li>)}
            </ul>
            {j.notes.length ? <ul aria-label="Not checked" className="mt-3 space-y-1.5">{j.notes.map(n => <li key={n} className="flex gap-2 text-[var(--muted-strong)]"><CircleSlash aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[var(--muted)]" /><span>{n}</span></li>)}</ul> : null}
        </section>)}</div>
    </Fold>;
}

/** Why several files were not put together, and the one thing to do about it. Nothing was processed. */
export function NotJoinedPanel({ why }: { why: NotJoined }) {
    return <Panel need sign="aside" className="scroll-mt-20" id="results" title="The months were not joined" eyebrow="Nothing was guessed">
        <div className="space-y-1.5 px-4 py-4 text-sm leading-relaxed sm:px-5">
            <p className="break-words text-[15px] font-semibold">{why.why}</p>
            <p className="text-[var(--muted-strong)]">{why.next}</p>
            <p className="text-[var(--muted)]">No figures are shown, because a wrong join could hide money or count it twice.</p>
        </div>
    </Panel>;
}
