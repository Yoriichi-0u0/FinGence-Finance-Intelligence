'use client';

/**
 * Today: the first page, and the same for everyone. It opens with the one thing to know on the yellow band, beside every month as a circle that
 * closes where bank and books agree. Right under it, in coral, stands what needs a person. The rest is one sheet of tiles: the entries that are
 * ready, the counts, the cash, where the money went, how sure all of it is, the report, the whole period as a picture, and how it was checked.
 *
 * Every figure and every claim comes from lib/today. Nothing here can be approved or changed: the page shows what FinGence
 * concluded and links to where the detail is.
 */
import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Check, ChevronRight, CircleSlash, FileDown, TriangleAlert } from 'lucide-react';
import { Asking } from '@/components/fin/asking';
import { useFace, useFinOpen } from '@/components/fin/fin';
import { AssistantFace } from '@/components/fin/mascot';
import { MonthEndCheck } from '@/components/fin/month-end';
import { FinReview } from '@/components/fin/review';
import { FinOffer, FinSays, FinStands, useFinOffers } from '@/components/fin/round';
import { useRound } from '@/components/fin/round-context';
import { useWatchNote, Watching } from '@/components/fin/watching';
import { CashLine } from '@/components/woven/cash-line';
import { useOpenedByLink } from '@/components/fold';
import { Cloth } from '@/components/woven/cloth';
import { BLOCK, KEPT, kindsOf } from '@/components/woven/kinds';
import { MonthsMosaic } from '@/components/drawn/mosaic';
import { Fig, Sheet, spanOf, type Wide } from '@/components/tiles';
import { BandDrawing } from '@/components/ui';
import { Stitch } from '@/components/woven/stitch';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { traceOf, type TraceLine } from '@/lib/fin/narrate';
import { inWords, readToday, type Open, type Today } from '@/lib/today';
import type { StitchKind } from '@/lib/woven/stitches';
import { CONFIDENCE_DEFINITION, ConfidenceCard } from './confidence';
import { NeedStrips } from './signal';
import { button, nextButton, SourceStrip, Unavailable, usesOwnDocuments } from './shared';
import { MadeWords } from './made';
import { Handling } from '@/components/workspace/handling';

/** Runs whose cards have come up on screen: they do it once for each, not every time you come back to this page. */
const shown = new WeakSet<ProcessingContext>();

export function TodayPage({ c }: { c: ProcessingContext }) {
    const t = useMemo(() => readToday(c), [c]);
    return t ? <Shown key={c.processingId} c={c} t={t} /> : <Unavailable title="Nothing to show yet" detail="This run has no compared records." action={{ href: '/data', label: 'Open Documents' }} />;
}

const link = 'font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:decoration-4';
const soft = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]', tileHead = 'text-balance text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[21px]';

