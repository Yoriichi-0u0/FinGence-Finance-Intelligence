import type { CSSProperties, ReactNode } from 'react';

/**
 * FinGence's own signs: one dark outline, flat fills, few shapes, so a part of a page is known before it is read. Drawn for this
 * project on a grid of 48. Use one where it says what something is (a card, a kind of thing, a state), never on every line, and
 * always beside its words: the picture is not read out. The fills are the `--sign-*` tokens, and none of them is yellow.
 */
const paper = 'var(--sign-paper)', blue = 'var(--sign-blue)', sky = 'var(--sign-sky)', green = 'var(--sign-green)', orange = 'var(--sign-orange)', red = 'var(--sign-red)', violet = 'var(--sign-violet)', grey = 'var(--sign-grey)';
const tick = (x: number, y: number, r = 8.5) => <><circle cx={x} cy={y} r={r} fill={green} /><path d={`M${x - r * 0.42} ${y + r * 0.06}l${r * 0.3} ${r * 0.32} ${r * 0.56} ${-r * 0.66}`} /></>;
/** A bar that stands free: a line would be lost on a dark ground, so it has a core of its own. */
const bar = (d: string, core: string, wide = 6.4) => <><path d={d} strokeWidth={wide} /><path d={d} stroke={core} strokeWidth={wide - 4} /></>;
const lines = (x: number, y: number, ...wide: number[]) => wide.map((w, i) => <path key={i} d={`M${x} ${y + i * 6}h${w}`} />);

const SIGNS = {
    /** A payment nobody has explained: a receipt with a question. */
    unknown: <><path d="M10 5h28v37l-4.7-3.6-4.6 3.6-4.7-3.6-4.7 3.6-4.6-3.6L10 42z" fill={paper} /><path d="M19 17.5c0-3.4 2.3-5.4 5.2-5.4s5 1.9 5 4.6c0 3.7-5 4-5 8" strokeWidth={3.4} /><path d="M24.2 31.2v.1" strokeWidth={4.4} /></>,
    /** Something is wrong. */
    problem: <><path d="M21 7.6 4.6 36.4A3.5 3.5 0 0 0 7.6 41.6h32.8a3.5 3.5 0 0 0 3-5.2L27 7.6a3.5 3.5 0 0 0-6 0z" fill={red} /><path d="M24 18v10" strokeWidth={3.4} /><path d="M24 34.6v.1" strokeWidth={4.4} /></>,
    /** Nothing is open. */
    fine: <><circle cx="24" cy="24" r="18.5" fill={green} /><path d="m15.5 24.6 6 6.2L33 18" strokeWidth={3.6} /></>,
    /** Bank and books agree: a paper of each, and a tick. */
    both: <><path d="M6 8h19v26H6z" fill={sky} /><path d="M20 13h19v26H20z" fill={paper} />{lines(25, 20, 9, 9)}{tick(35, 36)}</>,
    /** An entry FinGence prepared: a page of the books and a pencil. */
    entry: <><path d="M8 6h24v36H8z" fill={paper} />{lines(14, 14, 12, 12, 7)}<path d="m24 34 1.6-6.2L38.4 15l4.6 4.6-12.8 12.8z" fill={orange} /><path d="m35 18.4 4.6 4.6" /></>,
    /** The books hold it and the bank has not shown it yet: a clock. Never something that flies off, because FinGence sends nothing. */
    later: <><circle cx="24" cy="24" r="18.5" fill={sky} /><path d="M24 13.5V24l7.5 5" strokeWidth={3.6} /></>,
    /** Looked at closely and found in order. */
    looked: <>{bar('m31 31 10.5 10.5', orange, 8.4)}<circle cx="20.5" cy="20.5" r="14.5" fill={paper} /><path d="m13.8 21 4.7 4.8 8.7-9.6" strokeWidth={3.2} /></>,
    /** How far the figures can be trusted. */
    sure: <><path d="M24 5 40 10.5v12C40 33 33.5 39.8 24 43.5 14.5 39.8 8 33 8 22.5v-12z" fill={blue} /><path d="m16.5 23.8 5.4 5.6L32 18.6" strokeWidth={3.4} /></>,
    /** Checks that were run. */
    checks: <><path d="M8 9h32v34H8z" fill={paper} /><path d="M17 5h14v8H17z" fill={violet} /><path d="m13.5 21 2.2 2.3 3.8-4.3M13.5 32l2.2 2.3 3.8-4.3" /><path d="M25 21.5h9M25 32.5h9" /></>,
    /** Money: a note and a coin. */
    cash: <><path d="M4 11h34v21H4z" fill={green} /><circle cx="21" cy="21.5" r="5" fill={paper} /><path d="M9.5 16.5v.1M32.5 26.5v.1" strokeWidth={3.6} /><circle cx="35.5" cy="34" r="8.5" fill={sky} /><path d="M35.5 30v8" /></>,
    /** The months. */
    months: <><path d="M6 9h36v33H6z" fill={paper} /><path d="M6 9h36v9H6z" fill={violet} /><path d="M15 5v7M33 5v7" strokeWidth={3.2} /><path d="M13.5 25.5h4M22 25.5h4M30.5 25.5h4M13.5 33.5h4M22 33.5h4" strokeWidth={3.8} /></>,
    /** The report. */
    report: <><path d="M9 5h20l10 10v28H9z" fill={paper} /><path d="M29 5v10h10z" fill={sky} /><path d="M15 36v-7h4.5v7zM21.8 36V23h4.5v13zM28.6 36V26.5h4.5V36z" fill={blue} /></>,
    /** The team's papers. */
    papers: <><path d="M12 6h22v20H12z" fill={paper} />{lines(17, 12, 12)}<path d="M4 15h13.5l4 5H44v22H4z" fill={blue} /></>,
    /** The bank. */
    bank: <><path d="M24 5 43 16.5H5z" fill={sky} /><path d="M9.5 20.5h6V35h-6zM21 20.5h6V35h-6zM32.5 20.5h6V35h-6z" fill={paper} /><path d="M5 36h38v6H5z" fill={blue} /></>,
    /** The books. */
    books: <><path d="M24 12c-5-3.8-11-4.8-19-4.5v29c8-.3 14 .7 19 4.5 5-3.8 11-4.8 19-4.5v-29c-8-.3-14 .7-19 4.5z" fill={paper} /><path d="M24 12v29" />{[0, 1, 2].map(i => <path key={i} d={`M10.5 ${16.5 + i * 6}c3 0 5.5.4 8 1.3M37.5 ${16.5 + i * 6}c-3 0-5.5.4-8 1.3`} />)}</>,
    /** Bank and books weighed against each other. */
    compare: <>{bar('M24 7.5v33M10 13h28', grey)}{bar('M15 41.5h18', grey, 7)}<path d="M3.5 28 10 13l6.5 15c-1.2 3.6-3.5 5-6.5 5s-5.3-1.4-6.5-5z" fill={sky} /><path d="M31.5 28 38 13l6.5 15c-1.2 3.6-3.5 5-6.5 5s-5.3-1.4-6.5-5z" fill={orange} /></>,
    /** A kind of spending that has gone up. */
    rising: <><path d="M5 30h8.5v12H5zM17 24.5h8.5V42H17zM29 15.5h8.5V42H29z" fill={orange} />{bar('m6 20 10-8 6 4L36 6M29 6h7v7', red, 6)}</>,
    /** What is planned. */
    plan: <><path d="M5 6h38v36H5z" fill={paper} /><path d="M10.5 36.5V27l7-6 7 4.5v11z" fill={blue} /><path d="m27.5 23 3.2-4.5M34 14l3.2-4.5" strokeWidth={3.2} /></>,
    /** A question to a person. */
    ask: <><path d="M5 7h38v26H24l-9 9v-9H5z" fill={sky} /><path d="M15.5 20v.1M24 20v.1M32.5 20v.1" strokeWidth={5} /></>,
    /** What is watched. */
    watch: <><path d="M3 24c5.6-10 12.6-15 21-15s15.4 5 21 15c-5.6 10-12.6 15-21 15S8.6 34 3 24z" fill={paper} /><circle cx="24" cy="24" r="8.5" fill={blue} /><path d="M24 24v.1" strokeWidth={5.5} /></>,
    /** Left out, or set aside. */
    aside: <><path d="M8 5h22l10 10v28H8z" fill={grey} /><path d="M30 5v10h10z" fill={paper} /><path d="M16.5 29h15" strokeWidth={3.6} /></>,
    /** How something was worked out, for whoever wants to know. */
    how: <>{bar('M24 5.5v37M5.5 24h37M11 11l26 26M37 11 11 37', grey, 9.5)}<circle cx="24" cy="24" r="11.5" fill={grey} stroke="none" /><circle cx="24" cy="24" r="5" fill={paper} /></>,
} satisfies Record<string, ReactNode>;

