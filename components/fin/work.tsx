'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { Hand, Pause as PauseIcon, Play, Sparkles } from 'lucide-react';
import { Fold, More } from '@/components/fold';
import { PageHeader, Panel } from '@/components/ui';
import { button, chip, periodLabel, primaryButton } from '@/components/demo/shared';
import { Waiting } from '@/components/waiting';
import { useWorkspace } from '@/components/workspace/context';
import { whoDid } from '@/lib/history/team';
import { costWords, didWords, endWords, listed, timeWords, WORK_DAYS, type FinWork, type Total, type Work } from '@/lib/workspace/fin-work';
import { FinDays } from './days';
import { useFin, useFace } from './fin';
import { AssistantFace } from './mascot';

const PROBLEM: Record<string, string> = { NOT_YOURS: 'Only the person who paused it, or an Admin, can let it go on.', SIGN_IN_REQUIRED: 'Please sign in again.', SESSION_ENDED: 'Please sign in again.' };
const FAILED = 'That did not work, so nothing was changed. Please try again.';

/** What Fin did for the team, with the one button that stops everything it does by itself. */
export function FinWorkPage() {
    const { loading, refresh } = useWorkspace(), name = useFin()?.name ?? 'Fin', on = !loading;
    const [data, setData] = useState<FinWork | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
    const load = useCallback(async () => {
        const r = await fetch('/api/workspace/fin', { cache: 'no-store' }).catch(() => null), body = r?.ok ? await r.json().catch(() => null) as FinWork | null : null;
        if (body) setData(body);
        setFailed(!body);
    }, []);
    useEffect(() => {
        if (!on) return;
        queueMicrotask(() => void load());
        const again = () => { if (document.visibilityState === 'visible') void load(); };
        window.addEventListener('focus', again); return () => window.removeEventListener('focus', again);
    }, [on, load]);
    async function pause(paused: boolean) {
        setBusy(true); setProblem(null);
        const r = await fetch('/api/workspace/fin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused }) }).catch(() => null);
        if (!r?.ok) setProblem(PROBLEM[(await r?.json().catch(() => null) as { code?: string } | null)?.code ?? ''] ?? FAILED);
        // The session tells the rest of this tab, so nothing here starts by itself in the meantime.
        await Promise.all([load(), refresh()]);
        setBusy(false);
    }
    if (!data) return <><Header name={name} />{failed ? <Panel><div className="flex flex-wrap items-center justify-between gap-4 p-5"><p role="alert" className="text-[16px]">The list could not be loaded.</p><button type="button" className={button} onClick={() => void load()}>Try again</button></div></Panel> : <Waiting what={`Loading what ${name} did`} shape="rows" count={5} />}</>;
    return <FinWorkView data={data} name={name} busy={busy} problem={problem} onPause={paused => void pause(paused)} />;
}

const Header = ({ name }: { name: string }) => <PageHeader eyebrow="Your assistant" title={`What ${name} did`} description={`Everything ${name} did in the last ${WORK_DAYS} days, with how long it took and what it cost.`} />;
const when = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const quiet = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]';

/** The days that stand open. An older one waits behind its line. */
const OPEN_DAYS = 2;
/** One day in a line: how often, what it cost, and whether something did not end well. */
function dayWords(works: Work[]) {
    const known = works.filter(w => w.usd !== null), bad = works.filter(endWords).length;
    return `${works.length} ${works.length === 1 ? 'time' : 'times'}, ${costWords(known.length ? known.reduce((n, w) => n + w.usd!, 0) : null, works.reduce((n, w) => n + w.unpriced, 0))}${bad ? `, ${bad} with a problem` : ''}`;
}