function Shown({ c, t }: { c: ProcessingContext; t: Today }) {
    const [still] = useState(() => shown.has(c)), face = useFace(), fin = useFinOpen(), out = useRound()?.now, led = out?.at, offers = useFinOffers(), asked = useWatchNote(c), notes = asked ? [...t.notes, asked] : t.notes, n = t.open.length, { cash, months } = t;
    const steps = traceOf(c.stages, false), idle = steps.filter(s => s.state === 'not-run'), notRun = idle.length;
    // A step that could not run, such as a plan without enough history, counts its checks as not passed, and nothing is wrong with the run. A check that failed anywhere else is.
    const unrun = idle.reduce((sum, s) => sum + (s.checks ? s.checks.total - s.checks.passed : 0), 0), failed = t.checks.total - t.checks.passed - unrun, sound = t.high && !failed && !steps.some(s => s.state === 'set-aside');
    useEffect(() => { shown.add(c); }, [c]);
    useOpenedByLink();
    const compared = <><Link href="/transactions" className={link}>{t.compared.bank} bank records</Link> against {t.compared.books} entries in your books. What FinGence cannot explain is flagged, never treated as fact. Bank cash is not revenue, expenses or profit, and an account is named only when your books or the bank’s wording prove it. <MadeWords context={c} own={usesOwnDocuments(c)} /></>;
    const passed = `${t.checks.passed} of ${t.checks.total} checks passed`, rows = <ol>{steps.map(line => <Stage key={line.id} line={line} />)}</ol>, meant = <p className={`${soft} mt-3`}><b className="font-semibold text-[var(--ink)]">Processing confidence {t.confidence}.</b> {CONFIDENCE_DEFINITION}</p>;
    return <div className="@container">
        <header className="wide-ground selvedge dyed [--ground:var(--place)] @[60rem]:grid @[60rem]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col justify-center pb-5 pt-5 @[46rem]:py-10 @[60rem]:min-h-[18rem] @[60rem]:pr-8 print:py-0">
                {/* The top bar says this on a screen. */}
                <p className="mb-2 hidden text-[14px] font-bold text-[var(--brand)] print:block">{t.business} · {t.period} · {t.currency}</p>
                <h1 className={`text-balance font-extrabold leading-[0.96] tracking-[-0.05em] ${t.headline.length > 44 ? 'text-[34px] @[46rem]:text-[52px]' : 'text-[40px] @[46rem]:text-[64px] @[76rem]:text-[74px]'}`}>{t.headline}</h1>
                {months ? <p className="mt-3.5 max-w-[46ch] text-pretty text-[16px] @[46rem]:mt-5 leading-snug @[46rem]:text-[19px]"><b className="font-bold">{months.title}{t.entries && months.list.some(m => m.state === 'agrees') ? ' with the ready entries' : ''}.</b> {/* On a phone the months under it say which, and the first payments stand right below. */}<span className={n > 1 ? 'max-sm:hidden' : ''}>{months.waits}</span></p> : null}
                <p className={`max-w-[46ch] text-pretty text-[15px] leading-snug @[46rem]:text-[16px] ${months ? 'mt-1.5' : 'mt-5'} print:hidden`}>{months ? 'Each circle is a month: one half the bank, one half your books.' : 'One half of the circle is the bank, one half your books.'}</p>
            </div>
            {t.circles.length ? <BandDrawing><MonthsMosaic list={t.circles} still={still} className={t.circles.length > 12 ? 'min-h-[10rem] lg:min-h-[13rem]' : 'min-h-[9.5rem] lg:min-h-[14rem]'} /></BandDrawing> : null}
        </header>
        {notes.length ? <section aria-labelledby="check-first"><h2 id="check-first" className="sr-only">Check first · {notes.length}</h2><NeedStrips items={notes} /></section> : null}
        <Band open={t.open} currency={t.currency} still={still} words={led && t.open.some(o => o.item === led) ? <FinSays room={false} at={t.open.map(o => o.item)} tail={n === 1 ? '@[46rem]:hidden' : 'hidden'} className="mb-4 max-w-[620px]" /> : null}>
            {(o, row) => { const handling = <Handling processingId={c.processingId} item={o.item} about={o.payee} className={`flat-white border-[3px] border-[var(--need-edge)] px-3.5 py-1.5 ${row ? 'mt-3' : 'mt-4'}`} />; return row ? handling : <Tag open={o} currency={t.currency} alone={n === 1}>{handling}</Tag>; }}
        </Band>
        {/* What Fin offers comes after what is open, never between two open things, nor before the first. There is one Fin: while it is open beside the page, it is not here too. */}
        <div data-after-band="" className="mt-6 @[56rem]:mt-8">{offers ? <div className="mb-4 @[56rem]:hidden"><FinOffer keeps className="w-full" /></div> : null}</div>
        <Sheet>
            {/* Where there is room, Fin has a tile of its own in the first row: found at once, and no strip of its own over the sheet. */}
            <Counts t={t} guide={offers ? <div className={`flat-yellow flex flex-col justify-between gap-3 @max-[56rem]:hidden print:hidden ${spanOf(2)}`}>
                {fin.open ? null : <span data-fin-home={out ? undefined : ''} className={`block ${out ? 'invisible' : ''}`}><AssistantFace size={64} mood={face} /></span>}
                {n ? <p className="text-pretty text-[17px] font-bold leading-tight">What needs you, one by one</p> : null}<FinOffer keeps className="-mx-2 whitespace-nowrap px-1!" />
            </div> : null} />
            {/* After both kinds of work that are left: what Fin asks and offers never stands between them, nor pushes the first off the screen. */}
            <div className="fin-tiles relative p-0 empty:hidden"><Asking c={c} /><MonthEndCheck c={c} open={n} /><FinReview c={c} open={n} /><Watching c={c} /></div>
            {/* How far to trust the figures, before the money itself (SAIC, 12 November 2026). */}
            <a href="#how" className={`flat-black group flex flex-col justify-between gap-6 focus-visible:-outline-offset-8 focus-visible:outline-[var(--brand)] ${spanOf(4)}`}>
                <span className="block"><Fig className="[--fig-most:4rem]">{t.confidence}</Fig> <span className="fig-say">confidence</span>{t.confidence.endsWith('%') ? <> <span className="mt-1 block text-[16px] leading-snug text-[var(--muted)]">Money read, checked and explained</span></> : null}</span>{' '}
                <span className="block"><Dots passed={t.checks.passed} failed={failed} unrun={unrun} /><span className="mt-4 block text-[17px] font-bold group-hover:underline">{passed}{notRun ? `, ${notRun} ${notRun === 1 ? 'step' : 'steps'} not run` : ''}</span></span>
            </a>
            <section id="cash" aria-labelledby="cash-title" className={`scroll-mt-20 ${spanOf(8)}`}>
                <h2 id="cash-title" className={tileHead}>{cash.title}{cash.closing ? <>, <span className="font-medium">{cash.closing.date}</span></> : null}</h2>
                <Fig unit={t.currency} className="mt-2 [--fig-most:4rem]">{cash.closing?.amount ?? cash.net}</Fig>
                <div className="mt-5"><CashLine line={cash.line} /></div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <p className="text-pretty text-[16px] leading-snug">{cash.next ? <>{cash.next.month}, planned: <b className="whitespace-nowrap font-bold tabular-nums">{cash.next.balance ?? `${cash.next.net} more`}</b>{cash.next.range ? <span className="whitespace-nowrap tabular-nums" title="How far such a plan usually is from what happened"> ± {cash.next.range}</span> : null}</> : cash.noPlan}</p>
                    <Link href={cash.candles ? '/forecasting#cash-balance' : '/forecasting'} className={button}>{cash.candles ? 'Candles and plan' : cash.next ? 'The plan' : 'Forecasting'}</Link>
                </div>
            </section>
            {t.went ? <section aria-labelledby="went-title" className={`flex flex-col ${spanOf(8)}`}><h2 id="went-title" className={tileHead}>Where each 100 that came in went</h2><Went parts={t.went} woven={t.woven} /></section> : null}
            <section aria-labelledby="flows-title" className={`flex flex-col ${spanOf(t.went ? 4 : 12)}`}>
                <h2 id="flows-title" className={tileHead}>In and out</h2>
                <dl className="mt-4 flex flex-1 flex-col gap-3">
                    <Bar tone="flat-blue" label="Cash in" value={cash.cashIn} of={cash.inOf} /><Bar tone="flat-violet" label="Cash out" value={cash.cashOut} of={cash.outOf} />
                    {cash.closing ? <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 border-t-[3px] border-[var(--ink)] pt-3.5 text-[18px] font-bold"><dt>Net movement</dt> <dd className="tabular-nums">{cash.net}</dd></div> : null}
                </dl>
                {t.spending ? <Link href="/anomalies#spending-high" className="group mt-5 flex min-h-12 items-center gap-3 border-t border-[var(--border)] pt-3 text-[16px] font-medium leading-snug hover:underline"><span className="min-w-0 flex-1">{t.spending}</span><ArrowRight aria-hidden="true" size={18} className="shrink-0" /></Link> : null}
                <div className="pt-6"><Link href="/analytics" className={button}>Where it went</Link></div>
            </section>
            <section aria-labelledby="report-title" className="flat-yellow @container flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
                <h2 id="report-title" className="text-[26px] font-extrabold leading-none tracking-[-0.035em] sm:text-[34px]">The {t.period} report</h2>
                <div className="flex flex-wrap gap-3"><Link href="/reports?print=1" className={n || notes.length ? button : nextButton}><FileDown aria-hidden="true" size={18} />Download report</Link><Link href="/reports" className={button}>Open report</Link></div>
            </section>
            {/* The whole period at a glance, for whoever looks further: what needs a person is said at the top, and marked in it. */}
            <section id="cloth" aria-labelledby="cloth-title" className="flat-black scroll-mt-20">
                <h2 id="cloth-title" className={`${tileHead} mb-1.5`}>All payments and receipts</h2>
                <Cloth woven={t.woven} open={t.open.map(o => o.id)} about="A bigger shape is more money." legend={<ul aria-label="How to read the cloth" className="flex flex-wrap gap-x-5 gap-y-1 text-[15px] sm:gap-x-6">
                    <Key kind="agrees">Bank and books agree</Key><Key kind="loose">Only the bank has it</Key><Key kind="waiting">Only the books have it</Key>{t.woven.counts.apart ? <Key kind="apart">Not compared</Key> : null}
                </ul>} />
            </section>
            {/* When a check fell short this is what "See why" leads to, so then it stands open. */}
            {sound ? <details id="how" data-fold="" className="scroll-mt-20 p-0!">
                <summary className="flex min-h-16 cursor-pointer items-center justify-between gap-4 px-[1.125rem] py-3 hover:bg-[var(--press-hover)] hover:text-[var(--on-press)] sm:px-[1.625rem]"><h2 className={tileHead}>How FinGence checked</h2><ChevronRight aria-hidden="true" size={22} strokeWidth={2.5} className="disclosure-chevron shrink-0 transition-transform print:hidden" /></summary>
                <div className="grid gap-x-16 gap-y-4 border-t-[3px] border-[var(--line)] px-[1.125rem] py-5 sm:px-[1.625rem] @[60rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"><div><p className={soft}>{compared}</p>{meant}</div>{rows}</div>
            </details> : <section id="how" aria-labelledby="how-title" className="scroll-mt-20">
                <h2 id="how-title" className={tileHead}>How FinGence checked</h2>
                <div className="mt-4 grid gap-x-16 gap-y-5 @[60rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"><div><p className={soft}><b className="font-semibold text-[var(--ink)]">{passed}.</b> {compared}</p>{t.high ? meant : null}</div><div>{t.high ? null : <ConfidenceCard context={c} className="mb-8" />}{rows}</div></div>
            </section>}
        </Sheet>
        {/* No longer open, and it was a person who said so: the way back to it. */}
        <Told c={c} />
        <footer className="mt-6"><SourceStrip context={c} /></footer>
    </div>;
}

/** The counts as one row of tiles: the work that is ready for a person, which opens to its list, and what FinGence found, each a way to where it is shown. */
function Counts({ t, guide }: { t: Today; /** Fin's tile at the end of the row, two columns wide. */ guide?: ReactNode }) {
    const { entries } = t, found = t.settled.filter(s => s.kind !== 'drafted'), checks = entries?.groups.filter(g => g.check).length ?? 0;
    /** Twelve columns for the entries and up to three counts, the first of them the largest. */
    const rows: Record<number, Wide[]> = guide ? { 1: [10], 2: [6, 4], 3: [4, 3, 3], 4: [4, 2, 2, 2] } : { 1: [12], 2: [6, 6], 3: [4, 4, 4], 4: [4, 4, 2, 2] };
    const wide = rows[found.length + (entries ? 1 : 0)] ?? rows[4], widths = entries ? wide.slice(1) : found.length === 3 && !guide ? [6, 3, 3] as Wide[] : wide;
    // The one that may have been paid already is named: readers took "1 to check first" for a detail. What waits is never one of the entries counted above it.
    const first = checks === 1 ? entries?.groups.find(g => g.check && g.what.startsWith('1 '))?.what.slice(2) : undefined;
    const say = [checks ? first ? `Check the ${first} first` : `${checks} to check first` : '', entries?.waiting ? `${entries.waiting} more ${entries.waiting === 1 ? 'waits' : 'wait'}` : '', 'Nothing is posted'].filter(Boolean).map(x => `${x}.`).join(' ');
    return <>
        {entries ? <details id="entries" data-fold="" className={`group scroll-mt-20 p-0! ${spanOf(wide[0])}`}>
            <summary className="flat-blue flex h-full cursor-pointer flex-col px-[1.125rem] py-4 focus-visible:-outline-offset-8 focus-visible:outline-[var(--on-deep)] group-open:h-auto sm:px-[1.625rem] sm:py-6">
                <h2><Fig>{String(entries.count)}</Fig> <span className="fig-say">{entries.title.replace(/^\d+ /, '')}</span></h2>{' '}
                <span className="mt-1.5 block text-pretty text-[16px] leading-snug">{say}</span>
                <span className="mt-auto block pt-5 print:hidden"><span className={button}><span className="group-open:hidden">Open list</span><span className="hidden group-open:inline">Close list</span></span></span>
            </summary>
            <div className="border-t-[3px] border-[var(--line)] px-[1.125rem] pb-6 pt-5 sm:px-[1.625rem]">
                <p className={`${soft} max-w-[70ch]`}>Your books miss these or differ from the bank. Nothing is posted.</p>
                <ul className="mt-2">{entries.groups.map(g => <li key={g.what + g.how} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-[var(--border)] py-3.5">
                    <div className="min-w-0"><p className="text-[18px] font-bold leading-snug">{g.what}</p><p className="text-[15px] text-[var(--muted)]">{g.how}</p></div>
                    <p className="shrink-0 whitespace-nowrap text-[20px] font-bold tabular-nums">{g.amount}</p>
                    {g.check ? <p className="col-span-2 text-pretty text-[15px] leading-snug">{g.check}</p> : null}
                </li>)}</ul>
                {entries.waiting ? <p className={`${soft} mt-3`}>{entries.waits}</p> : null}
                <div className="mt-5"><Link href="/reconciliation#reconciliation-outcome" className={button}>See each reason</Link></div>
            </div>
        </details> : null}
        {found.map((s, i) => { const To = s.href.startsWith('#') ? 'a' : Link; return <To key={s.label} href={s.href} className={`group relative block focus-visible:-outline-offset-8 ${s.kind === 'waiting' ? 'flat-cyan focus-visible:outline-[var(--on-bright)]' : 'hover:bg-[var(--press-hover)]! hover:text-[var(--on-press)]'} ${spanOf(widths[i], found.length % 2 === 0 || i > 0)}`}>
            <ArrowUpRight aria-hidden="true" size={22} strokeWidth={2.5} className="absolute right-3.5 top-3.5 opacity-50 group-hover:opacity-100 print:hidden" /><Fig>{s.value}</Fig> <span className="fig-say">{s.label}</span>
        </To>; })}
        {guide}
    </>;
}

/** Money in and out as two bars on one scale. The amount stands inside its bar, or after it where the bar is too short for that. */
function Bar({ tone, label, value, of }: { tone: string; label: string; value: string; of: number }) {
    const inside = of >= 0.62;
    return <div className="flex max-h-28 min-h-14 flex-1 items-stretch gap-3"><div className={`${tone} flex min-w-3 items-center justify-between gap-3 text-[17px] font-bold ${inside ? 'px-3.5' : ''} print:px-0`} style={{ width: `${Math.max(of * 100, 2)}%` }}>{inside ? <><dt>{label}</dt> <dd className="tabular-nums">{value}</dd></> : null}</div>{inside ? null : <div className="self-center text-[17px] font-bold leading-tight"><dt>{label}</dt> <dd className="tabular-nums">{value}</dd></div>}</div>;
}

/** What came in, cut into what it became: as wide as its share, and on a phone one under the other. */
function Went({ parts, woven }: { parts: NonNullable<Today['went']>; woven: Today['woven'] }) {
    const kind = kindsOf(woven);
    return <ul className="mt-4 flex flex-1 gap-[3px] border-[3px] border-[var(--line)] bg-[var(--line)] @max-[40rem]:flex-col print:flex-col print:border-0 print:bg-transparent">{parts.map(p => <li key={p.name} title={p.name} data-of={p.name} data-kind={p.kept ? undefined : kind(p.name)} className={`min-w-0 overflow-hidden py-2.5 ${p.percent < 15 ? 'px-3 @[40rem]:px-2' : 'px-3'} @max-[40rem]:flex @max-[40rem]:items-baseline @max-[40rem]:justify-between @max-[40rem]:gap-4 @[40rem]:min-h-28 @[40rem]:min-w-min @[40rem]:grow-(--of) @[40rem]:basis-0 print:flex print:justify-between ${p.kept ? KEPT : BLOCK[kind(p.name)]}`} style={{ '--of': p.percent } as CSSProperties}>
        <b className={`block text-[22px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums ${p.percent < 15 ? '' : '@[40rem]:text-[28px]'}`}>{p.percent.toFixed(1)}%</b> <span className="block text-[15px] font-semibold leading-tight">{p.name}</span>
    </li>)}</ul>;
}

/** Every check as a dot: full where it passed, a ring where its step did not run, a square with a cross where it failed. The words under it say the same. */
function Dots({ passed, failed, unrun }: { passed: number; failed: number; unrun: number }) {
    if (passed + failed + unrun > 240) return null;
    const dots = [...Array<'failed'>(Math.max(0, failed)).fill('failed'), ...Array<'unrun'>(unrun).fill('unrun'), ...Array<'passed'>(passed).fill('passed')];
    return <span aria-hidden="true" className="grid grid-cols-[repeat(18,minmax(0,1fr))] gap-1 sm:gap-1.5 lg:grid-cols-9">{dots.map((d, i) => <svg key={i} viewBox="0 0 20 20" className="w-full">{d === 'failed' ? <path d="M3 3l14 14m0-14l-14 14" stroke="var(--ink)" strokeWidth="5" /> : <circle cx="10" cy="10" r={d === 'passed' ? 9 : 8} fill={d === 'passed' ? 'var(--done)' : 'none'} stroke={d === 'passed' ? undefined : 'var(--muted)'} strokeWidth="3" />}</svg>)}</span>;
}

function Told({ c }: { c: ProcessingContext }) {
    const told = c.outputs.anomalyResolution?.items.flatMap(a => a.explained ? [{ payee: a.row.counterparty || a.row.description, by: a.explained.by }] : []) ?? [];
    return told.length ? <p data-told-normal={told.length} className="card mt-[-3px] text-[16px] leading-snug"><Link href="/anomalies#anomalies-explained" className="group flex min-h-14 items-center gap-3 px-4 py-2 hover:underline sm:px-6"><Check aria-hidden="true" size={22} strokeWidth={3} className="shrink-0" /><span className="min-w-0 flex-1">{told.length === 1 ? `${told[0].payee} is normal, says ${told[0].by}.` : `The team says that ${told.length} payments are normal.`}</span><ArrowRight aria-hidden="true" size={18} className="shrink-0" /></Link></p> : null;
}

const Key = ({ kind, children }: { kind: StitchKind; children: ReactNode }) => <li className="flex items-center gap-2"><Stitch kind={kind} size={20} />{children}</li>;

/** How many cards have room beside each other on the band: up to three. In narrow ones a sentence broke into five lines, so a phone has one payment in a row. */
export const cardsIn = (room: number) => Math.max(1, Math.min(3, Math.floor((room + 12) / 312)));
/** How many stand on the band at all: as many as fit beside each other, or three under each other. The rest are counted, with the way to them. */
const FIRST = 3;

/** What is open is the first thing under the headline, in coral and as wide as the page: the first few, most serious first, and before them how many more there are. */
export function Band({ open, currency, start = 1200, still, words, children }: { currency: string; /** The room before it is measured. */ start?: number; open: Open[]; still: boolean; /** What Fin says on its round. */ words: ReactNode; children: (o: Open, row?: boolean) => ReactNode }) {
    const band = useRef<HTMLDivElement>(null), [room, setRoom] = useState(start), columns = cardsIn(room), rows = columns === 1 && open.length > 1, here = open.slice(0, rows ? FIRST : columns), rest = open.slice(here.length);
    // What to do is often the same for all of them. Then it is said once, under them.
    const same = rows && here.every(o => o.needs === here[0].needs);
    useLayoutEffect(() => {
        const element = band.current;
        if (!element) return;
        const fit = () => setRoom(element.clientWidth), observer = new ResizeObserver(fit);
        fit(); observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return <div ref={band} data-needs-band="" className={open.length ? 'wide-ground selvedge flat-coral [--ground:var(--need)] print:pb-0' : undefined}>
        {words ? <div className="pt-4">{words}</div> : null}
        {rest.length ? <div className="border-b-[3px] border-[var(--need-edge)] py-3"><More open={rest} shown={here.length} /></div> : null}
        {/* The blocks end at the same height. Fin stands in a row of its own above them, so no block grows when it comes. */}
        {rows ? <><ul aria-label="Needs you" className={`print:break-inside-avoid ${still ? '' : 'rise-in'}`}>{here.map(o => <li key={o.id} className="border-t-[3px] border-[var(--need-edge)] py-4 first:border-t-0">
            <FinStands at={o.item} /><Row open={o} currency={currency} same={same} />{children(o, true)}
        </li>)}</ul>{same ? <p className="border-t-[3px] border-[var(--need-edge)] py-4 text-pretty text-[17px] font-medium leading-snug">{here[0].needs}</p> : null}</>
        : here.length ? <ul aria-label="Needs you" className={`grid grid-rows-[auto_1fr] print:break-inside-avoid ${still ? '' : 'rise-in'}`} style={{ gridTemplateColumns: `repeat(${here.length}, minmax(0, 1fr))` }}>{here.map(o => <li key={o.id} className="row-span-2 grid grid-rows-subgrid border-l-[3px] border-[var(--need-edge)] px-4 first:border-l-0 first:pl-0 last:pr-0 @[46rem]:px-7"><div><FinStands at={o.item} /></div>{children(o)}</li>)}</ul> : null}
    </div>;
}

/** One open payment as a row, for a phone: who and how much beside each other, then when, and what to do in one piece. */
function Row({ open: o, currency, same }: { open: Open; currency: string; /** What to do is the same for all, and stands under them. */ same: boolean }) {
    return <Link href={o.href} className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 focus-visible:outline-[var(--on-need)]">
        <span className="text-balance text-[20px] font-bold leading-tight tracking-[-0.02em]">{o.payee}</span>{' '}
        <span className="whitespace-nowrap text-right text-[24px] font-extrabold leading-none tracking-[-0.04em] tabular-nums"><span className="text-[14px] font-bold tracking-normal">{currency}</span> {o.amount}</span>{' '}
        <span className="text-[15px] font-medium">{o.date}</span>{' '}
        <span className="flex min-h-7 items-center justify-end gap-1.5 text-[16px] font-bold underline decoration-2 underline-offset-4 print:hidden">See details<ArrowRight aria-hidden="true" size={18} /></span>
        {same ? null : <span className="col-span-2 mt-1 block text-pretty text-[16px] leading-snug">{o.needs}</span>}
    </Link>;
}

/** One open payment: who, how much, what to do, and what a person can do about it (`children`). Alone it is one row as wide as the page. */
function Tag({ open: o, currency, alone, children }: { open: Open; currency: string; alone: boolean; children: ReactNode }) {
    const row = alone ? '@[56rem]:grid @[56rem]:grid-cols-[auto_minmax(0,1fr)_auto] @[56rem]:items-center @[56rem]:gap-x-10' : '';
    return <div className="@container flex min-w-0 flex-col py-5 @[46rem]:py-6">
        <Link href={o.href} className={`group flex flex-1 flex-col focus-visible:outline-[var(--on-need)] ${row}`}>
            <span className={`block min-w-0 ${alone ? '@[56rem]:col-start-2 @[56rem]:row-start-1 @[56rem]:self-end' : ''}`}><span className="block text-[15px] font-medium leading-snug">{o.date}</span> <span className="block text-[20px] font-bold leading-tight tracking-[-0.02em] @[24rem]:text-[25px]">{o.payee}</span></span>{' '}
            <span className={`mt-1 flex flex-wrap items-baseline gap-x-[0.2em] text-[27px] font-extrabold leading-none tracking-[-0.045em] tabular-nums @[16rem]:text-[36px] ${alone ? '@[24rem]:text-[46px] @[56rem]:row-span-2 @[56rem]:row-start-1 @[56rem]:mt-0 @[56rem]:text-[58px]' : ''}`}><span className="text-[0.4em] font-bold tracking-normal">{currency}</span> <span className="whitespace-nowrap">{o.amount}</span></span>{' '}
            <span className={`mt-2 block text-pretty text-[16px] leading-snug ${alone ? '@[56rem]:col-start-2 @[56rem]:row-start-2 @[56rem]:mt-1 @[56rem]:self-start @[56rem]:text-[17px]' : ''}`}>{o.needs}</span>{' '}
            <span className={`mt-auto block pt-4 print:hidden ${alone ? '@[56rem]:col-start-3 @[56rem]:row-span-2 @[56rem]:row-start-1 @[56rem]:mt-0 @[56rem]:pt-0' : ''}`}><span className={`${nextButton} w-full whitespace-nowrap px-3`}>See details<ArrowRight aria-hidden="true" size={20} className="transition-transform group-hover:translate-x-1 @max-[13rem]:hidden" /></span></span>
        </Link>
        {children}
    </div>;
}

/** Before the cards: that these are only the first, how many more there are, and the pages that list them. */
function More({ open, shown }: { open: Open[]; shown: number }) {
    const places = [['/anomalies', 'Anomalies'], ['/reconciliation', 'Reconciliation']].flatMap(([href, name]) => { const n = open.filter(o => o.href === href).length; return n ? [{ href, name, n }] : []; });
    return <p className="text-[16px] font-medium leading-relaxed">{shown === 1 ? 'The first is' : `The first ${inWords(shown).toLowerCase()} are`} here. {open.length} more {open.length === 1 ? 'needs' : 'need'} you{places.length === 1 ? ', ' : ': '}{places.map((p, i) => <span key={p.href}>{i ? ' and ' : ''}{places.length === 1 ? '' : `${p.n} `}on <Link href={p.href} className={`${link} -my-2.5 inline-block py-2.5`}>{p.name}</Link></span>)}</p>;
}

const STATE = { done: <Check size={17} strokeWidth={2.5} className="text-[var(--good)]" />, 'set-aside': <TriangleAlert size={17} className="text-[var(--warn)]" />, 'not-run': <CircleSlash size={17} className="text-[var(--muted)]" />, doing: null, waiting: null };
function Stage({ line }: { line: TraceLine }) {
    return <li className="grid grid-cols-[20px_1fr_auto] items-baseline gap-3 border-b border-[var(--border)] py-3 text-[16px] first:pt-1 last:border-0">
        <span aria-hidden="true" className="translate-y-0.5">{STATE[line.state]}</span>
        <span>{line.text}<span className="sr-only">{line.state === 'done' ? ', passed' : line.state === 'set-aside' ? ', set aside' : ', not run'}</span>{line.state !== 'done' && line.detail ? <span className="mt-0.5 block text-[15px] text-[var(--muted)]">{line.detail}</span> : null}</span>
        {line.checks?.total ? <span className="whitespace-nowrap text-[15px] tabular-nums text-[var(--muted)]">{line.checks.passed} of {line.checks.total}</span> : null}
    </li>;
}
