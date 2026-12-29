import { Check, EqualNot, PencilLine } from 'lucide-react';
import { money } from '@/components/demo/shared';
import { fromCents } from '@/lib/poc-anomalies/source';
import { isPrepared, type Letters, type Pair, type Piece } from '@/lib/cases/drawn';
import type { Glance } from '@/lib/cases/glance';

const sum = (side: Piece[]) => side.reduce((n, p) => n + p.cents, 0), kept = (side: Piece[]) => sum(side.filter(p => p.as !== 'extra'));
const date = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const agree = (p: Pick<Pair, 'bank' | 'books'>) => p.bank.length > 0 && p.books.length > 0 && kept(p.bank) === kept(p.books);
const dye = (p: Piece, needs: boolean) => p.as === 'this' && needs ? 'var(--need)' : p.as === 'made' ? 'var(--good)' : p.in ? 'var(--chart-in)' : 'var(--chart-out)';
const amount = (cents: number) => money('MYR', fromCents(BigInt(cents))), PREPARED = 'Prepared, not posted yet';
/** What a side holds now, and apart from it what is only prepared. */
const inWords = (side: Piece[], place: string) => { const holds = side.flatMap(p => p.as === 'made' ? [] : p.as !== 'extra' ? [p.held ?? p.cents] : side.some(x => x.held) ? [] : [p.cents]), made = side.find(p => p.as === 'made'), extra = side.find(p => p.as === 'extra'); return `${place} ${holds.map(amount).join(' and ') || 'nothing'}${made ? `. An entry of ${amount(made.cents)} is prepared, and not posted yet` : extra ? `. A correction that takes out ${amount(extra.cents)} is prepared, and not posted yet` : ''}`; };

/**
 * Bank and books side by side, each record a piece of cloth as long as its amount, and an outline where one side holds nothing. `needs`: it is
 * open, so what the story is about is yellow. `compared`: false while the papers only just came in and nobody has looked at the other side.
 */
export function BothSides({ pairs, longest, needs, compared }: { pairs: Pair[]; longest: number; needs: boolean; compared: boolean }) {
    // Three under each other still have to fit on a projector.
    const many = pairs.length > 2, high = many ? 'h-8' : 'h-9 sm:h-11';
    return <figure className="m-0">
        <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] text-[15px] font-semibold text-[var(--muted)] sm:grid-cols-[6.75rem_minmax(0,1fr)_3rem_minmax(0,1fr)] sm:text-[17px]"><span className="text-right sm:col-start-2">At the bank</span><span className="col-start-3 sm:col-start-4">In the books</span></div>
        <ul aria-hidden="true" className={`mt-2 ${many ? 'space-y-2.5' : 'space-y-4'}`}>{pairs.map(p => <li key={p.id} data-pair={!compared ? 'NEW' : isPrepared(p) ? 'PREPARED' : agree(p) ? 'AGREE' : 'DIFFER'} className={`grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] items-end border-t border-[var(--border)] sm:grid-cols-[6.75rem_minmax(0,1fr)_3rem_minmax(0,1fr)] ${many ? 'pt-2' : 'pt-3'}`}>
            <span className={`col-span-3 mb-1 max-sm:!h-auto text-[14px] text-[var(--muted)] sm:col-span-1 sm:mb-0 sm:flex sm:items-center sm:text-[16px] ${high}`}>{date(p.date)}</span>
            <Side side={p.bank} other={p.books} to="left" {...{ longest, needs, compared, high }} />
            <span className={`flex items-center justify-center ${high}`}>{!compared ? null : isPrepared(p) ? <span className="grid size-7 place-items-center rounded-full border-2 border-dashed border-[var(--border-strong)]"><PencilLine size={15} strokeWidth={2.4} /></span> : agree(p) ? <span className="grid size-7 place-items-center rounded-full bg-[var(--good)] text-[var(--on-good)] print:border print:border-[var(--good)] print:!text-[var(--good)]"><Check size={18} strokeWidth={3} /></span> : <span className={`grid size-7 place-items-center rounded-full ${needs ? 'bg-[var(--need)] text-[var(--on-need)] ring-[1.5px] ring-[var(--need-edge)]' : 'border-[1.5px] border-[var(--border-strong)]'}`}><EqualNot size={18} strokeWidth={2.6} /></span>}</span>
            <Side side={p.books} other={p.bank} to="right" {...{ longest, needs, compared, high }} />
            {isPrepared(p) ? <span data-prepared="" className="col-start-3 mt-2 sm:col-start-4"><span className="inline-block rounded-md border-[1.5px] border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[14px] font-semibold leading-snug sm:whitespace-nowrap sm:text-[16px]">{PREPARED}</span></span> : null}
        </li>)}</ul>
        <figcaption className="sr-only">{pairs.map(p => <span key={p.id}>{date(p.date)}: {compared ? `${inWords(p.bank, 'the bank has')}, ${inWords(p.books, 'the books have')}` : p.bank.length ? inWords(p.bank, 'the bank has') : inWords(p.books, 'the books have')}. </span>)}</figcaption>
    </figure>;
}

