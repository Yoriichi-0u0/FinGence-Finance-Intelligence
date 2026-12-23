'use client';
import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import { button, primaryButton } from '@/components/demo/shared';
import { Waiting } from '@/components/waiting';
import { teamWork } from '@/lib/history/team';
import { useWork, workWords } from './handling';
import { useOpenRun, useTeamRuns } from './team-runs';
import { TeamWorkView, useTeamView } from './team-work';

/**
 * Today before a run is open: what the team worked on, to carry on from, as tiles, a list or a calendar. `otherwise` is what
 * the page shows without sign-in, when nobody has processed anything, or when the list cannot be read.
 */
export function TeamLatest({ otherwise }: { otherwise: ReactNode }) {
    const { signedIn, data, error } = useTeamRuns(), { open, busy, problem } = useOpenRun(), handling = useWork(), [view, setView] = useTeamView();
    const { businesses } = useMemo(() => teamWork(data?.runs ?? []), [data]), gaps = businesses.filter(b => b.missing.length);
    if (!signedIn || (error && !data) || (data && !businesses.length)) return otherwise;
    if (!data) return <Waiting what="Looking at the team’s work" shape="cards" />;
    return <section aria-labelledby="team-latest">
        <header className="wide-ground selvedge dyed mb-11 flex flex-wrap items-end justify-between gap-x-10 gap-y-6 pb-8 [--ground:var(--place)]">
            <div>
                <h1 id="team-latest" className="max-w-[18ch] text-balance text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] sm:max-w-none sm:text-[46px]">Carry on where the team left off</h1>
                <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-[var(--muted)]">Open a period to see what it found and what still needs a person, or start with new documents.</p>
            </div>
            <div className="flex flex-wrap gap-2.5"><Link href="/data" className={primaryButton}>Process new documents</Link><Link href="/history" className={button}>See all the team’s work</Link></div>
        </header>
        {problem ? <p role="status" className="mb-5 rounded-xl bg-[var(--surface-subtle)] px-4 py-3 text-sm">{problem}</p> : null}
        <TeamWorkView businesses={businesses} view={view} onView={setView} handled={id => workWords(handling, id)} busy={busy} onOpen={run => void open(run)} />
        {gaps.length ? <p className="mt-5 text-[15px] font-medium text-[var(--warn-ink)]">{gaps.map(b => `${b.name} (${b.currency}) has ${b.missing.length} ${b.missing.length === 1 ? 'month' : 'months'} missing.`).join(' ')} <Link href="/history" className="inline-flex min-h-11 items-center underline underline-offset-4">See which</Link></p> : null}
    </section>;
}
