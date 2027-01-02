'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { button, primaryButton } from '@/components/demo/shared';
import { Journey } from '@/components/showcase/journey';
import { colour, LOOK } from '@/components/woven/cloth';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import type { Showcase } from '@/lib/showcase';
import { SAMPLE_FILES } from '@/lib/showcase/files';
import { layOut, type Strand } from '@/lib/woven/layout';
import { sheetsOf } from '@/lib/woven/sheets';
import { clothSummary } from '@/lib/woven/words';

/** Read and check the fictional files here, in the visitor's browser. The engine loads only after the page has. */
async function checkSample(): Promise<Run> {
    const [{ processDocuments }, { readShowcase }, ...documents] = await Promise.all([import('@/lib/demo/pipeline'), import('@/lib/showcase'), ...SAMPLE_FILES.map(async name => {
        const response = await fetch(`/demo/${name}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return { name, bytes: new Uint8Array(await response.arrayBuffer()), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const };
    })]);
    const context = await processDocuments(documents), shown = readShowcase(context);
    if (!shown) throw new Error('The sample did not finish.');
    return { context, shown };
}

type Run = { context: ProcessingContext; shown: Showcase };
const WITH_ACCOUNT = [
    ['History', 'Runs are saved with their documents and open again with the same figures. When storage is full, a run is kept without its documents and can’t be opened again.'],
    ['AI report', 'A longer report in plain words. AI writes the sentences, and code fills in and checks every figure.'],
    ['Roles', 'Finance users process documents. Admins invite people, pause processing and see how each run went.'],
    ['Your data', 'A plain notice says what is kept, where, for how long, who can see it and what AI is sent.'],
] as const;

const wrap = 'mx-auto w-full max-w-[1240px] px-4 sm:px-8 lg:px-12', heading = 'text-balance text-[30px] font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-[40px]';
/** A section of the page, and an inset in one: the tones come from the class `card` (app/globals.css). */
const section = 'card rounded-3xl px-4 py-5 sm:p-7 lg:p-9', inset = 'rounded-2xl bg-[var(--surface)] p-4 sm:p-6';
const soft = 'text-[var(--muted)]', moving = 'duration-[1100ms] ease-[cubic-bezier(0.45,0,0.2,1)] motion-reduce:transition-none';
/** The cloth's height for this sample, kept free while it loads so nothing below it jumps. */
const ROOM = 378;

/** `signIn`: whether people sign in here. Without sign-in the app itself is the demo, so the link opens that. */
export function Welcome({ signIn }: { signIn: boolean }) {
    const [run, setRun] = useState<Run | null>(null), sample = run?.shown ?? null, [failed, setFailed] = useState(false), [met, setMet] = useState(false), [at, setAt] = useState<string | null>(null);
    const reason = useRef<HTMLDivElement>(null);
    useEffect(() => { let live = true; checkSample().then(r => { if (live) setRun(r); }, () => { if (live) setFailed(true); }); return () => { live = false; }; }, []);
    const now = sample?.differences.find(d => d.id === at) ?? sample?.differences[1] ?? sample?.differences[0], found = met && sample;
    const pick = (id: string) => {
        setAt(id);
        // On a phone the reason stands above the list, so bring it back into view.
        if (window.matchMedia('(max-width: 819px)').matches) requestAnimationFrame(() => reason.current?.scrollIntoView({ block: 'start', behavior: 'instant' }));
    };
    const status = failed ? 'The sample could not be loaded. Reload the page to try again.' : !sample ? 'Reading the sample…'
        : met ? `${sample.both} are on both sides. ${sample.differences.length} are not, and each one has a reason.` : `${sample.bankRecords} bank records, ${sample.bookEntries} entries in the books.`;
    // A plain link on purpose: the app behind it starts with a full load, so nothing of this page stays in its way.
    const way = signIn ? { href: '/sign-in', label: 'Sign in' } : { href: '/', label: 'Open the demo' };

    return <div className="min-h-dvh overflow-x-clip text-[17px] leading-relaxed text-[var(--ink)]">
        {/* The band says what this is and has the one thing to press, as on every page inside. */}
        <header data-place="today" className="wide-ground selvedge dyed [--ground:var(--place)]">
            <div className={wrap}>
                <div className="flex items-center justify-between py-4">
                    <span className="flex items-center gap-3 text-xl font-bold"><Image src="/branding/FinGence_Mark_96.png" width={36} height={36} alt="" unoptimized priority className="size-9 rounded-lg bg-[var(--brand-solid)] p-0.5" />FinGence</span>
                    <a href={way.href} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{way.label}</a>
                </div>
                <div className="grid gap-x-16 gap-y-5 pb-8 pt-5 sm:pt-8 min-[820px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] min-[820px]:items-end lg:pb-10">
                    <h1 className="text-balance text-[38px] font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-[48px] xl:text-[64px]">Your bank and your books should agree. <span className="block">See where they don’t.</span></h1>
                    <div>
                        <p className="max-w-[48ch]">FinGence reads a bank statement and a cash ledger, gives the reason for every difference it can explain, and ends with a report you can check. Try it on one month of a made-up restaurant.</p>
                        <button type="button" onClick={() => setMet(m => !m)} disabled={!sample} className={`${primaryButton} mt-5 min-h-14 px-7 text-lg!`}>{met ? 'Pull them apart' : 'Check March'}</button>
                        <p role="status" className="mt-3 min-h-[3em] font-semibold leading-normal">{status}</p>
                    </div>
                </div>
            </div>
        </header>
        <main className={`${wrap} pb-10 pt-8 sm:pb-16`}>
            <section aria-label="One month, on both sides" className={section}>
                <TwoSheets sample={sample} met={met} at={now?.id ?? null} pick={pick} />
                <p className={`mt-4 text-[15px] leading-normal ${soft}`}>Each shape is one payment or receipt. Wider means more money, and each colour is a kind of spending or income. Two halves a day or two apart are the same payment, dated differently by each side.</p>
                {found && now ? <div className="mt-6 grid items-start gap-x-8 gap-y-4 min-[820px]:grid-cols-2 lg:mt-8">
                    <div ref={reason} role="region" aria-label="The difference you chose" aria-live="polite" className={`${inset} scroll-mt-3 min-[820px]:order-2 min-[820px]:sticky min-[820px]:top-4`}>
                        <p className={soft}>{now.who}</p>
                        <h2 className="mb-3 mt-1 text-[26px] font-bold leading-tight tracking-[-0.02em]">{now.title}</h2>
                        <dl className="tabular-nums">{([['Bank', now.bank], ['Books', now.books]] as const).map(([side, says]) => <div key={side} className="flex justify-between gap-6 border-b border-[var(--border)] py-2.5"><dt>{side}</dt><dd className="text-right font-semibold">{says}</dd></div>)}</dl>
                        <p className="mt-4">{now.reason}</p>
                    </div>
                    <ul aria-label="What is not on both sides">{sample.differences.map(d => <li key={d.id} className="border-b border-[var(--border)] last:border-0"><button type="button" aria-pressed={d.id === now.id} onClick={() => pick(d.id)}
                        className={`grid min-h-12 w-full grid-cols-[4rem_minmax(0,1fr)_auto] items-baseline gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[var(--brand-soft)] ${d.id === now.id ? 'bg-[var(--brand-soft)] font-semibold' : ''}`}>
                        <span className={`text-[15px] ${soft}`}>{d.day}</span><span>{d.who}</span><span className="tabular-nums">{d.gap}</span></button></li>)}</ul>
                </div> : null}
            </section>

            <section aria-labelledby="journey" className="pt-12 lg:pt-20">
                <h2 id="journey" className={heading}>From your documents to the report</h2>
                <p className={`mt-3 max-w-[60ch] ${soft}`}>The same month, all the way through. Every result below comes from the run that just happened in your browser.</p>
                <Journey sample={sample} context={run?.context ?? null} meet={() => { setMet(true); document.getElementById('cloth')?.scrollIntoView({ block: 'center' }); }} />
            </section>

            {signIn ? <section className="pt-12 lg:pt-20">
                <h2 className={heading}>What comes with an account</h2>
                <dl className={`${section} mt-6 grid gap-3 min-[820px]:grid-cols-2 sm:gap-4`}>{WITH_ACCOUNT.map(([name, says]) => <div key={name} className={inset}><dt className="mb-1 text-xl font-bold">{name}</dt><dd className={soft}>{says}</dd></div>)}</dl>
            </section> : null}

            <section className="pt-12 lg:pt-20">
                <h2 className={heading}>AI can suggest. Only code can decide a figure.</h2>
                <div className={`${section} mt-6`}>
                    <div className="grid gap-3 min-[820px]:grid-cols-2 sm:gap-4">
                        <div className={inset}><h3 className="mb-1 text-xl font-bold">What AI may do</h3><p className={soft}>Suggest how an unfamiliar document is laid out. Put checked results into plain words. Answer questions about them.</p></div>
                        <div className={inset}><h3 className="mb-1 text-xl font-bold">What code must do</h3><p className={soft}>Check every amount, match the records and fill in every figure. If something can’t be checked, it is set aside with the reason, never guessed.</p></div>
                    </div>
                    <p className={`mt-5 max-w-[80ch] ${soft}`}><strong className="text-[var(--ink)]">What FinGence won’t do:</strong> report profit or a balance sheet, give investment, loan, tax or legal advice, or call a payment fraud. A marked payment is a reason to look.</p>
                </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-4 pt-10">
                <p className="max-w-[60ch]">{signIn ? <strong>FinGence is being tested, and access is by invitation. </strong> : null}The sample above is open to everyone. It runs in your browser and saves nothing. {signIn ? 'With an account' : 'In the demo'}, use test files only, never confidential or real financial documents.</p>
                <a href={way.href} className={`${button} min-h-12 px-6 text-base!`}>{way.label}</a>
            </div>
        </main>
    </div>;
}

/** Two sheets of the same month, the bank's over the books'. Once they meet they are one cloth, and what does not fit is ringed. */
function TwoSheets({ sample, met, at, pick }: { sample: Showcase | null; met: boolean; at: string | null; pick: (id: string) => void }) {
    const frame = useRef<HTMLDivElement>(null), [width, setWidth] = useState(960);
    useLayoutEffect(() => {
        const element = frame.current;
        if (!element) return;
        const fit = () => setWidth(Math.max(240, Math.round(element.getBoundingClientRect().width)));
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const drawn = useMemo(() => { if (!sample) return null; const cloth = layOut(sample.woven, width); return { cloth, sheets: sheetsOf(cloth) }; }, [sample, width]);
    const height = drawn?.cloth.height ?? ROOM, fade = `transition-opacity duration-500 motion-reduce:transition-none ${met ? 'delay-[900ms]' : ''}`;
    const threads = (strands: Strand[]) => strands.map(s => <path key={`${s.thread}${s.look}`} d={s.d} stroke={colour(s.thread)} strokeWidth={drawn!.cloth.pitch * LOOK[s.look][0]} opacity={LOOK[s.look][1]} />);
    const svg = { 'aria-hidden': true, width: '100%', height, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', fill: 'none' } as const;
    const label = `font-semibold leading-tight transition-opacity duration-300 motion-reduce:transition-none ${met ? 'opacity-0' : ''}`;
    const warp = drawn ? <path d={drawn.cloth.warp} stroke="var(--warp)" strokeWidth={drawn.cloth.pitch * 0.4} /> : null;
    return <div className="flex gap-[18px]">
        <div aria-hidden="true" className="relative hidden w-[118px] shrink-0 min-[820px]:block">
            <p className={`absolute left-0 top-0 ${label}`}>What the bank recorded</p><p className={`absolute left-0 top-[57%] ${label}`}>What the books say</p>
            {drawn?.cloth.groups.map(g => <span key={g.name} className={`absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-2 text-sm ${soft} ${fade} ${met ? '' : 'opacity-0'}`} style={{ top: g.y }}>{g.name}<span className="h-3 w-1 shrink-0 rounded-md" style={{ background: colour(g.thread) }} /></span>)}
        </div>
        <div className="min-w-0 flex-1">
            <p aria-hidden="true" className={`h-8 text-[15px] min-[820px]:hidden ${label}`}>What the bank recorded</p>
            <div ref={frame} id="cloth" className="relative" style={{ height }}>
                {sample ? <p className="sr-only">{clothSummary(sample.woven)}</p> : null}
                {drawn ? <>
                    <svg {...svg} className={`absolute inset-0 origin-top transition-transform ${moving} ${met ? '' : 'scale-y-[.43]'}`}>{warp}{threads(drawn.sheets.bank)}</svg>
                    <svg {...svg} className={`absolute inset-0 origin-bottom transition-transform ${moving} ${met ? '' : 'scale-y-[.43]'}`}>{warp}{threads(drawn.sheets.books)}<g className={`${fade} ${met ? 'opacity-0' : ''}`}>{threads(drawn.sheets.replaced)}</g></svg>
                    <svg {...svg} className={`absolute inset-0 ${fade} ${met ? '' : 'opacity-0'}`}>{threads(drawn.sheets.prepared)}</svg>
                    <p aria-hidden="true" className={`absolute left-0 top-1/2 -translate-y-1/2 text-[15px] min-[820px]:hidden ${label}`}>What the books say</p>
                    {/* The list below holds the same choices for the keyboard and a screen reader. */}
                    {met ? <div aria-hidden="true" className="hang-in">{sample!.differences.map(d => {
                        const m = drawn.cloth.marks.find(x => x.stitch.id === d.id)!, size = Math.max(30, 2 * (Math.max(m.half, m.wide) + 6));
                        return <button key={d.id} type="button" tabIndex={-1} onClick={() => pick(d.id)} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${d.id === at ? 'border-4 border-[var(--brand)]' : 'border-2 border-[var(--ink)]'}`} style={{ left: m.x, top: m.y, width: size, height: size }} />;
                    })}</div> : null}
                </> : null}
            </div>
        </div>
    </div>;
}
