'use client';

/**
 * Today: the first page, and the same for everyone. It opens with the one thing to know, shows the run as cloth with what is
 * open hanging from it, then what was settled, the cash, the months and how it was all checked.
 *
 * Every figure and every claim comes from lib/today. Nothing here can be approved or changed: the page shows what FinGence
 * concluded and links to where the detail is.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Check, CircleSlash, FileDown, ListChecks, SearchCheck, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useFace, useFinOpen } from '@/components/fin/fin';
import { AssistantFace } from '@/components/fin/mascot';
import { MonthEndCheck } from '@/components/fin/month-end';
import { FinReview } from '@/components/fin/review';
import { CashLine } from '@/components/woven/cash-line';
import { Cloth } from '@/components/woven/cloth';
import { PageThread } from '@/components/woven/page-thread';
import { Stitch } from '@/components/woven/stitch';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { traceOf, type TraceLine } from '@/lib/fin/narrate';
import { inWords, readToday, type Open, type Today } from '@/lib/today';
import { HOLE } from '@/lib/woven/layout';
import type { StitchKind } from '@/lib/woven/stitches';
import { CONFIDENCE_DEFINITION, ConfidenceCard } from './confidence';
import { button, Flow, primaryButton, SourceStrip, Unavailable } from './shared';
import { NeedsYou } from './signal';
import { Handling } from '@/components/workspace/handling';

/** Runs whose cloth has been woven on screen: it plays once for each, not every time you come back to this page. */
const woven = new WeakSet<ProcessingContext>();

export function TodayPage({ c }: { c: ProcessingContext }) {
    const t = useMemo(() => readToday(c), [c]);
    return t ? <Shown key={c.processingId} c={c} t={t} /> : <Unavailable title="Nothing to show yet" detail="This run has no compared records." action={{ href: '/data', label: 'Open Documents' }} />;
}

const link = 'font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] decoration-2 underline-offset-4 hover:decoration-[var(--brand)]';
const soft = 'text-pretty text-[16px] leading-relaxed text-[var(--muted)]';