function Side({ side, other, to, longest, needs, compared, high }: { high: string; side: Piece[]; other: Piece[]; to: 'left' | 'right'; longest: number; needs: boolean; compared: boolean }) {
    const left = to === 'left', share = (cents: number) => `${Math.max(1.5, cents / longest * 100)}%`;
    if (!side.length) return !compared ? <span /> : <span className={`flex flex-col gap-1 ${left ? 'items-end' : 'items-start'}`}><span className="text-[14px] text-[var(--muted)] sm:text-[17px]">Nothing</span><span className={`reach-in block rounded-md border-2 border-dashed border-[var(--border-strong)] ${high}`} style={{ width: share(sum(other)), transformOrigin: left ? 'right' : 'left' }} /></span>;
    return <span className={`flex min-w-0 ${left ? 'flex-row-reverse' : ''}`}>{side.map((p, i) => <span key={p.id} data-piece={p.as} className={`flex min-w-0 shrink-0 flex-col gap-1 ${left || (i && i === side.length - 1) ? 'items-end' : 'items-start'}`} style={{ width: share(p.cents) }}>
        <span className={`whitespace-nowrap text-[12px] font-semibold leading-tight tabular-nums min-[360px]:text-[15px] sm:text-[19px] ${p.as === 'made' || p.as === 'extra' ? 'text-[var(--muted)]' : ''}`}>{p.as === 'made' ? '+' : p.as === 'extra' ? '−' : p.times ? `${p.times} × ` : ''}{fromCents(BigInt(p.held ?? p.cents)).replace(/\B(?=(\d{3})+\.)/g, ',')}</span>
        <Cloth p={p} dye={dye(p, needs)} from={left ? 'right' : 'left'} high={high} />
    </span>)}</span>;
}

/** Drawn as SVG, because paper keeps its fills. Whole cloth is what bank or books hold. What is only prepared is an outline with lines through it: paler
 * where the books still hold it, and empty where they do not hold it yet. */
function Cloth({ p, dye, from, high }: { p: Piece; dye: string; from: 'left' | 'right'; high: string }) {
    const gone = p.as === 'extra' || p.as === 'made', id = `prepared-${p.id.replace(/\W/g, '-')}`, yellow = dye === 'var(--need)';
    return <svg width="100%" className={`reach-in block overflow-visible ${high}`} style={{ transformOrigin: from }}>
        {gone ? <defs><pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="7" fill={dye} /></pattern></defs> : null}
        {p.as === 'extra' ? <rect data-still="" x="2" y="2" rx="4" style={{ width: 'calc(100% - 4px)', height: 'calc(100% - 4px)' }} fill={dye} fillOpacity=".38" /> : null}
        <rect x="1" y="1" rx="5" style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }} fill={gone ? `url(#${id})` : dye} stroke={yellow ? 'var(--need-edge)' : dye} strokeWidth={yellow || gone ? 2 : 1} strokeDasharray={gone ? '5 4' : undefined} />
        {gone ? null : [20, 40, 60, 80].map(y => <line key={y} x1="2" x2="99.4%" y1={`${y}%`} y2={`${y}%`} style={{ stroke: 'var(--canvas)' }} strokeOpacity=".35" strokeWidth="1.5" />)}
    </svg>;
}

