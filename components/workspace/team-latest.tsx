'use client';
import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import { button, primaryButton } from '@/components/demo/shared';
import { Waiting } from '@/components/waiting';
import { teamWork } from '@/lib/history/team';
import { useWork, workWords } from './handling';
import { PieceRow, useOpenRun, useTeamRuns } from './team-runs';

const LATEST = 3;

/**
 * Today before a run is open: the last things the team worked on, to carry on from. `otherwise` is what the page shows
 * without sign-in, when nobody has processed anything, or when the list cannot be read.
 */
export function TeamLatest({ otherwise }: { otherwise: ReactNode }) {
    const { signedIn, data, error } = useTeamRuns(), { open, busy, problem } = useOpenRun(), handling = useWork();
    const work = useMemo(() => teamWork(data?.runs ?? []), [data]), pieces = work.businesses.flatMap(b => b.pieces).sort((a, b) => b.run.at.localeCompare(a.run.at)), gaps = work.businesses.filter(b => b.missing.length);
    if (!signedIn || (error && !data) || (data && !pieces.length)) return otherwise;
    if (!data) return <Waiting what="Looking at the team’s work" shape="rows" count={LATEST} />;
    return <section aria-labelledby="team-latest">
        <header className="wide-ground selvedge dyed mb-11 pb-8 [--ground:var(--place)]">
        <h1 id="team-latest" className="max-w-[18ch] text-balance text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] sm:max-w-none sm:text-[46px]">Carry on where the team left off</h1>
        <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-[var(--muted)]">Open a period to see what it found and what still needs a person, or start with new documents.</p>
        </header>
        {problem ? <p role="status" className="mb-5 rounded-xl bg-[var(--surface-subtle)] px-4 py-3 text-sm">{problem}</p> : null}
        <ol className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">{pieces.slice(0, LATEST).map(p => <PieceRow key={p.run.processingId} piece={p} business handled={workWords(handling, p.run.processingId)} busy={busy} onOpen={run => void open(run)} />)}</ol>
        {gaps.length ? <p className="mt-4 text-[15px] font-medium text-[var(--warn-ink)]">{gaps.map(b => `${b.name} (${b.currency}) has ${b.missing.length} ${b.missing.length === 1 ? 'month' : 'months'} missing.`).join(' ')} <Link href="/history" className="inline-flex min-h-11 items-center underline underline-offset-4">See which</Link></p> : null}
        <div className="mt-6 flex flex-wrap gap-2.5"><Link href="/data" className={primaryButton}>Process new documents</Link><Link href="/history" className={button}>See all the team’s work</Link></div>
    </section>;
}