function Shown({ c, t }: { c: ProcessingContext; t: Today }) {
    const [still] = useState(() => woven.has(c)), face = useFace(), fin = useFinOpen(), tags = new Map(t.open.map(o => [o.id, o])), n = t.open.length, { cash, entries, months } = t;
    useEffect(() => { woven.add(c); }, [c]);
    return <PageThread className="@container">
        <header className="wide-ground selvedge dyed pb-9 pt-2 [--ground:var(--place)]">
            {/* The top bar says this on a screen. */}
            <p className="mb-2 hidden text-[14px] font-bold text-[var(--brand)] print:block">{t.business} · {t.period} · {t.currency}</p>
            <h1 className="max-w-[22ch] text-balance text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] @[46rem]:max-w-none @[46rem]:text-[46px]">{t.headline}</h1>
            <div className="mt-5 flex flex-col gap-x-12 gap-y-5 @[60rem]:flex-row @[60rem]:items-center @[60rem]:justify-between">
                <div className="flex max-w-[620px] items-center gap-4">
                    {/* There is one Fin: while it is open beside the page, it is not here too. */}
                    {fin.open ? null : <AssistantFace size={76} mood={face} onBand />}
                    <p className={soft}>FinGence checked <Link href="/transactions" className={link}>{t.compared.bank} bank records</Link> against {t.compared.books} entries in your books. {t.compared.both} are on both sides{entries ? <>, and <a href="#entries" className={link}>{entries.count} {entries.count === 1 ? 'entry is' : 'entries are'} prepared</a></> : null}. {n === 0 ? t.notes.length ? '' : 'Nothing hangs loose.' : n === 1 ? 'One hangs below.' : `${inWords(n)} are open, shown below.`}</p>
                </div>
                <ul aria-label="How to read the cloth" className="flex shrink-0 flex-wrap gap-x-6 gap-y-1.5 text-[14px] text-[var(--muted)] @[60rem]:flex-col">
                    <Key kind="agrees">Bank and books agree</Key><Key kind="loose">Only the bank has it</Key><Key kind="waiting">Only the books have it</Key>{t.woven.counts.apart ? <Key kind="apart">Not compared</Key> : null}
                </ul>
            </div>
        </header>
        {t.notes.length ? <div className="mt-11"><NeedsYou items={t.notes} heading="Check first" /></div> : null}
        <FinReview c={c} open={n} />
        <MonthEndCheck c={c} open={n} />
        <Cloth className="pt-9 [.selvedge+&]:pt-0" woven={t.woven} still={still} hang={{ ids: t.open.map(o => o.id), tag: id => <><Tag open={tags.get(id)!} /><Handling processingId={c.processingId} item={tags.get(id)!.item} about={tags.get(id)!.payee} className="rounded-b-xl border-2 border-t-0 border-[var(--need-edge)] bg-[var(--surface)] px-3.5 py-1.5 @container" /></>, more: ids => <More open={ids.map(id => tags.get(id)!)} />, beside: <Settled t={t} /> }} />

        {entries ? <Part id="entries" kind="drafted" title={entries.title} figure={<ul>{entries.groups.map(g => <li key={g.what + g.how} className="flex items-center gap-4 border-b border-[var(--border)] py-4 first:pt-0 last:border-0 @[60rem]:first:pt-1">
            <Stitch kind="drafted" size={28} className="text-[var(--brand)]" />
            <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold">{g.what}</p><p className="text-[14px] text-[var(--muted)]">{g.how}</p></div>
            <p className="shrink-0 whitespace-nowrap text-[17px] font-semibold tabular-nums">{g.amount}</p>
        </li>)}</ul>}>
            <p className={soft}>Your books miss these or differ from the bank, so FinGence prepared them from stated rules. Nothing is posted. {entries.waiting ? `${inWords(entries.waiting)} more ${entries.waiting === 1 ? 'waits for its account' : 'wait for their account'}.` : ''}</p>
            <div className="mt-5"><Link href="/reconciliation#reconciliation-outcome" className={button}>See each one and its reason</Link></div>
        </Part> : null}

        <Part id="cash" kind="agrees" title={cash.title} figure={<CashLine line={cash.line} />}>
            <p className={soft}>{cash.closing ? `The bank had this on ${cash.closing.date}. ${t.high ? 'Everything here has passed through it, so recording the entries does not move this figure.' : ''}` : `This is how much more came in than went out, ${/ to /.test(t.period) ? 'from' : 'in'} ${t.period}.`}</p>
            <p className="mt-5 whitespace-nowrap text-[40px] font-extrabold leading-none tracking-[-0.03em] tabular-nums @[46rem]:text-[46px]"><span className="mr-2 text-[20px] font-semibold tracking-normal text-[var(--muted)]">{t.currency}</span>{cash.closing?.amount ?? cash.net}</p>
            <dl className="mt-6 grid grid-cols-[1fr_auto] text-[15px] [&>*]:border-t [&>*]:border-[var(--border)] [&>*]:py-2.5">
                <dt className="flex items-center gap-2"><Flow to="in" />Cash in</dt><dd className="text-right font-semibold tabular-nums">{cash.cashIn}</dd>
                <dt className="flex items-center gap-2"><Flow to="out" />Cash out</dt><dd className="text-right font-semibold tabular-nums">{cash.cashOut}</dd>
                {cash.closing ? <><dt>Net movement</dt><dd className="text-right font-semibold tabular-nums">{cash.net}</dd></> : null}
            </dl>
            <p className={`${soft} mt-3`}>{cash.next ? <>Planned for the end of {cash.next.month}: <b className="whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{cash.next.balance ?? `${cash.next.net} more`}</b>{cash.next.range ? <>, usually within <span className="whitespace-nowrap tabular-nums">{cash.next.range}</span> of it</> : null}.</> : cash.noPlan}</p>
            <div className="mt-5 flex flex-wrap gap-2.5"><Link href="/analytics" className={button}>See where it went</Link><Link href="/forecasting" className={button}>{cash.next ? 'See the plan' : 'Open Forecasting'}</Link></div>
        </Part>

        <Part id="months" kind={months?.list.some(m => m.state !== 'agrees') ? 'loose' : 'agrees'} title={months?.title ?? `The ${t.period} report is ready`} figure={months ? <ul className={`grid gap-x-3 gap-y-7 ${months.list.length > 4 ? 'grid-cols-4 @[46rem]:grid-cols-6' : 'grid-cols-3'}`}>{months.list.map(m => <li key={m.period} className={`text-center ${m.state === 'loose' ? '-my-2 rounded-xl bg-[var(--need)] py-2 text-[var(--on-need)] ring-2 ring-inset ring-[var(--need-edge)]' : ''}`}>
            <Stitch kind={m.state} size={44} className={`mx-auto ${m.state === 'agrees' ? 'text-[var(--good)]' : ''}`} />
            <p className="mt-1.5 text-[15px] font-semibold"><abbr title={m.name} className="no-underline">{m.name.slice(0, 3)}</abbr></p><p className={`text-[13px] ${m.state === 'loose' ? 'font-semibold' : 'text-[var(--muted)]'}`}>{m.word}</p>
        </li>)}</ul> : null}>
            <p className={soft}>{months?.detail} The report sets out the cash, the reconciliation, every unusual record and how it was all checked.</p>
            <div className="mt-5 flex flex-wrap gap-2.5"><Link href="/reports?print=1" className={primaryButton}><FileDown aria-hidden="true" size={17} />Download report</Link><Link href="/reports" className={button}>Open Reports</Link></div>
        </Part>

        <Part id="how" kind="agrees" title="How FinGence checked" figure={<>
            {t.high ? null : <ConfidenceCard context={c} className="mb-8" />}
            <ol>{traceOf(c.stages, false).map(line => <Stage key={line.id} line={line} />)}</ol>
        </>}>
            <p className={soft}>{t.checks.passed} of {t.checks.total} checks passed. Anything FinGence could not explain is flagged, never treated as fact.</p>
            {t.high ? <p className={`${soft} mt-3`}><b className="font-semibold text-[var(--ink)]">Processing confidence {t.confidence}.</b> {CONFIDENCE_DEFINITION}</p> : null}
        </Part>

        <footer className="mt-20 space-y-5 border-t border-[var(--border)] pt-5 text-[13px] text-[var(--muted)]">
            <p>Bank cash movement is not revenue, expenses or profit. FinGence names an account only when your books or the bank’s own wording prove it.</p>
            <SourceStrip context={c} />
        </footer>
    </PageThread>;
}

const Key = ({ kind, children }: { kind: StitchKind; children: ReactNode }) => <li className="flex items-center gap-2"><Stitch kind={kind} size={20} className="text-[var(--brand)]" />{children}</li>;

/** The shape of a tag: the two upper corners cut. */
const CUT = '[clip-path:polygon(24px_0,calc(100%-24px)_0,100%_24px,100%_100%,0_100%,0_24px)]';
/** One open record as a tag on its string: solid yellow, because it is the only thing here that asks for a person. */
function Tag({ open: o }: { open: Open }) {
    return <Link href={o.href} className="@container group block transition-transform hover:translate-y-0.5">
        <span className={`relative block bg-[var(--need-edge)] p-0.5 text-[var(--on-need)] ${CUT}`}><span className={`block bg-[var(--need)] px-3 pb-3 pt-[2.125rem] forced-colors:border-2 print:border-[1.5px] print:border-[var(--ink)] ${CUT} @[14rem]:px-4.5 @[14rem]:pb-3.5`}>
            <span aria-hidden="true" className="absolute left-1/2 size-3 -translate-x-1/2 rounded-full bg-[var(--on-need)]" style={{ top: HOLE - 6 }} />
            <span className="block text-[13px]">{o.date}</span>
            <span className="block text-[15px] font-semibold leading-snug @[14rem]:text-[17px]">{o.payee}</span>
            <span className="mt-1 block whitespace-nowrap text-[21px] font-bold tracking-[-0.02em] tabular-nums @[14rem]:text-[27px]">{o.amount}</span>
            <span className="mt-1.5 block text-[13px] leading-snug @[14rem]:text-[14px]">{o.needs}</span>
            <span className="mt-3 flex items-center justify-between gap-2 border-t-[1.5px] border-[var(--on-need)] pt-3 text-[14px] font-semibold">See the details<ArrowRight aria-hidden="true" size={16} className="transition-transform group-hover:translate-x-0.5" /></span>
        </span></span>
    </Link>;
}

/** What did not fit on the cloth, and the pages that list it. */
function More({ open }: { open: Open[] }) {
    const places = [['/anomalies', 'Anomalies'], ['/reconciliation', 'Reconciliation']].flatMap(([href, name]) => { const n = open.filter(o => o.href === href).length; return n ? [{ href, name, n }] : []; });
    return <p className="mt-5 text-[15px] text-[var(--muted)]">{open.length} more {open.length === 1 ? 'needs' : 'need'} you{places.length === 1 ? ', ' : ': '}{places.map((p, i) => <span key={p.href}>{i ? ' and ' : ''}{places.length === 1 ? '' : `${p.n} `}on <Link href={p.href} className={`${link} inline-flex min-h-11 items-center`}>{p.name}</Link></span>)}</p>;
}

function Settled({ t }: { t: Today }) {
    const row = (icon: ReactNode, label: string, value: string, href: string) => <li key={label} className="border-t border-[var(--border)]"><Link href={href} className="grid min-h-[52px] grid-cols-[28px_1fr_auto] items-center gap-3 py-1.5 pr-1 text-[16px] transition-colors hover:bg-[var(--surface-subtle)]"><span aria-hidden="true" className="grid place-items-center text-[var(--good)]">{icon}</span><span>{label}</span><b className="whitespace-nowrap font-semibold tabular-nums">{value}</b></Link></li>;
    return <div className="@container pt-11">
        <h2 className="mb-2.5 text-[20px] font-bold tracking-[-0.01em]">Settled without you</h2>
        <ul className="grid gap-x-10 @[40rem]:grid-cols-2 @[56rem]:grid-cols-3">
            {t.settled.map(s => row(s.kind ? <Stitch kind={s.kind} size={24} /> : <SearchCheck size={20} strokeWidth={1.75} />, s.label, s.value, s.href))}
            {row(<ShieldCheck size={20} strokeWidth={1.75} />, 'Processing confidence', t.confidence, '#how')}
            {row(<ListChecks size={20} strokeWidth={1.75} />, 'Checks passed', `${t.checks.passed} of ${t.checks.total}`, '#how')}
        </ul>
    </div>;
}

/** One part of the page: a heading fastened by its own stitch, what it means, and beside it the thing itself. */
function Part({ id, kind, title, children, figure }: { id: string; kind: StitchKind; title: string; children: ReactNode; figure: ReactNode }) {
    return <section id={id} aria-labelledby={`${id}-title`} className="relative mt-20 scroll-mt-20 @[60rem]:mt-28 @[60rem]:pl-32">
        <div className={`grid gap-x-16 gap-y-8 ${figure ? '@[60rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]' : ''}`}>
            <div className="min-w-0 max-w-[560px]">
                <div className="mb-3 flex items-start gap-3">
                    <span data-knot="" className="mt-0.5 shrink-0 @[60rem]:absolute @[60rem]:left-6"><Stitch kind={kind} size={30} className="text-[var(--brand)]" /></span>
                    <h2 id={`${id}-title`} className="text-balance text-[26px] font-bold leading-[1.15] tracking-[-0.02em] @[46rem]:text-[30px]">{title}</h2>
                </div>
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