export type SignName = keyof typeof SIGNS;
/** The flat ground a sign stands on at the head of a section. A kind of section keeps its colour on every page. */
const TILE: Record<SignName, 'blue' | 'sky' | 'green' | 'violet' | 'pink' | 'grey'> = {
    entry: 'sky', plan: 'sky', later: 'pink', cash: 'blue', compare: 'green', papers: 'green', fine: 'grey', both: 'pink', months: 'pink', rising: 'pink', ask: 'pink', watch: 'blue',
    bank: 'violet', report: 'violet', books: 'violet', looked: 'blue', sure: 'sky', checks: 'green', how: 'grey', aside: 'grey', unknown: 'grey', problem: 'grey',
};

export const SIGN_NAMES = Object.keys(SIGNS) as SignName[];

export function Sign({ name, size = 32, className = '' }: { name: SignName; size?: number; className?: string }) {
    // The outline stays between 1.5 and 3 px, so a small sign is not a blot and a large one is not thin.
    return <svg aria-hidden="true" data-sign={name} width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="var(--sign-line)" strokeWidth={size < 28 ? 3 : 2.6} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>{SIGNS[name]}</svg>;
}

/** The sign of a section on its tile. `small` is for a line that opens, `fin` for a card of Fin's, in Fin's own colour whatever the sign. */
export const SignTile = ({ name, small = false, fin = false }: { name: SignName; small?: boolean; fin?: boolean }) => <span aria-hidden="true" data-tile={fin ? 'fin' : TILE[name]} className={`tile ${small ? 'size-9 sm:size-10' : 'size-10 sm:size-12'}`} style={{ '--tile': `var(--tile-${fin ? 'fin' : TILE[name]})` } as CSSProperties}><Sign name={name} className={small ? 'size-6 sm:size-7' : 'size-7 sm:size-[34px]'} /></span>;
