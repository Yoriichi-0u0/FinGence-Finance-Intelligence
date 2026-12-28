'use client';
import Link from 'next/link';
import { useId } from 'react';
import { FileText, LoaderCircle, Power, Sunrise } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import { useFin } from '@/components/fin/fin';
import { PageHeader, Panel } from '@/components/ui';
import { Waiting } from '@/components/waiting';
import { atLeast, useWorkspace } from '@/components/workspace/context';
import { useOpenRun } from '@/components/workspace/team-runs';
import { whoDid } from '@/lib/history/team';
import { COMPANY } from '@/lib/inbox/company';
import { latest, morningWords, type InboxView, type MorningView } from '@/lib/workspace/inbox';
import { Things } from './things';
import { useInbox, type Change } from './use-inbox';

/** The company inbox: the papers that came in, and what Fin said about them each morning. */
export function InboxPage() {
    const { data, failed, busy, problem, change, reload } = useInbox(), { session, viewRole } = useWorkspace(), { open, busy: opening, problem: notOpened } = useOpenRun(), name = useFin()?.name ?? 'Fin';
    if (!data) return <><Header />{failed ? <Panel><div className="flex flex-wrap items-center justify-between gap-4 p-5"><p role="alert" className="text-[16px]">The inbox could not be loaded.</p><button type="button" className={button} onClick={() => void reload()}>Try again</button></div></Panel> : <Waiting what="Opening the inbox" shape="rows" count={4} />}</>;
    return <InboxShown data={data} name={name} admin={atLeast(viewRole ?? undefined, 'ADMIN')} paused={!!session?.fin?.paused} busy={busy} problem={problem ?? notOpened} opening={opening} onChange={c => void change(c)} onOpen={run => void open({ id: run, mine: false, by: null })} />;
}
const Header = () => <PageHeader eyebrow="Every working day" title="Inbox" description="Papers that come in by themselves, looked at every morning before you start." />;
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]';

/** The page by itself, drawn from what the server said. */
export function InboxShown({ data, name, admin, paused, busy, problem, opening, onChange, onOpen }: { data: InboxView; name: string; admin: boolean; paused: boolean; busy: Change['action'] | null; problem: string | null; opening: string | null; onChange: (c: Change) => void; onOpen: (run: string) => void }) {
    const heading = useId(), { inbox } = data, { now, broke, running: atWork } = latest(data), running = atWork || busy === 'LOOK';
    return <>
        <Header />
        <section aria-labelledby={heading} data-inbox={inbox ? 'ON' : 'OFF'} className="rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)] p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
                <div className="min-w-0 flex-1 basis-72">
                    <h2 id={heading} className="text-[20px] font-bold tracking-[-0.01em]">{inbox ? COMPANY.name : 'The inbox is off'}</h2>
                    <p role="status" className={`mt-1.5 max-w-[62ch] ${quiet}`}>{running ? `${name} is reading the papers. When something is new, that takes up to a minute.`
                        : !inbox ? `Turned on, it receives the bank statement and the books of ${COMPANY.name}, a made-up company, every working day. ${name} looks at them each morning and says at most three things on Today.${admin ? '' : ' An Admin can turn it on.'}`
                        : `A made-up company: its bank statement and books come in every working day. ${now ? `${name} has looked at the newest papers.` : broke ? `${name} could not check the newest papers. You can ask again.` : paused ? `${name} is paused, so nothing is looked at by itself. You can still ask.` : `${name} has not looked at the newest papers yet.`}`}</p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                    {inbox && !now ? <button type="button" data-look className={primaryButton} disabled={!!busy || running} onClick={() => onChange({ action: 'LOOK' })}>{running ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : <Sunrise aria-hidden="true" size={16} />}Look now</button> : null}
                    {admin ? <button type="button" data-turn className={inbox ? button : primaryButton} disabled={!!busy || running} onClick={() => onChange({ action: 'TURN', on: !inbox })}><Power aria-hidden="true" size={16} />{inbox ? 'Turn off' : 'Turn on the inbox'}</button> : null}
                </div>
            </div>
            {problem ? <p role="alert" className="mt-3 text-[15px] font-medium text-[var(--warn-ink)]">{problem}</p> : null}
        </section>
        {data.mornings.length ? <ol className="mt-8 space-y-8">{data.mornings.filter(m => m.status !== 'RUNNING').map(m => <Morning key={m.id} m={m} name={name} today={data.today} opening={opening} busy={!!busy} onOpen={onOpen} onChange={onChange} />)}</ol>
            : inbox ? <p className={`mt-6 ${quiet}`}>What {name} says each morning is kept here.</p> : null}
        {data.mornings.length ? <p className="mt-8 max-w-[75ch] text-[14px] leading-relaxed text-[var(--muted)]">The last 31 mornings. {name} says nothing twice. Every figure is worked out and checked by FinGence. <Link href="/fin" className="underline underline-offset-4">What {name} did, and its cost</Link></p> : null}
    </>;
}

function Morning({ m, name, today, opening, busy, onOpen, onChange }: { m: MorningView; name: string; today: string; opening: string | null; busy: boolean; onOpen: (run: string) => void; onChange: (c: Change) => void }) {
    return <li data-morning={m.status}>
        <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5"><h2 className="text-[18px] font-bold tracking-[-0.01em]">{m.day === today ? `Today, ${longDay(m.day)}` : longDay(m.day)}</h2>
            <p className="text-[15px] text-[var(--muted)]">{morningWords(m)}</p></div>
        {m.things.length ? <Things morning={m} opening={opening} busy={busy} onOpen={onOpen} onUseful={(id, useful) => onChange({ action: 'USEFUL', id, useful })} /> : null}
        {m.papers.length ? <details className="mt-1.5 text-[14px] text-[var(--muted)]"><summary className="inline-flex min-h-11 cursor-pointer items-center hover:text-[var(--ink)]">{m.papers.length} papers, {m.byItself ? 'looked at' : `${whoDid(m) === 'You' ? 'you' : whoDid(m)} asked ${name} to look`} at {clock(m.at)}</summary>
            <ul className="space-y-0.5">{m.papers.map(p => <li key={p}><a href={`/api/workspace/inbox/paper?through=${m.through}&name=${encodeURIComponent(p)}`} download={p} className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline"><FileText aria-hidden="true" size={15} className="shrink-0" /><span className="min-w-0 break-all">{p}</span></a></li>)}</ul></details> : null}
    </li>;
}