/** The page by itself, drawn from what the server said. */
export function FinWorkView({ data, name, busy, problem, onPause }: { data: FinWork; name: string; busy: boolean; problem: string | null; onPause: (paused: boolean) => void }) {
    const face = useFace(), [only, setOnly] = useState(false), heading = useId(), { paused, totals } = data, all = totals.byItself.works + (only ? 0 : totals.asked.works), shown = listed(data, only);
    const days = shown.reduce<{ day: string; works: Work[] }[]>((list, w) => { const d = day(w.at), last = list.at(-1); if (last?.day === d) last.works.push(w); else list.push({ day: d, works: [w] }); return list; }, []);
    const byWhom = paused ? whoDid(paused) : '';
    return <>
        <Header name={name} />
        <div className="grid items-start gap-x-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]"><div className="card rounded-3xl px-4 py-5 sm:p-6 lg:sticky lg:top-28">
        {/* It is about Fin, so Fin is here, with the button that stops it and what it did in all. */}
        <section aria-labelledby={heading} data-fin-paused={!!paused} className={paused ? 'rounded-3xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-5' : ''}>
            <div className="flex items-start gap-4 lg:flex-col">
                <AssistantFace size={72} mood={face} onBand={!paused} className="lg:hidden" /><AssistantFace size={144} mood={face} onBand={!paused} className="hidden lg:block" />
                <div className="min-w-0 flex-1">
                    <h2 id={heading} className="text-[24px] font-bold leading-tight tracking-[-0.02em] lg:text-[30px]">{paused ? `${name} is paused` : `${name} works by itself`}</h2>
                    <p role="status" className={`mt-1.5 max-w-[62ch] [overflow-wrap:anywhere] ${paused ? 'text-pretty text-[16px] leading-relaxed text-[var(--warn-ink)]' : quiet}`}>{paused ? `${byWhom} paused it on ${day(paused.at)} at ${when(paused.at)}. Nothing starts without a click, for the whole team. Your questions and every button still work.${paused.mayResume ? '' : ` ${byWhom} or an Admin can let ${name} go on.`}`
                        : `Pausing stops everything ${name} starts by itself, for the whole team. Your questions and every button still work.`}</p>
                    {paused ? null : <More show={`What ${name} starts by itself`}><p className={`max-w-[62ch] pb-1 ${quiet}`}>After you process documents, {name} looks into the open items and the period, and suggests matches where that is on. Where the inbox is on, it also reads the papers every morning.</p></More>}
                {!paused || paused.mayResume ? <button type="button" data-pause disabled={busy} onClick={() => onPause(!paused)} className={`mt-3 ${paused ? primaryButton : button}`}>{paused ? <Play aria-hidden="true" size={16} /> : <PauseIcon aria-hidden="true" size={16} />}{paused ? `Let ${name} go on` : `Pause ${name}`}</button> : null}</div>
            </div>
            {problem ? <p role="alert" className="mt-3 text-[15px] font-medium text-[var(--warn-ink)]">{problem}</p> : null}
        </section>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 border-t border-[var(--border)] pt-3.5"><Sum label="Started by itself" total={totals.byItself} /><Sum label="Asked for" total={totals.asked} /></dl><FinDays works={data.works} since={data.since} cut={totals.byItself.works + totals.asked.works > data.works.length} name={name} /></div><div>

        <div role="group" aria-label="Show" className="mb-4 mt-5 flex flex-wrap gap-2 lg:mt-0">{([[false, 'Everything'], [true, 'Started by itself']] as const).map(([k, label]) => <button key={label} type="button" aria-pressed={only === k} className={`${chip(only === k)} min-h-11`} onClick={() => setOnly(k)}>{label}</button>)}</div>
        {days.length ? <>{days.slice(0, OPEN_DAYS).map(d => <section key={d.day} aria-label={d.day} className="mb-5"><h2 className="mb-2 text-[15px] font-bold text-[var(--muted)]">{d.day}</h2>
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl card">{d.works.map(w => <Line key={w.id} w={w} />)}</ul></section>)}
            {days.length > OPEN_DAYS ? <div className="space-y-2">{days.slice(OPEN_DAYS).map(d => <Fold key={d.day} title={d.day} say={dayWords(d.works)}><ul className="divide-y divide-[var(--border)]">{d.works.map(w => <Line key={w.id} w={w} />)}</ul></Fold>)}</div> : null}</>
            : <Panel><p className={`${quiet} p-5`}>{only ? `${name} started nothing by itself in this time.` : `Nothing yet. What ${name} does from now on is listed here.`}</p></Panel>}
        <p className="mt-4 max-w-[75ch] text-[14px] leading-relaxed text-[var(--muted)]">{all > shown.length ? `The list shows the latest ${shown.length} of ${all}; the totals count all of them. ` : ''}{data.everyone ? '' : 'Questions your teammates asked are not listed. '}Costs are estimates. The list holds no question, answer or amount of your books. <Link href="/help#privacy" className="underline underline-offset-4">What is kept</Link></p></div></div>
    </>;
}

const Sum = ({ label, total }: { label: string; total: Total }) => <div><dt className="text-[14px] font-medium text-[var(--muted)]">{label}</dt><dd className="mt-0.5 text-[24px] font-bold leading-snug tabular-nums">{total.works} {total.works === 1 ? 'time' : 'times'}{total.works ? <span className="block text-[16px] font-medium text-[var(--muted)]">{costWords(total.usd, total.unpriced)}</span> : null}</dd></div>;

function Line({ w }: { w: Work }) {
    const ended = endWords(w), about = [w.business, w.period ? periodLabel(w.period) : null].filter(Boolean).join(', '), who = whoDid(w), Icon = w.byItself ? Sparkles : Hand;
    return <li data-work={w.byItself ? 'ITSELF' : 'ASKED'} className="flex items-start gap-3.5 px-4 py-3.5 sm:px-5">
        <Icon aria-hidden="true" size={19} className={`mt-[3px] shrink-0 ${w.byItself ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`} />
        <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0"><h3 className="text-[16px] font-semibold leading-snug">{didWords(w.feature)}</h3>
                {about ? <p className="text-[15px] leading-snug">{about}</p> : null}
                <p className="mt-0.5 text-[14px] text-[var(--muted)] [overflow-wrap:anywhere]">{when(w.at)} · {w.byItself ? w.feature === 'fin-morning' ? 'By itself, when the papers came in' : `By itself, after ${who === 'You' ? 'you' : who} processed it` : `${who} asked`}</p>
                {ended ? <p className="mt-0.5 text-[14px] font-medium text-[var(--warn-ink)]">{ended}</p> : null}</div>
            <p className="mt-1 whitespace-nowrap text-[14px] tabular-nums text-[var(--muted)] sm:mt-0.5 sm:text-right">{timeWords(w.seconds)} · <b className="font-semibold text-[var(--ink)]">{costWords(w.usd, w.unpriced)}</b></p>
        </div>
    </li>;
}
