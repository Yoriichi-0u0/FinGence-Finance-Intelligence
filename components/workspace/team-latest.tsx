'use client';
import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import { arriveAt } from '@/components/arrive';
import { LatestComments } from '@/components/comments/latest';
import { button, primaryButton } from '@/components/demo/shared';
import { useFin } from '@/components/fin/fin';
import { FinOffer } from '@/components/fin/round';
import { MorningLine, Things } from '@/components/inbox/things';
import { useInbox } from '@/components/inbox/use-inbox';
import { Waiting } from '@/components/waiting';
import { teamWork } from '@/lib/history/team';
import { latest, openWords, standing, type InboxView } from '@/lib/workspace/inbox';
import { useWork, workWords } from './handling';
import { useOpenRun, useTeamRuns } from './team-runs';
import { TeamWork } from './team-work';

const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
/**
 * What the morning check has to say on Today: the things in the newest papers that still stand, or one line. Null while nobody has turned the
 * inbox on. `waiting`: nobody has looked at the newest papers, or that did not work out. `line`: said under the headline when nothing is new.
 */
export function morningOf(v: InboxView | null, name: string): { new: number; more: number; waiting: boolean; title: string; line: string } | null {
    if (!v?.inbox) return null;
    const { now, broke, running } = latest(v), n = now?.status === 'FOUND' ? standing(now).length : 0, rest = now?.stillOpen ? ` ${openWords(now.stillOpen)}` : '';
    return {
        new: n, more: now?.more ?? 0, waiting: !now && !running, title: `${n} new thing${n === 1 ? '' : 's'} ${now?.day === v.today ? 'this morning' : `in ${weekday(v.due)}’s papers`}`,
        line: running ? `${name} is reading the newest papers.` : broke ? `${name} could not check the newest papers.` : !now ? `New papers came in. ${name} has not looked at them yet.` : `${name} looked at the newest papers: nothing ${now.status === 'FOUND' ? 'left to look at' : 'new'}.${rest}`,
    };
}

/**
 * Today before a run is open: what Fin found in this morning's papers, then what the team worked on, to carry on from, as tiles, a list or a
 * calendar. `otherwise` is what the page shows without sign-in, when nobody has processed anything, or when the list cannot be read.
 */
export function TeamLatest({ otherwise }: { otherwise: ReactNode }) {
    const { signedIn, data, error } = useTeamRuns(), { open, busy, problem } = useOpenRun(), handling = useWork(), mail = useInbox(), name = useFin()?.name ?? 'Fin', morning = morningOf(mail.data, name), found = morning?.new ? latest(mail.data!).now : null;
    const { businesses } = useMemo(() => teamWork(data?.runs ?? []), [data]), gaps = businesses.filter(b => b.missing.length);
    if (!signedIn || (error && !data) || (data && !businesses.length && !morning)) return otherwise;
    if (!data) return <Waiting what="Looking at the team’s work" shape="cards" />;
    const ways = <><Link href="/data" className={found || morning?.waiting ? button : primaryButton}>Process new documents</Link><Link href="/history" className={button}>See all the team’s work</Link></>;
    const inbox = <Link href="/inbox" className="inline-flex min-h-11 items-center text-[15px] font-semibold underline underline-offset-4 print:hidden">Open the inbox</Link>;
    return <section aria-labelledby="team-latest">
        <header className="wide-ground selvedge dyed mb-11 flex flex-wrap items-end justify-between gap-x-10 gap-y-6 pb-8 [--ground:var(--place)]">
            <div>
                <h1 id="team-latest" className="max-w-[18ch] text-balance text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] sm:max-w-none sm:text-[46px]">{found ? morning!.title : businesses.length ? 'Carry on where the team left off' : 'Start with your documents'}</h1>
                <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-[var(--muted)]">{found ? `${name} looked at the papers that came in. Every figure is checked by FinGence.` : businesses.length ? 'Open a period to see what it found and what still needs a person, or start with new documents.' : 'Nothing has been processed yet. Process a bank statement and a general ledger, and every page shows the checked results.'}</p>
            </div>
            {found ? null : <div className="flex flex-wrap gap-2.5">{ways}</div>}
        </header>
        <p role="status" className="sr-only">{found ? morning!.title : ''}</p>
        {problem ?? mail.problem ? <p role="status" className="mb-5 rounded-xl bg-[var(--surface-subtle)] px-4 py-3 text-sm">{problem ?? mail.problem}</p> : null}
        {morning && !found ? <div className="mb-10"><MorningLine busy={mail.busy === 'LOOK' || !!latest(mail.data!).running} action={morning.waiting ? <button type="button" className={primaryButton} disabled={!!mail.busy} onClick={() => void mail.change({ action: 'LOOK' })}>Look now</button> : inbox}>
            {mail.busy === 'LOOK' ? `${name} is reading the newest papers. When something is new, that takes up to a minute.` : morning.line}</MorningLine></div> : null}
        {found ? <div className="mb-14">
            <Things business={mail.data!.inbox!.company} morning={{ ...found, things: standing(found) }} heading="h2" leads opening={busy} busy={!!mail.busy} onOpen={run => void open({ id: run, mine: false, by: null })} onUseful={(id, useful) => { const last = morning!.new === 1; void mail.change({ action: 'USEFUL', id, useful }).then(() => { if (last) arriveAt('/'); }); }}
                beside={<>{morning!.more ? <p className="text-[15px] text-[var(--muted)]">There {morning!.more === 1 ? 'is' : 'are'} {morning!.more} more in the period.</p> : null}{inbox}<FinOffer /></>} />
            <LatestComments className="mt-12" />
            <div className="mt-12 flex flex-wrap items-center justify-between gap-x-8 gap-y-4"><h2 className="text-[26px] font-bold leading-tight tracking-[-0.02em]">{businesses.length ? 'Carry on where the team left off' : 'Start with your documents'}</h2><div className="flex flex-wrap gap-2.5">{ways}</div></div>
        </div> : <LatestComments className="mb-10" />}
        {businesses.length ? <TeamWork businesses={businesses} handled={id => workWords(handling, id)} busy={busy} onOpen={run => void open(run)} /> : null}
        {gaps.length ? <p className="mt-5 text-[15px] font-medium text-[var(--warn-ink)]">{gaps.map(b => `${b.name} (${b.currency}) has ${b.missing.length} ${b.missing.length === 1 ? 'month' : 'months'} missing.`).join(' ')} <Link href="/history" className="inline-flex min-h-11 items-center underline underline-offset-4">See which</Link></p> : null}
    </section>;
}
