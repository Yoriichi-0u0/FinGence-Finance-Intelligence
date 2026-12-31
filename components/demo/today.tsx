'use client';

/**
 * Today: the first page, and the same for everyone. It opens with the one thing to know and what needs a person, on yellow cards on the
 * band, so on a phone both are on the first screen. Then what was compared, what FinGence did, the entries, the cash, the
 * months, the whole period as a picture and how it was all checked. What needs nobody waits behind a line that says its result; what is
 * open never does.
 *
 * Every figure and every claim comes from lib/today. Nothing here can be approved or changed: the page shows what FinGence
 * concluded and links to where the detail is.
 */
import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, CircleSlash, FileDown, TriangleAlert } from 'lucide-react';
import { Asking } from '@/components/fin/asking';
import { useFace, useFinOpen } from '@/components/fin/fin';
import { AssistantFace } from '@/components/fin/mascot';
import { MonthEndCheck } from '@/components/fin/month-end';
import { FinReview } from '@/components/fin/review';
import { FinOffer, FinSays, FinStands } from '@/components/fin/round';
import { useRound } from '@/components/fin/round-context';
import { useWatchNote, Watching } from '@/components/fin/watching';
import { CashLine } from '@/components/woven/cash-line';
import { Fold, useOpenedByLink } from '@/components/fold';
import { Cloth } from '@/components/woven/cloth';
import { Sign, SignTile, type SignName } from '@/components/signs';
import { Stitch } from '@/components/woven/stitch';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { traceOf, type TraceLine } from '@/lib/fin/narrate';
import { inWords, readToday, type Month, type Open, type Today } from '@/lib/today';
import type { StitchKind } from '@/lib/woven/stitches';
import { CONFIDENCE_DEFINITION, ConfidenceCard } from './confidence';
import { button, Flow, primaryButton, SourceStrip, Unavailable, usesOwnDocuments } from './shared';
import { MadeWords } from './made';
import { Handling } from '@/components/workspace/handling';

/** Runs whose cards have come up on screen: they do it once for each, not every time you come back to this page. */
const shown = new WeakSet<ProcessingContext>();

export function TodayPage({ c }: { c: ProcessingContext }) {
    const t = useMemo(() => readToday(c), [c]);
    return t ? <Shown key={c.processingId} c={c} t={t} /> : <Unavailable title="Nothing to show yet" detail="This run has no compared records." action={{ href: '/data', label: 'Open Documents' }} />;
}

const link = 'font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 hover:decoration-[var(--brand)]';
const soft = 'text-pretty text-[15px] leading-[1.5] text-[var(--muted)] sm:text-[16px] sm:leading-relaxed';
/** What is said at the top already, where it comes up again: quiet words with the way there, and no yellow, or it would look like a second thing. */
const waits = 'group mt-1.5 flex min-h-11 items-center gap-3 px-4 text-pretty text-[15px] leading-snug text-[var(--muted)] underline-offset-4 hover:underline sm:px-6';

