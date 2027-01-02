'use client';
import Link from 'next/link';
import { SquaresBand } from '@/components/drawn/bands';
import { weeksOf, type DayState } from '@/lib/drawn/mornings';
import { useId, type ReactNode } from 'react';
import { ChevronRight, FileText, Power } from 'lucide-react';
import { arriveAt } from '@/components/arrive';
import { Colleagues } from '@/components/comments/colleague';
import { Sign } from '@/components/signs';
import { button, primaryButton } from '@/components/demo/shared';
import { useFace, useFin, useFinOpen } from '@/components/fin/fin';
import { AssistantFace } from '@/components/fin/mascot';
import { FinOffer } from '@/components/fin/round';
import { useRound } from '@/components/fin/round-context';
import { Invite } from '@/components/notify/invite';
import { PageHeader, Panel } from '@/components/ui';
import { Waiting } from '@/components/waiting';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { useOpenRun } from '@/components/workspace/team-runs';
import { whoDid } from '@/lib/history/team';
import { COLLEAGUES_FROM } from '@/lib/inbox/colleagues';
import { COMPANY } from '@/lib/inbox/company';
import { byMorning, latest, morningWords, standing, type InboxView, type MorningView, type Thing } from '@/lib/workspace/inbox';
import { Mornings } from './calendar';
import { MorningLine, Things } from './things';
import { useInbox, type Change } from './use-inbox';

const newThings = (n: number) => `${n} new thing${n === 1 ? '' : 's'}`;
/** Under the headline, which counts what still stands: so what was said and is done by now is counted apart from it, never against it. */
export function newestWords(m: MorningView): string {
    const done = m.things.length - standing(m).length;
    return done && done < m.things.length ? `${done} ${done === 1 ? 'other needs' : 'others need'} nothing more${m.more ? `, and ${m.more} more in the period` : ''}.` : morningWords(m);
}

