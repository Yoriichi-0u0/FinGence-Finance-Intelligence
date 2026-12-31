'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { ColleagueFace, MadeUp } from '@/components/comments/colleague';
import { button, primaryButton } from '@/components/demo/shared';
import { PastDrawn } from '@/components/drawn/past';
import { useFin, useFinOpen } from '@/components/fin/fin';
import { FinHere } from '@/components/fin/round';
import { Panel } from '@/components/ui';
import { Waiting } from '@/components/waiting';
import { storyOf, type Story } from '@/lib/cases';
import { lettersOf, longestOf, pairsOf, type Stage } from '@/lib/cases/drawn';
import { OWN_KEYS, stepKey } from '@/lib/cases/keys';
import { CASES, type Case } from '@/lib/cases/list';
import { dayOfComment, lastDayOf, stepsOf, type Step } from '@/lib/cases/steps';
import { pastOf } from '@/lib/drawn/flows';
import { COMPANY } from '@/lib/inbox/company';
import { scrollBehavior } from '@/lib/motion';
import { fromCents } from '@/lib/poc-anomalies/source';
import { BothSides, LettersDrawn } from './both-sides';
import { Days, stepWords } from './days';
import { ENDS } from './ending';
import { madeUpWords } from './made-up';

/** The story on screen and those beside it, so going back and forth is quick. A check that failed is tried again. */
const known = new Map<string, Promise<Story>>();
const story = (c: Case) => known.get(c.slug) ?? known.set(c.slug, storyOf(c.kind).catch(e => { known.delete(c.slug); throw e; })).get(c.slug)!;
/** Each holds all its checked papers, so those further away are let go. */
const keepOnly = (near: (Case | undefined)[]) => { for (const slug of known.keys()) if (!near.some(x => x?.slug === slug)) known.delete(slug); };
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** `step`: where the address says to begin, so a reload stays where it was. */
type At = { slug: string; today: string; step: number };
/** Another story is another page: nothing of the one before, its words or its fault, may stand under the new title. */
export const StoryPage = (at: At) => <OneStory key={at.slug} {...at} />;
/** One case, told day by day. */
function OneStory({ slug, today, step }: At) {
    const c = CASES.find(x => x.slug === slug)!, [told, setTold] = useState<Story | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0), n = CASES.indexOf(c), next = CASES[n + 1], before = CASES[n - 1];
    useEffect(() => { let here = true; story(c).then(s => { if (!here) return; setTold(s); keepOnly([before, c, next]); if (next) void story(next).catch(() => undefined); }, () => { if (here) setFailed(true); }); return () => { here = false; }; }, [c, next, before, tries]);
    return <div data-story={slug}>
        {/* Lower than the other pages' headers, so a whole step fits on a projector. */}
        <header className="wide-ground selvedge dyed mb-5 pb-3 [--ground:var(--place)] print:mb-4 print:pb-0">
            <p className="flex flex-wrap items-center gap-x-4 text-[14px] font-bold"><Link href="/cases" className="-my-2 inline-flex min-h-11 items-center gap-1.5 underline decoration-current/50 underline-offset-4 print:hidden"><ArrowLeft aria-hidden="true" size={16} />All use cases</Link><span className="tabular-nums">{n + 1} of {CASES.length}</span></p>
            <div className="mt-1 flex flex-col gap-x-8 gap-y-1.5 lg:flex-row lg:items-baseline"><h1 className="text-[32px] font-extrabold leading-[1.06] tracking-[-0.03em] lg:shrink-0 lg:text-[36px]">{c.title}</h1><p className="text-pretty text-[16px] leading-snug sm:text-[17px]">{c.shows}</p></div>
        </header><FinHere />
        {told ? <StoryShown key={slug} story={told} today={today} step={step} before={before} next={next} />
            : failed ? <Panel><div className="flex flex-wrap items-center justify-between gap-4 p-5"><p role="alert" className="text-[16px]">This story could not be worked out.</p><button type="button" className={button} onClick={() => { setFailed(false); setTries(t => t + 1); }}>Try again</button></div></Panel>
            : <Waiting what="Checking the papers" shape="rows" count={3} />}
    </div>;
}

