import type { CSSProperties } from 'react';
import type { Month } from '@/lib/today';

/** Ground, the bank's half, the books' half, and how the circle is turned: one for each month of a year, so a month always looks the same. None is coral. */
const LOOK: [ground: string, bank: string, books: string, turn: number][] = [
    ['black', 'yellow', 'cyan', 0], ['cyan', 'white', 'black', -90], ['white', 'blue', 'black', 45], ['violet', 'yellow', 'white', 0], ['yellow', 'black', 'blue', -45], ['blue', 'yellow', 'white', -90],
    ['violet', 'white', 'yellow', -90], ['blue', 'white', 'yellow', 45], ['black', 'cyan', 'yellow', 0], ['yellow', 'black', 'violet', -45], ['white', 'black', 'blue', -90], ['cyan', 'black', 'white', 0],
];
const flat = (name: string) => `var(--flat-${name})`, BANK = 'M-34 0A34 34 0 0 1 34 0Z', BOOKS = 'M34 0A34 34 0 0 1-34 0Z';
/** As many beside each other as fill the rows: a quarter in one row, a year in two, more than a year a row for each. */
const columnsOf = (n: number) => n <= 4 ? n : n <= 12 ? Math.ceil(n / 2) : 12;
const SPAN: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5', 6: 'grid-cols-6', 12: 'grid-cols-12' };

/**
 * Every month as a circle of two halves, the bank's first and the books' second. They close where the month agrees. Where something waits, the half that
 * has nothing is only an outline; a month that was not compared has one half and no second. Its word stands under it, so no shape or color says it alone.
 */
export function MonthsMosaic({ list, still = false, className = '' }: { list: Month[]; /** No movement: it has been seen before. */ still?: boolean; className?: string }) {
    const n = list.length, columns = columnsOf(n), many = n > 12, fill = (columns - n % columns) % columns;
    return <ul aria-label="The months, bank and books" className={`grid auto-rows-fr gap-[3px] bg-[var(--dye-line)] print:gap-2 print:bg-transparent ${SPAN[columns]} ${className}`}>
        {list.map((m, i) => {
            const [ground, bank, books, turn] = LOOK[Number(m.period.slice(5)) - 1], agrees = m.state === 'agrees', failed = m.mark === 'failed', waits = m.mark === 'waits', plain = !agrees;
            return <li key={m.period} className="relative flex min-w-0 flex-col">
                <span aria-hidden="true" className={`grid min-h-0 flex-1 place-items-center ${many ? 'py-1.5' : waits ? 'pb-7 pt-2' : 'py-3'}`} style={{ background: waits ? flat('coral') : failed ? flat('black') : plain ? flat('white') : flat(ground) }}>
                    <svg viewBox="-38 -38 76 76" className={`${many ? 'w-[78%]' : 'w-[62%]'} max-h-full max-w-[7rem] overflow-visible sm:max-w-[13rem] print:[&_path]:stroke-[var(--on-bright)] forced-colors:[&_path]:stroke-[CanvasText]`}>
                        {failed ? <><circle r="34" fill={flat('yellow')} /><path d="M0-17V5M0 16V16.1" stroke="var(--on-bright)" strokeWidth="9" strokeLinecap="square" /></>
                            : <g transform={`rotate(${agrees ? turn : 0})`}>
                                {m.missing !== 'bank' ? <path className={still ? '' : 'half-bank'} style={{ '--i': i } as CSSProperties} d={BANK} fill={agrees ? flat(bank) : flat('black')} transform={m.missing === 'both' ? 'translate(-7 -3)' : undefined} /> : waits ? <path d="M-32-4A32 32 0 0 1 32-4" fill="none" stroke="var(--on-bright)" strokeWidth="3.5" strokeDasharray="7 6" /> : null}
                                {m.missing !== 'books' ? <path className={still ? '' : 'half-books'} style={{ '--i': i } as CSSProperties} d={BOOKS} fill={agrees ? flat(books) : flat('black')} transform={m.missing === 'both' ? 'translate(7 3)' : undefined} /> : waits ? <path d="M32 4A32 32 0 0 1-32 4" fill="none" stroke="var(--on-bright)" strokeWidth="3.5" strokeDasharray="7 6" /> : null}
                            </g>}
                    </svg>
                </span>
                <span className={`relative border-t-[3px] border-[var(--dye-line)] text-[14px] leading-tight text-[var(--on-bright)] print:border-0 ${many ? 'px-0.5 py-1 text-center' : 'px-1.5 py-1.5 sm:px-2'} ${waits ? 'bg-[var(--need)]' : 'bg-[var(--flat-yellow)]'} ${plain ? 'font-bold' : 'font-semibold'}`}>
                    <abbr title={m.name} className="no-underline">{many ? <><span className="sm:hidden">{m.name[0]}</span><span className="max-sm:hidden">{m.name.slice(0, 3)}</span></> : n < 4 ? <><span className="sm:hidden">{m.name.slice(0, 3)}</span><span className="max-sm:hidden">{m.name}</span></> : m.name.slice(0, 3)}</abbr> <span className={agrees || many ? 'sr-only' : waits ? 'absolute inset-x-0 bottom-full truncate pb-1.5 text-center print:static print:pb-0 print:text-left' : 'block'}>{m.word}</span>
                    {m.look ? <span className="sr-only">, {m.look} {m.look === 1 ? 'needs' : 'need'} you</span> : null}
                </span>
                {m.look && !waits ? <span aria-hidden="true" className="absolute right-0 top-0 grid h-6 min-w-6 place-items-center border-b-[3px] border-l-[3px] border-[var(--dye-line)] bg-[var(--need)] px-1 text-[14px] font-bold leading-none tabular-nums text-[var(--on-need)]">{m.look}</span> : null}
            </li>;
        })}
        {Array.from({ length: fill }, (_, i) => <li key={i} aria-hidden="true" className="bg-[var(--flat-yellow)] print:hidden" />)}
    </ul>;
}