/** The same as a small sign on a card of the overview, where the shape alone tells the cases apart. */
export function Shape({ of: { pairs, letters, before, how } }: { of: Glance }) {
    const needs = how !== 'ALONE', box = { 'aria-hidden': true, focusable: false, viewBox: '0 0 104 54', width: 104, height: 54, className: 'shrink-0 overflow-visible' } as const, own = pairs[0].bank[0] ?? pairs[0].books[0];
    if (letters) return <span aria-hidden="true" className="flex h-[54px] shrink-0 flex-col justify-center gap-1.5 text-[19px] font-semibold leading-none">{letters.map((word, w) => <span key={w} className="flex">{[...word].map((x, i) => <span key={i} className={`py-[2px] ${letters[0][i] === letters[1][i] ? '' : 'mx-px rounded-[3px] px-px '}${letters[0][i] === letters[1][i] ? '' : !w ? 'ring-1 ring-[var(--border-strong)]' : needs ? 'bg-[var(--need)] text-[var(--on-need)] ring-1 ring-[var(--need-edge)]' : 'ring-1 ring-[var(--border-strong)]'}`}>{x}</span>)}</span>)}</span>;
    if (before) { const most = Math.max(own.cents, ...before), tall = (n: number) => Math.max(2, n / most * 48); return <svg {...box}>{before.map((n, i) => <rect key={i} x={2 + i * 9.5} y={51 - tall(n)} width="6" height={tall(n)} fill="var(--chart-out)" />)}<rect x={6 + before.length * 9.5} y={51 - tall(own.cents)} width="14" height={tall(own.cents)} rx="2" fill="var(--need)" stroke="var(--need-edge)" strokeWidth="1.5" /><line x1="0" x2="104" y1="51.75" y2="51.75" stroke="var(--border-strong)" strokeWidth="1.5" /></svg>; }
    const longest = Math.max(...pairs.flatMap(p => [sum(p.bank), sum(p.books)])), high = 12, gap = 6, top = (54 - pairs.length * high - (pairs.length - 1) * gap) / 2, len = (n: number) => Math.max(3, n / longest * 48);
    return <svg {...box}>
        {pairs.map((p, row) => [p.bank, p.books].map((side, books) => { const y = top + row * (high + gap) + .75, place = (from: number, w: number) => ({ x: (books ? 55 + from : 49 - from - w) + .75, y, width: w - 2.5, height: high - 1.5, rx: 2, strokeWidth: 1.5 });
            if (!side.length) return <rect key={`${row}${books}`} {...place(0, len(sum(books ? p.bank : p.books)))} fill="none" stroke="var(--border-strong)" strokeDasharray="3 2.5" />;
            return side.map((x, i) => { const c = dye(x, needs), gone = x.as === 'extra' || x.as === 'made'; return <rect key={`${row}${books}${i}`} {...place(side.slice(0, i).reduce((n, q) => n + len(q.cents), 0), len(x.cents))} fill={x.as === 'made' ? 'none' : c} stroke={c === 'var(--need)' ? 'var(--need-edge)' : c} fillOpacity={x.as === 'extra' ? .38 : undefined} strokeDasharray={gone ? '3 2.5' : undefined} />; }); }))}
    </svg>;
}

/** The same in words as Fin says it: two that stand next to each other the wrong way round are swapped. */
export function differ(l: Letters): string {
    const at = l.differs.flatMap((d, i) => d ? [i] : []), [a, b] = at, what = /\d/.test(l.now) ? 'digits' : 'letters';
    return at.length === 2 && b === a + 1 && l.now[a] === l.known[b] && l.now[b] === l.known[a] ? `Two ${what} are swapped.` : `${at.length} ${at.length === 1 ? what.slice(0, -1) : what} differ${at.length === 1 ? 's' : ''}.`;
}
/** Two names or two amounts under each other, letter by letter: the eye reads over what differs, so it is marked. */
export function LettersDrawn({ letters: l, above, below, needs, beside = false }: { letters: Letters; above: string; below: string; needs: boolean; /** Next to each other instead, for something short. */ beside?: boolean }) {
    const row = (text: string, name: string, marked: boolean) => <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold text-[var(--muted)] sm:text-[17px]">{name}</span>
        <span className="flex flex-wrap gap-y-1">{text.split(' ').map((word, w, all) => { const from = all.slice(0, w).join(' ').length + (w ? 1 : 0); return <span key={w} className="mr-[.45em] flex text-[24px] font-semibold leading-none sm:text-[34px]">{[...word].map((x, i) => <span key={i} data-differs={l.differs[from + i] || undefined} className={`py-[.16em] ${l.differs[from + i] ? 'mx-[.05em] rounded-[5px] px-[.07em] print:underline ' : ''}${!l.differs[from + i] ? '' : marked ? needs ? 'bg-[var(--need)] text-[var(--on-need)] ring-[1.5px] ring-[var(--need-edge)]' : 'ring-[1.5px] ring-[var(--border-strong)]' : 'ring-[1.5px] ring-[var(--border-strong)]'}`}>{x}</span>)}</span>; })}</span></div>;
    return <figure className="m-0"><div aria-hidden="true" className={beside ? 'flex flex-wrap gap-x-14 gap-y-4' : 'space-y-5'}>{row(l.known, above, false)}{row(l.now, below, true)}</div><figcaption className="sr-only">{above}: {l.known}. {below}: {l.now}. {differ(l)}</figcaption></figure>;
}