export function StoryShown({ story: s, today, step, before, next }: { story: Story; today: string; step: number; before?: Case; next?: Case }) {
    const steps = stepsOf(s), last = steps.length - 1, [at, setAt] = useState(() => Math.min(Math.max(0, step - 1), last)), name = useFin()?.name ?? 'Fin', panel = useFinOpen(), router = useRouter(), whole = useRef<HTMLDivElement>(null);
    /** Whether there was somewhere to go. */
    const go = (to: number): boolean => {
        // Before the first step stands the end of the story before, so the keys lead back as they lead on.
        if (to < 0) { if (before) router.push(`/cases/${before.slug}?step=99`); return !!before; }
        // Past the last step comes the next story, as with slides.
        if (to > last) { if (next) router.push(`/cases/${next.slug}`); return !!next; }
        setAt(to); const here = new URL(window.location.href); if (to) here.searchParams.set('step', String(to + 1)); else here.searchParams.delete('step'); window.history.replaceState(null, '', here);
        // Whoever had scrolled down to the drawing reads the next step from its first word.
        if (hidden(whole.current).above) whole.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
        return true;
    };
    useEffect(() => {
        const press = (e: KeyboardEvent) => { const by = stepKey(e, { typing: !!(e.target as Element | null)?.closest?.(OWN_KEYS), ...hidden(whole.current) }); if (by && go(at + by)) e.preventDefault(); };
        window.addEventListener('keydown', press); return () => window.removeEventListener('keydown', press);
    });
    return <div ref={whole} className="scroll-mt-20">
        <Days steps={steps} at={at} onGo={go} name={name} fin={!panel.open} />
        {/* On a screen one step stands there at a time. Paper has them all. */}
        <div aria-live="polite" className="card mt-3 rounded-3xl p-4 sm:px-7 sm:py-2.5 print:border-0 print:p-0">{steps.map((x, i) => <section key={i} data-step={x.who} className={`print:mt-6 print:block print:break-inside-avoid ${i === at ? '' : 'hidden'}`}><Told s={s} step={x} name={name} /></section>)}</div>
        <div data-bar="" className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-4 flex items-center gap-3 border-t border-[var(--border)] bg-[var(--tone-section)] px-4 py-3 sm:mx-0 sm:rounded-2xl sm:border-0 sm:py-2.5 lg:bottom-0 print:hidden">
            <button type="button" className={`${button} max-sm:flex-1`} disabled={!at && !before} onClick={() => go(at - 1)}><ArrowLeft aria-hidden="true" size={18} />Back</button>
            {at < last ? <button type="button" className={`${primaryButton} max-sm:flex-1 sm:min-w-40`} onClick={() => go(at + 1)}>Next<ArrowRight aria-hidden="true" size={18} /></button>
                : next ? <Link href={`/cases/${next.slug}`} className={`${primaryButton} max-sm:flex-1 sm:min-w-40`}>Next story<ArrowRight aria-hidden="true" size={18} /></Link> : <Link href="/cases" className={`${primaryButton} max-sm:flex-1`}>All use cases</Link>}
            <span className="hidden text-[14px] text-[var(--muted)] lg:block">or the arrow keys</span>
            <span className="ml-auto hidden min-w-0 items-center gap-x-5 text-[15px] md:flex">{before ? <Neighbour c={before} to="back" /> : null}{next && at < last ? <Neighbour c={next} to="on" /> : null}</span>
        </div>
        <p className="mt-6 max-w-[75ch] text-[14px] leading-relaxed text-[var(--muted)]">{madeUpWords(lastDayOf(s) >= today)}{today >= s.morning ? <> <Link href="/inbox" className="underline underline-offset-4">Its mornings are in the Inbox</Link></> : null}</p>
        <nav aria-label="Other stories" className="mt-2 flex flex-wrap justify-between gap-x-6 text-[15px] md:hidden print:hidden">{before ? <Neighbour c={before} to="back" /> : <span />}{next ? <Neighbour c={next} to="on" /> : null}</nav>
    </div>;
}
/** So many pixels at the top of the page lie under its bar. A story that is brought into view stops a little below it (`scroll-mt-20`). */
const BAR = 72;
/** Whether some of the step on screen is still out of sight, above it or under the bar with the buttons. */
function hidden(whole: HTMLElement | null) {
    const step = whole?.querySelector('[aria-live]')?.getBoundingClientRect(), bar = whole?.querySelector('[data-bar]')?.getBoundingClientRect(), top = whole?.getBoundingClientRect().top ?? 0;
    return { above: top < BAR, below: !!step && !!bar && step.bottom > bar.top + 4 };
}
const Neighbour = ({ c, to }: { c: Case; to: 'back' | 'on' }) => <Link href={`/cases/${c.slug}`} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 font-medium underline decoration-[var(--border-strong)] underline-offset-4">{to === 'back' ? <ArrowLeft aria-hidden="true" size={15} className="shrink-0" /> : null}<span className="sr-only">{to === 'back' ? 'Story before: ' : 'Next story: '}</span><span className="truncate">{c.title}</span>{to === 'on' ? <ArrowRight aria-hidden="true" size={15} className="shrink-0" /> : null}</Link>;