function Shown({ c, t }: { c: ProcessingContext; t: Today }) {
    const [still] = useState(() => shown.has(c)), face = useFace(), fin = useFinOpen(), out = useRound()?.now, led = out?.at, asked = useWatchNote(c), notes = asked ? [...t.notes, asked] : t.notes, n = t.open.length, { cash, entries, months } = t;
    const steps = traceOf(c.stages, false), idle = steps.filter(s => s.state === 'not-run'), notRun = idle.length;
    // A step that could not run, such as a plan without enough history, counts its checks as not passed, and nothing is wrong with the run. A check that failed anywhere else is.
    const failed = t.checks.total - t.checks.passed - idle.reduce((sum, s) => sum + (s.checks ? s.checks.total - s.checks.passed : 0), 0), sound = t.high && !failed && !steps.some(s => s.state === 'set-aside');
    useEffect(() => { shown.add(c); }, [c]);
    useOpenedByLink();
    // Nothing is open and nothing is in doubt: then the page says so before anything else.
    const calm = !n && !notes.length && sound;
    return <div className="@container">
        <header className="wide-ground dyed pb-4 [--ground:var(--place)] sm:pt-2">
            {/* The top bar says this on a screen. */}
            <p className="mb-2 hidden text-[14px] font-bold text-[var(--brand)] print:block">{t.business} · {t.period} · {t.currency}</p>
            <h1 className="flex items-center gap-3.5 text-balance text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] @[46rem]:gap-5 @[46rem]:text-[46px] @[70rem]:text-[54px] @[70rem]:tracking-[-0.04em]">{calm ? <Sign name="fine" size={56} className="@[46rem]:size-[68px]" /> : null}<span className="max-w-[22ch] @[46rem]:max-w-none">{t.headline}</span></h1>
            {notes.length ? <CheckFirst notes={notes} /> : null}
        </header>
        <Band open={t.open} still={still} words={led && t.open.some(o => o.item === led) ? <FinSays room={false} at={t.open.map(o => o.item)} tail={n === 1 ? '@[46rem]:hidden' : 'hidden'} className="mb-4 max-w-[620px]" /> : null}>
            {o => <Tag open={o} currency={t.currency}><Handling processingId={c.processingId} item={o.item} about={o.payee} className="border-t-2 border-[var(--need-edge)] bg-[var(--surface)] px-3.5 py-1.5" /></Tag>}
        </Band>
        {/* What was compared, the two kinds of work that are left, and Fin's offer to lead: near the top and quiet, and not on the band, where a second button looked like the same thing. There is one Fin: while it is open beside the page, it is not here too. */}
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2.5 sm:mt-8">
            {fin.open ? null : <span data-fin-home={out ? undefined : ''} className={`shrink-0 max-sm:hidden print:hidden ${out ? 'invisible' : ''}`}><AssistantFace size={56} mood={face} /></span>}
            <p className="min-w-0 max-w-[100ch] flex-1 basis-72 text-pretty text-[15px] leading-[1.55] text-[var(--muted)] @[46rem]:text-[16px]">FinGence checked <Link href="/transactions" className={link}>{t.compared.bank} bank records</Link> against {t.compared.books} entries in your books. {t.compared.both} are on both sides. {n || entries ? <span className="sm:block"><b className="font-semibold text-[var(--ink)]">{notes.length ? 'Also left for you:' : 'Left for you:'}</b> {n ? `${t.openAs} to check${entries ? ', and ' : ''}` : null}{entries ? <><a href="#entries" className={link}>{entries.count === 1 ? 'one entry' : `${entries.count} entries`}</a> to enter</> : null}.</span> : notes.length ? null : 'Nothing is open.'}</p>
            <FinOffer keeps className="shrink-0 sm:ml-auto" />
        </div>
        {entries ? <Line id="entries" sign="entry" title={entries.title} act say={<b className="font-semibold text-[var(--ink)] sm:inline-block sm:bg-[var(--ink)] sm:px-3.5 sm:py-2 sm:text-[var(--tone-section)] print:p-0 print:text-[var(--ink)]">For you to enter</b>} under={entries.waiting ? <Link href="/reconciliation#reconciliation-outcome" className={waits}>{entries.waits}<ArrowRight aria-hidden="true" size={16} className="ml-auto shrink-0" /></Link> : null}>
            <div className="px-4 pb-5 pt-4 sm:px-5">
                <p className={`${soft} max-w-[70ch]`}>Your books miss these or differ from the bank, so FinGence prepared them from stated rules. Nothing is posted.</p>
                <ul className="mt-2">{entries.groups.map(g => <li key={g.what + g.how} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-[var(--border)] py-3.5">
                    <Stitch kind="drafted" size={26} className="text-[var(--brand)]" />
                    <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold">{g.what}</p><p className="text-[14px] text-[var(--muted)]">{g.how}</p></div>
                    <p className="shrink-0 whitespace-nowrap text-[17px] font-semibold tabular-nums">{g.amount}</p>
                    {g.check ? <p className="col-span-2 col-start-2 text-pretty text-[14px] leading-snug">{g.check}</p> : null}
                </li>)}</ul>
                <div className="mt-5"><Link href="/reconciliation#reconciliation-outcome" className={button}>See each one and its reason</Link></div>
            </div>
        </Line> : null}
        {/* After both kinds of work that are left: what Fin offers never stands between them, nor pushes the first off the screen. */}
        <div className="relative"><Asking c={c} /><MonthEndCheck c={c} open={n} /><FinReview c={c} open={n} /><Watching c={c} /></div>
        <Settled t={t} c={c} />

        <Part id="cash" sign="cash" title={cash.title} figure={<CashLine line={cash.line} />}>
            <p className={soft}>{cash.closing ? `The bank had this on ${cash.closing.date}. ${entries ? 'Entering the prepared entries changes your books, not this figure.' : ''}` : `This is how much more came in than went out, ${/ to /.test(t.period) ? 'from' : 'in'} ${t.period}.`}</p>
            <p className="mt-5 whitespace-nowrap text-[40px] font-extrabold leading-none tracking-[-0.03em] tabular-nums @[46rem]:text-[46px]"><span className="mr-2 text-[20px] font-semibold tracking-normal text-[var(--muted)]">{t.currency}</span>{cash.closing?.amount ?? cash.net}</p>
            {/* Side by side on a phone, and under each other as soon as an amount is too long for that. */}
            <dl className="mt-5 text-[15px] max-sm:mt-4 max-sm:flex max-sm:flex-wrap max-sm:justify-between max-sm:gap-x-2 max-sm:text-[13.5px] max-sm:tracking-[-0.02em] max-sm:gap-y-2.5 max-sm:border-y max-sm:border-[var(--border)] max-sm:py-2.5">
                <Sum label={<><Flow to="in" />Cash in</>} value={cash.cashIn} /><Sum label={<><Flow to="out" />Cash out</>} value={cash.cashOut} />{cash.closing ? <Sum label="Net movement" value={cash.net} /> : null}
            </dl>
            <p className={`${soft} mt-3`}>{cash.next ? <>Planned for the end of {cash.next.month}: <b className="whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{cash.next.balance ?? `${cash.next.net} more`}</b>{cash.next.range ? <>, usually within <span className="whitespace-nowrap tabular-nums">{cash.next.range}</span></> : null}.</> : cash.noPlan}</p>
            {t.spending ? <Link href="/anomalies#spending-high" className="group mt-4 flex min-h-12 items-center gap-3 border-t border-[var(--border)] pt-2 text-[15px] leading-snug hover:bg-[var(--surface-subtle)]"><span className="min-w-0 flex-1">{t.spending}</span><ArrowRight aria-hidden="true" size={16} className="shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" /></Link> : null}
            <div className="mt-4 flex flex-wrap gap-2 max-sm:[&>a]:px-3 sm:mt-5 sm:gap-2.5"><Link href="/analytics" className={button}>See where it went</Link><Link href={cash.candles ? '/forecasting#cash-balance' : '/forecasting'} className={button}>{cash.candles ? 'See the candles and the plan' : cash.next ? 'See the plan' : 'Open Forecasting'}</Link></div>
        </Part>

        <Part id="months" sign={months ? 'months' : 'report'} title={months?.title ?? `The ${t.period} report is ready`} figure={months ? <Months list={months.list} /> : null}>
            <p className={soft}>{months?.detail} The report sets out cash, reconciliation, every unusual record and how it was checked.</p>
            <div className="mt-4 flex flex-wrap gap-2 sm:mt-5 sm:gap-2.5"><Link href="/reports?print=1" className={n || notes.length ? button : primaryButton}><FileDown aria-hidden="true" size={17} />Download report</Link><Link href="/reports" className={button}>Open Reports</Link></div>
        </Part>

        {/* The whole period at a glance, for whoever looks further: what needs a person is said at the top, and marked in it. */}
        <section id="cloth" aria-labelledby="cloth-title" className={part}>
            <h2 id="cloth-title" className={`${result} mb-1.5`}><SignTile name="bank" />All payments and receipts</h2>
            <Cloth woven={t.woven} open={t.open.map(o => o.id)} about="A bigger shape is more money." legend={<ul aria-label="How to read the cloth" className="flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-[var(--muted)] sm:gap-x-6">
                <Key kind="agrees">Bank and books agree</Key><Key kind="loose">Only the bank has it</Key><Key kind="waiting">Only the books have it</Key>{t.woven.counts.apart ? <Key kind="apart">Not compared</Key> : null}
            </ul>} />
        </section>

        {/* When a check fell short this is what "See why" leads to, so then it stands open. */}
        {sound ? <Line id="how" sign="how" title="How FinGence checked" say={`${t.checks.passed} of ${t.checks.total} checks passed${notRun ? `, ${notRun} ${notRun === 1 ? 'step' : 'steps'} not run` : ''}`}>
            <div className="grid gap-x-16 gap-y-4 px-4 pb-3 pt-4 sm:px-5 @[60rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <div><p className={soft}>{t.checks.passed} of {t.checks.total} checks passed. Anything FinGence could not explain is flagged, never treated as fact. <MadeWords context={c} own={usesOwnDocuments(c)} /></p><p className={`${soft} mt-3`}><b className="font-semibold text-[var(--ink)]">Processing confidence {t.confidence}.</b> {CONFIDENCE_DEFINITION}</p></div>
                <ol>{steps.map(line => <Stage key={line.id} line={line} />)}</ol>
            </div>
        </Line> : <Part id="how" sign="how" title="How FinGence checked" figure={<>
            {t.high ? null : <ConfidenceCard context={c} className="mb-8" />}
            <ol>{steps.map(line => <Stage key={line.id} line={line} />)}</ol>
        </>}>
            <p className={soft}>{t.checks.passed} of {t.checks.total} checks passed. Anything FinGence could not explain is flagged, never treated as fact. <MadeWords context={c} own={usesOwnDocuments(c)} /></p>
            {t.high ? <p className={`${soft} mt-3`}><b className="font-semibold text-[var(--ink)]">Processing confidence {t.confidence}.</b> {CONFIDENCE_DEFINITION}</p> : null}
        </Part>}

        <footer className="mt-6 space-y-4 text-[14px] text-[var(--muted)]">
            <p>Bank cash movement is not revenue, expenses or profit. FinGence names an account only when your books or the bank’s wording prove it.</p>
            <SourceStrip context={c} made={false} />
        </footer>
    </div>;
}

const Key = ({ kind, children }: { kind: StitchKind; children: ReactNode }) => <li className="flex items-center gap-2"><Stitch kind={kind} size={20} className="text-[var(--brand)]" />{children}</li>;

/** How many cards have room beside each other on the band: up to three, and two on a phone. The rest are counted, with the way to them. */
export const cardsIn = (room: number) => Math.max(room >= 292 ? 2 : 1, Math.min(3, Math.floor((room + 12) / 312)));

/** What is open is the first thing under the headline, on the same band and as wide as the page: the first few cards, most serious first, and before them how many more there are. */
function Band({ open, still, words, children }: { open: Open[]; still: boolean; /** What Fin says on its round. */ words: ReactNode; children: (o: Open) => ReactNode }) {
    const band = useRef<HTMLDivElement>(null), [room, setRoom] = useState(1200), here = open.slice(0, cardsIn(room)), rest = open.slice(here.length);
    useLayoutEffect(() => {
        const element = band.current;
        if (!element) return;
        const fit = () => setRoom(element.clientWidth), observer = new ResizeObserver(fit);
        fit(); observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return <div ref={band} data-needs-band="" className="wide-ground selvedge pb-6 [--ground:var(--place)] print:pb-0">
        <div className="dyed">{words}</div>
        {rest.length ? <div className="dyed mb-3"><More open={rest} shown={here.length} /></div> : null}
        {/* The cards end at the same height. Fin stands in a row of its own above them, so no card grows when it comes. */}
        {here.length ? <ul aria-label="Needs you" className={`grid grid-rows-[auto_1fr] gap-x-3 @[46rem]:gap-x-5 print:break-inside-avoid ${still ? '' : 'rise-in'}`} style={{ gridTemplateColumns: `repeat(${here.length}, minmax(0, 1fr))` }}>{here.map(o => <li key={o.id} className="row-span-2 grid grid-rows-subgrid"><div><FinStands at={o.item} /></div>{children(o)}</li>)}</ul> : null}
    </div>;
}

/** One open payment on its card: who, how much, what to do, and what a person can do about it (`children`). */
function Tag({ open: o, currency, children }: { open: Open; currency: string; children: ReactNode }) {
    return <div className="@container flex min-w-0 flex-col text-[var(--on-need)]">
        <div className="flex flex-1 flex-col overflow-hidden need-box rounded-3xl bg-[var(--need)] print:border-[1.5px] print:border-[var(--ink)]">
            {/* Alone it is one row as wide as the page, with Fin closed: the sign, who, how much, and one dark button. Narrower, the same things stand under each other. */}
            <Link href={o.href} className="group flex flex-1 flex-col p-3.5 focus-visible:-outline-offset-4 focus-visible:outline-[var(--on-need)] @[20rem]:p-4 @[60rem]:grid @[60rem]:grid-cols-[auto_minmax(0,1fr)_auto_auto] @[60rem]:items-center @[60rem]:gap-x-7 @[60rem]:px-7 @[60rem]:py-6">
                <span className="block flex-1 @[60rem]:contents"><Sign name="unknown" size={44} className="float-right ml-3 hidden @[17rem]:block @[60rem]:float-none @[60rem]:row-span-2 @[60rem]:ml-0 @[60rem]:size-[76px]" />
                <span className="block min-w-0 @[60rem]:self-end"><span className="block text-[14px] @[60rem]:text-[16px]">{o.date}</span> <span className="block text-[17px] font-bold leading-snug @[20rem]:text-[20px] @[60rem]:text-[26px] @[60rem]:leading-tight">{o.payee}</span></span>{' '}
                <span className="mt-0.5 flex flex-wrap items-baseline gap-x-[0.25em] text-[23px] font-bold leading-tight tracking-[-0.02em] tabular-nums @[14rem]:text-[30px] @[60rem]:row-span-2 @[60rem]:mt-0 @[60rem]:text-[42px]"><span className="text-[0.55em] font-semibold tracking-normal">{currency}</span> <span className="whitespace-nowrap">{o.amount}</span></span>{' '}
                <span className="mt-1.5 block text-pretty text-[14px] leading-snug @[20rem]:text-[15px] @[60rem]:col-start-2 @[60rem]:row-start-2 @[60rem]:mt-1 @[60rem]:self-start @[60rem]:text-[17px]">{o.needs}</span></span>{' '}
                <span className="mt-3 flex min-h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--on-need)] px-2 text-[14px] font-semibold @[17rem]:gap-2 @[17rem]:px-5 @[17rem]:text-[15px] text-[var(--on-solid)] @[60rem]:col-start-4 @[60rem]:row-span-2 @[60rem]:row-start-1 @[60rem]:mt-0 @[60rem]:min-h-14 @[60rem]:text-[17px] print:hidden">See the details<ArrowRight aria-hidden="true" size={18} className="transition-transform group-hover:translate-x-0.5" /></span>
            </Link>
            {children}
        </div>
    </div>;
}

/** What is not one payment and still needs a person, most serious first, close under the headline. A jump within the page is a plain link. */
function CheckFirst({ notes }: { notes: Today['notes'] }) {
    return <section aria-labelledby="check-first" className="mt-4">
        <h2 id="check-first" className="text-[14px] font-semibold">Check first · {notes.length}</h2>
        <ul className="mt-2 grid gap-2">{[...notes].sort((a, b) => Number(b.level === 'attention') - Number(a.level === 'attention')).map(n => { const To = n.href.startsWith('#') ? 'a' : Link; return <li key={n.title}>
            <To href={n.href} className={`group flex min-h-14 items-center gap-3 need-box [--need-off:4px] rounded-2xl px-3.5 py-2 text-[14px] leading-snug ${n.level === 'attention' ? 'bg-[var(--attention)] text-[var(--on-solid)]' : 'bg-[var(--need)] text-[var(--on-need)]'} print:border-[var(--ink)] print:text-[var(--ink)]`}>
                {n.count ? <b className="shrink-0 text-[24px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{n.count}</b> : <Sign name={n.level === 'attention' ? 'problem' : 'unknown'} size={36} />}{' '}
                <span className="min-w-0 flex-1"><b className="block text-[16px] font-bold">{n.title}</b> {n.detail}</span>{' '}
                <span className="sr-only @[46rem]:not-sr-only @[46rem]:font-semibold">{n.verb}</span><ArrowRight aria-hidden="true" size={18} className="shrink-0 transition-transform group-hover:translate-x-0.5" />
            </To>
        </li>; })}</ul>
    </section>;
}

/** Before the cards: that these are only the first, how many more there are, and the pages that list them. */
function More({ open, shown }: { open: Open[]; shown: number }) {
    const places = [['/anomalies', 'Anomalies'], ['/reconciliation', 'Reconciliation']].flatMap(([href, name]) => { const n = open.filter(o => o.href === href).length; return n ? [{ href, name, n }] : []; });
    return <p className="text-[15px] leading-relaxed text-[var(--muted)]">{shown === 1 ? 'The first is' : `The first ${inWords(shown).toLowerCase()} are`} here. {open.length} more {open.length === 1 ? 'needs' : 'need'} you{places.length === 1 ? ', ' : ': '}{places.map((p, i) => <span key={p.href}>{i ? ' and ' : ''}{places.length === 1 ? '' : `${p.n} `}on <Link href={p.href} className={`${link} -my-2.5 inline-block py-2.5`}>{p.name}</Link></span>)}</p>;
}

/** One figure of the cash: a row, or a small column on a phone. */
function Sum({ label, value }: { label: ReactNode; value: string }) {
    return <div className="sm:flex sm:items-center sm:justify-between sm:gap-4 sm:border-t sm:border-[var(--border)] sm:py-2"><dt className="flex min-h-5 items-center gap-2 max-sm:text-note">{label}</dt> <dd className="font-semibold tabular-nums">{value}</dd></div>;
}

/** A section of the page. */
const part = 'card relative mt-3 scroll-mt-20 rounded-3xl px-4 py-4 @[46rem]:mt-4 @[46rem]:px-7 @[46rem]:py-6', result = 'flex items-center gap-3 text-balance text-[25px] font-bold leading-[1.15] tracking-[-0.02em] @[46rem]:text-[28px]';
const SIGN_OF: Record<StitchKind, SignName> = { agrees: 'both', dates: 'both', drafted: 'entry', waiting: 'later', loose: 'unknown', apart: 'aside' };
/** What FinGence did: six counts, each a way to where it is shown. It does not say "done", because entering the prepared entries is a person's part. */
function Settled({ t, c }: { t: Today; c: ProcessingContext }) {
    const told = c.outputs.anomalyResolution?.items.flatMap(a => a.explained ? [{ payee: a.row.counterparty || a.row.description, by: a.explained.by }] : []) ?? [];
    const row = (sign: SignName, label: string, value: string, href: string) => { const To = href.startsWith('#') ? 'a' : Link; return <li key={label} className="p-0!"><To href={href} className="flex h-full min-h-12 items-center gap-2.5 py-1.5 pl-4 pr-2 transition-colors hover:bg-[var(--tone-part)] focus-visible:-outline-offset-4 sm:gap-3 @[40rem]:min-h-[4.5rem] @[46rem]:px-7"><Sign name={sign} size={36} className="max-sm:size-[30px]" /><span className="min-w-0"><span className="block text-[14px] leading-tight text-[var(--muted)]">{label}</span> <b className="block whitespace-nowrap text-[20px] font-semibold leading-tight tabular-nums">{value}</b></span></To></li>; };
    return <section aria-labelledby="settled" className={`${part} @container print:break-inside-avoid`}>
        <h2 id="settled" className="mb-3 flex items-center gap-3 text-[20px] font-bold tracking-[-0.01em]"><SignTile name="compare" small />What FinGence did</h2>
        {/* Ruled like a page of the books: equal cells, and the lines run out to the edge of the section. */}
        <ul className="ruled -mx-4 grid-cols-2 pt-[2px] last:-mb-4 @[40rem]:grid-cols-3 @[46rem]:-mx-7 @[46rem]:last:-mb-6">
            {t.settled.map(s => row(s.kind ? SIGN_OF[s.kind] : 'looked', s.label, s.value, s.href))}
            {row('sure', 'Processing confidence', t.confidence, '#how')}
            {row('checks', 'Checks passed', `${t.checks.passed} of ${t.checks.total}`, '#how')}
        </ul>
        {/* No longer open, and it was a person who said so: the way back to it. */}
        {told.length ? <p data-told-normal={told.length} className="border-t border-[var(--border)] text-[15px] leading-snug"><Link href="/anomalies#anomalies-explained" className="group flex min-h-12 items-center gap-2.5 py-2 hover:bg-[var(--surface-subtle)]"><span aria-hidden="true" className="grid w-6 shrink-0 place-items-center text-[var(--good)]"><Check size={20} strokeWidth={2} /></span><span className="min-w-0 flex-1">{told.length === 1 ? `${told[0].payee} is normal, says ${told[0].by}.` : `The team says that ${told.length} payments are normal.`}</span><ArrowRight aria-hidden="true" size={16} className="shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" /></Link></p> : null}
    </section>;
}

/** Every month as one small stitch, in rows of up to twelve, so a year is a glance; on a phone with its letter, as over the picture. One that does not agree yet is yellow, and one that agrees and still holds something to look at carries a small count; where there is no room for its word under it, a line below says it. */
function Months({ list }: { list: Month[] }) {
    const many = list.length > 4, open = list.filter(m => m.state !== 'agrees'), look = list.filter(m => m.state === 'agrees' && m.look);
    return <><ul className={`grid gap-y-4 ${many ? 'grid-cols-12 gap-x-0.5 @[46rem]:grid-cols-6 @[46rem]:gap-x-3 @[46rem]:gap-y-6' : 'grid-cols-3 gap-x-3'}`}>{list.map(m => { const waits = m.state !== 'agrees'; return <li key={m.period} className={`relative min-w-0 rounded-lg py-1.5 text-center ${waits ? 'bg-[var(--need)] text-[var(--on-need)] ring-2 ring-inset ring-[var(--need-edge)] forced-colors:border-2' : ''}`}>
        <Stitch kind={m.state} size={many ? 26 : 40} className={`mx-auto ${many ? '@[46rem]:size-10' : ''} ${waits ? '' : 'text-[var(--good)]'}`} />
        <p data-letter={many ? m.name[0] : undefined} className={`mt-1 font-semibold ${many ? 'text-xs before:content-[attr(data-letter)] @[46rem]:text-[15px] @[46rem]:before:content-none print:before:content-none' : 'text-[15px]'}`}><abbr title={m.name} className={`no-underline ${many ? 'sr-only @[46rem]:not-sr-only print:not-sr-only' : ''}`}>{m.name.slice(0, 3)}</abbr></p>
        <p className={`text-note ${many ? 'sr-only @[46rem]:not-sr-only print:not-sr-only' : ''} ${waits ? 'font-semibold' : 'text-[var(--muted)]'}`}>{m.word}</p>
        {/* Bank and books agree about it, and somebody still has to look: the count of the menu, not the yellow of a month that waits. */}
        {!waits && m.look ? <><span aria-hidden="true" className="absolute -top-3.5 left-1/2 -translate-x-1/2 grid h-5 min-w-5 place-items-center rounded-md bg-[var(--need)] px-1 text-xs font-bold tabular-nums text-[var(--on-need)] ring-[1.5px] ring-[var(--need-edge)] @[46rem]:top-0 @[46rem]:ml-4 @[46rem]:translate-x-0">{m.look}</span><span className="sr-only">, {m.look} {m.look === 1 ? 'needs' : 'need'} you</span></> : null}
    </li>; })}</ul>
        {many && (open.length || look.length) ? <div aria-hidden="true" className="mt-3 space-y-1 text-[14px] leading-snug @[46rem]:hidden print:hidden">{[...new Set(open.map(m => m.word))].map(word => <p key={word}><b className="font-semibold">{word}:</b> {open.filter(m => m.word === word).map(m => m.name).join(', ')}</p>)}{look.length ? <p><b className="font-semibold">To check:</b> {look.map(m => m.name).join(', ')}</p> : null}</div> : null}
    </>;
}

/** A part whose result is its heading, with the rest behind that line. What is still open in it goes in `under`, which is always in sight. */
function Line({ id, sign, title, say, under, act = false, children }: { id: string; /** Work that is ready for a person. */ act?: boolean; sign: SignName; title: string; say: ReactNode; under?: ReactNode; children: ReactNode }) {
    return <section id={id} aria-label={title} className="relative mt-3 scroll-mt-20 @[46rem]:mt-4">
        <Fold sign={sign} title={title} say={say} className={act ? 'act' : ''}>{children}</Fold>
        {under}
    </section>;
}

/** One part of the page: its sign and its result as a heading, what it means, and beside it the thing itself. */
function Part({ id, sign, title, children, figure }: { id: string; sign: SignName; title: string; children: ReactNode; figure: ReactNode }) {
    return <section id={id} aria-labelledby={`${id}-title`} className={part}>
        <div className={`grid gap-x-14 gap-y-5 ${figure ? '@[60rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]' : ''}`}>
            <div className="min-w-0 max-w-[560px]">
                <h2 id={`${id}-title`} className={`${result} mb-2.5`}><SignTile name={sign} />{title}</h2>
                {children}
            </div>
            {figure ? <div className="min-w-0">{figure}</div> : null}
        </div>
    </section>;
}

const STATE = { done: <Check size={17} strokeWidth={2.5} className="text-[var(--good)]" />, 'set-aside': <TriangleAlert size={17} className="text-[var(--warn)]" />, 'not-run': <CircleSlash size={17} className="text-[var(--muted)]" />, doing: null, waiting: null };
function Stage({ line }: { line: TraceLine }) {
    return <li className="grid grid-cols-[20px_1fr_auto] items-baseline gap-3 border-b border-[var(--border)] py-3 text-[15px] first:pt-1 last:border-0">
        <span aria-hidden="true" className="translate-y-0.5">{STATE[line.state]}</span>
        <span>{line.text}<span className="sr-only">{line.state === 'done' ? ', passed' : line.state === 'set-aside' ? ', set aside' : ', not run'}</span>{line.state !== 'done' && line.detail ? <span className="mt-0.5 block text-[14px] text-[var(--muted)]">{line.detail}</span> : null}</span>
        {line.checks?.total ? <span className="whitespace-nowrap text-[14px] tabular-nums text-[var(--muted)]">{line.checks.passed} of {line.checks.total}</span> : null}
    </li>;
}