/** The company inbox: the papers that came in, and what Fin said about them each morning. */
export function InboxPage() {
    const { data, failed, busy, problem, change, reload } = useInbox(), { session, viewRole } = useWorkspace(), { open, busy: opening, problem: notOpened } = useOpenRun(), name = useFin()?.name ?? 'Fin';
    if (!data) return <><Header />{failed ? <Panel><div className="flex flex-wrap items-center justify-between gap-4 p-5"><p role="alert" className="text-[16px]">The inbox could not be loaded.</p><button type="button" className={button} onClick={() => void reload()}>Try again</button></div></Panel> : <Waiting what="Opening the inbox" shape="rows" count={4} />}</>;
    return <InboxShown data={data} name={name} admin={atLeast(viewRole ?? undefined, 'ADMIN')} paused={!!session?.fin?.paused} busy={busy} problem={problem ?? notOpened} opening={opening} onChange={c => void change(c).then(() => { if (c.action === 'TURN') arriveAt('/inbox'); })} onOpen={run => void open({ id: run, mine: false, by: null })} />;
}
const Header = ({ title = 'Inbox', description, actions, drawing }: { /** The mornings as squares. */ drawing?: ReactNode; /** What this morning came to, once that is known. */ title?: string; description?: ReactNode; actions?: ReactNode }) => <PageHeader eyebrow="Inbox" title={title} description={description ?? 'Papers that come in by themselves, looked at every morning before you start.'} actions={actions} drawing={drawing} />;
const asDay = (iso: string, how: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...how, timeZone: 'UTC' });
const longDay = (iso: string) => asDay(iso, { weekday: 'long', day: 'numeric', month: 'long' }), shortDay = (iso: string) => asDay(iso, { day: 'numeric', month: 'long' });
/** From the first to the last of them, newest first in the list: "15 to 19 January". */
const span = (list: MorningView[]) => { const a = list.at(-1)!.day, b = list[0].day; return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} to ${shortDay(b)}` : `${shortDay(a)} to ${shortDay(b)}`; };
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const link = 'inline-flex min-h-11 items-center underline underline-offset-4';

const SQUARE: Record<DayState, 'yes' | 'need' | 'quiet' | 'wrong' | 'none'> = { need: 'need', found: 'yes', quiet: 'quiet', failed: 'wrong', running: 'quiet', none: 'none' };
/** The page by itself, drawn from what the server said. */
export function InboxShown({ data, name, admin, paused, busy, problem, opening, onChange, onOpen }: { data: InboxView; name: string; admin: boolean; paused: boolean; busy: Change['action'] | null; problem: string | null; opening: string | null; onChange: (c: Change) => void; onOpen: (run: string) => void }) {
    const face = useFace(), panel = useFinOpen(), led = useRound()?.now, home = !panel.open, newestIs = useId(), earlierIs = useId(), { inbox } = data, { broke, running: atWork } = latest(data), running = atWork || busy === 'LOOK', { newest, failed, earlier } = byMorning(data);
    /** A week is a column and the newest stands on the right. */
    const { days, weeks } = weeksOf(data);
    const shown = { business: COMPANY.id, opening, busy: !!busy, onOpen, onUseful: (id: string, useful: boolean) => onChange({ action: 'USEFUL', id, useful }) };
    const turn = (on: boolean) => <button type="button" data-turn className={on ? primaryButton : button} disabled={!!busy || running} onClick={() => onChange({ action: 'TURN', on })}><Power aria-hidden="true" size={16} />{on ? 'Turn on the inbox' : 'Turn off the inbox'}</button>;
    return <div data-inbox={inbox ? 'ON' : 'OFF'}>
        <Header title={inbox && newest && standing(newest).length ? `${newThings(standing(newest).length)} ${newest.day === data.today ? 'this morning' : `in ${asDay(newest.day, { weekday: 'long' })}’s papers`}` : undefined} description={inbox ? `The bank statement and books of ${COMPANY.name}, a made-up company, come in by themselves.`
            : `It is off. Turned on, it receives the bank statement and the books of ${COMPANY.name}, a made-up company, every working day. Each morning ${name} says at most three things about them on Today.${admin ? '' : ' An Admin can turn it on.'}`} actions={!inbox && admin ? turn(true) : undefined} drawing={weeks.length > 1 ? <SquaresBand columns={weeks.length} squares={Array.from({ length: days }, (_, d) => weeks.toReversed().map(w => SQUARE[w[d]?.state ?? 'none'])).flat()} /> : undefined} />
        <div className="space-y-5 [&>.sr-only+*]:mt-0">
            <p role="status" className="sr-only">{newest ? `${name} has looked at the newest papers. ${standing(newest).length && standing(newest).length < newest.things.length ? `${newThings(standing(newest).length)}. ` : ''}${newestWords(newest)}` : ''}</p>
            {problem ? <p role="alert" className="text-[15px] font-medium text-[var(--warn-ink)]">{problem}</p> : null}
            <div className={earlier.length ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem] print:block' : ''}><div className="min-w-0 space-y-5">
            {!inbox && !data.mornings.length ? <section className="card flex items-center gap-5 rounded-3xl p-5 sm:p-7"><Sign name="papers" size={72} className="max-sm:size-14" /><h2 className="text-[20px] font-semibold leading-tight tracking-[-0.015em] sm:text-[24px]">Nothing comes in while it is off</h2></section> : null}
            {inbox && !newest ? <div><MorningLine busy={running} action={<button type="button" data-look className={primaryButton} disabled={!!busy || running} onClick={() => onChange({ action: 'LOOK' })}>Look now</button>}>
                {running ? `${name} is reading the papers. When something is new, that takes up to a minute.` : broke ? `${name} could not check the newest papers. You can ask again.` : paused ? `${name} is paused, so nothing is looked at by itself. You can still ask.` : `${name} has not looked at the newest papers yet.`}
            </MorningLine>{failed ? <Papers m={failed} name={name} /> : null}</div> : null}
            {newest ? <section aria-labelledby={newestIs} data-morning={newest.status} className="card rounded-3xl p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-2.5">{home ? <span data-fin-home={led ? undefined : ''} className={`shrink-0 ${led ? 'invisible' : ''}`}><AssistantFace size={56} mood={face} onBand /></span> : null}<div className="min-w-0 flex-1 basis-56"><h2 id={newestIs} className="text-[22px] font-bold leading-tight tracking-[-0.015em]">{newest.day === data.today ? `Today, ${longDay(newest.day)}` : longDay(newest.day)}</h2>
                <p className="mt-1 text-[16px] text-[var(--muted)]">{newestWords(newest)}</p></div><FinOffer keeps className={`shrink-0 ${home ? 'max-sm:ml-[70px]' : ''}`} /></div>
                {newest.things.length ? <Things morning={newest} {...shown} leads /> : null}
                <Papers m={newest} name={name} />
            </section> : null}
            </div>{earlier.length ? <section aria-labelledby={earlierIs} className="card rounded-3xl p-4 sm:p-6">
                <h2 id={earlierIs} className="mb-3 text-[22px] font-bold leading-tight tracking-[-0.015em]">Every morning</h2>
                <Mornings data={data} shown={newest}>{mornings => mornings.map(m => <div key={m.id} data-morning={m.status} className="mt-1"><p className="text-[15px] text-[var(--muted)]">{morningWords(m)}</p>{m.status === 'FOUND' && m.things.length ? <div className="mt-3"><Things morning={m} {...shown} heading="h4" /></div> : null}<Papers m={m} name={name} /></div>)}</Mornings>
                {/* Paper has no days to choose, so there every morning is a line. */}
                <ol className="hidden divide-y divide-[var(--border)] overflow-hidden rounded-2xl card print:block">{earlier.map(list => <Row key={list[0].id} list={list} name={name} shown={shown} />)}</ol>
            </section> : null}</div>
            {inbox && !data.mornings.length ? <p className="text-[16px] leading-relaxed text-[var(--muted)]">What {name} says each morning is kept here.</p> : null}
            {(inbox || data.mornings.length) && data.today >= COLLEAGUES_FROM ? <Colleagues /> : null}
            {inbox ? <Invite /> : null}
            <footer className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-[14px] leading-relaxed text-[var(--muted)]">
                <p className="max-w-[75ch]">{data.mornings.length ? `The last 31 mornings. ` : ''}<Link href="/fin" className="underline underline-offset-4 [overflow-wrap:anywhere]">What {name} did, and its cost</Link></p>
                {inbox && admin ? turn(false) : null}
            </footer>
        </div>
    </div>;
}

type Shown = Omit<Parameters<typeof Things>[0], 'morning' | 'heading' | 'beside'>;
/** One earlier morning, or several quiet ones, as a line: when, and what came of it. Everything else waits behind it. */
function Row({ list, name, shown }: { list: MorningView[]; name: string; shown: Shown }) {
    const m = list[0], many = list.length > 1, found = m.status === 'FOUND', over = (t: Thing) => t.settledOn ? 'settled' : t.notUseful ? 'put away' : null;
    const line = <span className={`${m.status === 'FAILED' ? 'text-[var(--warn-ink)] ' : ''}grid min-w-0 flex-1 gap-x-6 gap-y-0.5 sm:grid-cols-[14.5rem_minmax(0,1fr)]`}><span className="text-[15px] font-semibold leading-snug">{many ? span(list) : longDay(m.day)}</span>
        <span className="min-w-0 text-[15px] leading-snug [overflow-wrap:anywhere]">{many ? `Nothing new on ${list.length} mornings` : !found || !m.things.length ? morningWords(m)
            : m.things.map(t => <span key={t.id} className={`mt-1 block first:mt-0 ${over(t) ? 'text-[var(--muted)]' : 'font-medium'}`}>{t.content.title}{over(t) ? <span className="whitespace-nowrap"> · {over(t)}</span> : null}</span>)}</span></span>;
    const inside = found || many || m.papers.length > 0;
    return <li {...(many ? {} : { 'data-morning': m.status })}>{!inside ? <div className="flex px-4 py-3.5 sm:px-5">{line}</div>
        : <details data-fold=""><summary className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 hover:bg-[var(--surface-subtle)] focus-visible:-outline-offset-4 sm:px-5">{line}<ChevronRight aria-hidden="true" size={18} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform" /></summary>
            <div className="border-t border-[var(--border)] px-4 py-4 sm:px-5">{many ? <ol className="space-y-2">{list.map(q => <li key={q.id} data-morning={q.status}><p className="text-[15px]"><span className="font-semibold">{longDay(q.day)}.</span> {morningWords(q)}</p><Papers m={q} name={name} /></li>)}</ol>
                : <>{found ? <><p className="mb-3 text-[15px] text-[var(--muted)]">{morningWords(m)}</p><Things morning={m} {...shown} /></> : null}<Papers m={m} name={name} /></>}</div></details>}</li>;
}

function Papers({ m, name }: { m: MorningView; name: string }) {
    if (!m.papers.length) return null;
    const who = whoDid(m);
    return <details className="mt-1.5 text-[14px] text-[var(--muted)]"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron -ml-1 shrink-0 transition-transform" />{m.papers.length} {m.papers.length === 1 ? 'paper' : 'papers'}, {m.status === 'FAILED' ? 'tried' : 'read'} at {clock(m.at)}{m.byItself ? '' : `, when ${who === 'You' ? 'you' : who} asked ${name}`}</summary>
        <ul>{m.papers.map(p => <li key={p}><a href={`/api/workspace/inbox/paper?through=${m.through}&name=${encodeURIComponent(p)}`} download={p} className={`${link} gap-2`}><FileText aria-hidden="true" size={15} className="shrink-0" /><span className="min-w-0 break-all">{p}</span></a></li>)}</ul></details>;
}