const stageAt = (x: Step): Stage => x.who === 'PAPERS' ? 'first' : x.who === 'END' ? 'end' : 'seen';
/** One step: what is said on one side, and what it is about on the other. */
function Told({ s, step: x, name }: { s: Story; step: Step; name: string }) {
    // How Claude put it stands on the side that has the room: three payments under each other fill the other one.
    const said = x.who === 'FIN' && s.claude ? <ClaudeSaid said={s.claude} /> : null, full = !!said && pairsOf(s, 'seen').length > 2;
    return <div className="grid gap-x-14 gap-y-8 lg:min-h-[19rem] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"><div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[18px] font-semibold leading-snug sm:text-[20px]">{x.who === 'COLLEAGUE' ? <><ColleagueFace who={x.name} size={48} /><span>{x.name} <MadeUp /></span></> : x.who === 'FIN' ? <span className="text-[var(--brand-ink)]">{name}</span> : <span>{stepWords(x, name)}</span>}
            {x.who === 'END' && x.ending.how === 'PERSON' ? null : <span className="font-normal text-[var(--muted)]">{longDay(x.day)}</span>}</h2>
        <div className="mt-3">{wordsOf(s, x, full)}</div>{full ? said : null}</div>
        <div className="min-w-0"><Drawing s={s} stage={stageAt(x)} />{full ? null : said}</div></div>;
}
/** The rule's reason and what to do stand beside the drawing in one glance. Under it is how the agent put it. */
const ClaudeSaid = ({ said }: { said: NonNullable<Story['claude']> }) => <figure data-claude="" className="m-0 mt-3 border-t border-[var(--border)] pt-2"><blockquote className="text-pretty text-[16px] leading-[1.3]">“{said.sentences.join(' ')}”</blockquote><figcaption className="mt-0.5 text-[14px] text-[var(--muted)]">Written by {said.by} on {longDay(said.on)}, checked by FinGence.</figcaption></figure>;
/** As large as its length allows, so a whole step stands on a projector. */
const big = (words: string, /** Something else has to stand under it. */ shares = false) => `text-pretty font-semibold leading-[1.25] tracking-[-0.015em] ${words.length > 170 ? 'text-[20px] sm:text-[24px]' : shares || words.length > 115 ? 'text-[22px] sm:text-[27px]' : 'text-[24px] sm:text-[31px]'}`, small = 'mt-4 text-pretty text-[18px] leading-snug sm:text-[22px]';
function wordsOf(s: Story, x: Step, shares = false): ReactNode {
    if (x.who === 'PAPERS') { const cut = /^([A-Z]{3} [\d,]+\.\d{2})( in,)? ?(.+)$/.exec(s.about); return cut ? <><p className="text-[40px] font-bold leading-none tracking-[-0.03em] tabular-nums sm:text-[60px]">{cut[1]}{cut[2] ? <span className="text-[24px] tracking-normal sm:text-[31px]"> in</span> : null}</p><p className={small}>{cut[3]}</p></> : <p className={big(s.about)}>{s.about}</p>; }
    if (x.who === 'BOOKS') { const has = pairsOf(s, 'seen')[0].books.map(b => `${COMPANY.currency} ${fromCents(BigInt(b.cents)).replace(/\B(?=(\d{3})+\.)/g, ',')}`); return <p className={big('')}>{!has.length ? 'The books have nothing for it.' : has.length === 1 ? `The books have ${has[0]}.` : has[0] === has[1] ? `The books have it twice: ${has.join(' and ')}.` : `The books have ${has.join(' and ')}.`}</p>; }
    if (x.who === 'COLLEAGUE') return <p className={big(x.comment.said)}>“{x.comment.said}”</p>;
    if (x.who === 'FIN') return <><p className={big(s.asks!.why, shares)}>{s.asks!.why}</p>
        <p data-say="" className={`${small} border-l-[4px] border-[var(--border-strong)] pl-4`}>{s.asks!.say}</p></>;
    const words = <p className={x.ending.how !== 'PERSON' ? big(x.ending.text) : `text-pretty font-semibold leading-snug ${x.ending.text.length > 115 ? 'text-[20px] sm:text-[25px]' : 'text-[22px] sm:text-[28px]'}`}>{x.ending.text}</p>, Icon = ENDS[x.ending.how].icon;
    return <>{x.ending.how === 'PERSON' ? <div className="flex gap-4 rounded-2xl border-2 border-[var(--need-edge)] bg-[var(--need)] p-5 text-[var(--on-need)] sm:p-6"><Icon aria-hidden="true" size={30} className="mt-1 shrink-0" />{words}</div> : words}
        {x.later.map(c => <p key={c.id} className="mt-6 flex items-start gap-3 text-[17px] leading-snug sm:text-[19px]"><ColleagueFace who={c.madeUp!} size={36} /><span>“{c.said}”<span className="mt-1 block text-[15px] text-[var(--muted)]"><b className="font-semibold text-[var(--ink)]">{c.madeUp}</b> <MadeUp />, {longDay(dayOfComment(c))}</span></span></p>)}</>;
}

function Drawing({ s, stage }: { s: Story; stage: Stage }) {
    const pairs = pairsOf(s, stage), needs = stage !== 'first' && !!s.asks && !(stage === 'end' && s.ending.how !== 'PERSON'), letters = stage === 'first' ? null : lettersOf(s), past = stage !== 'first' && s.kind === 'FAR_ABOVE' ? pastOf(s.context, s.bankId) : null;
    if (past) return <PastDrawn past={past} currency={COMPANY.currency} high={175} />;
    return <div className="grid gap-8">{letters && s.kind === 'LOOKALIKE' ? <LettersDrawn letters={letters} above="The supplier" below="This payment" needs={needs} /> : <BothSides pairs={pairs} longest={longestOf(s)} needs={needs} compared={stage !== 'first'} />}
        {letters && s.kind === 'WRONG_AMOUNT' ? <LettersDrawn letters={letters} above="At the bank" below="In the books" needs={needs} beside /> : null}</div>;
}
