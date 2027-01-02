import type { CSSProperties, ReactNode } from 'react';

/**
 * A page as one sheet of tiles that share their lines (`.sheet` in app/globals.css). Every row has to be full: what is missing would show as a black hole.
 * A tile says one thing. Its color groups and gives weight, and never carries a meaning alone; coral is only for what needs a person.
 */
export const Sheet = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`@container ${className}`}><div className="sheet">{children}</div></div>;

/** Of twelve columns, from the width of a small laptop. Narrower a tile is as wide as the sheet, or half of it. */
const WIDE = { 2: '@[56rem]:col-span-2', 3: '@[56rem]:col-span-3', 4: '@[56rem]:col-span-4', 5: '@[56rem]:col-span-5', 6: '@[56rem]:col-span-6', 7: '@[56rem]:col-span-7', 8: '@[56rem]:col-span-8', 9: '@[56rem]:col-span-9', 10: '@[56rem]:col-span-10', 12: '' } as const;
export type Wide = keyof typeof WIDE;
export type Tone = 'yellow' | 'blue' | 'cyan' | 'violet' | 'black' | 'coral';
export const spanOf = (wide: Wide, half = false) => `${half ? 'col-span-6' : ''} ${WIDE[wide]}`;

/** The figure of a tile: as large as its tile has room for, so millions stay on one line. `unit` stands small before it. `like`: the longest of the figures it stands beside, so they are all of one size. */
export const Fig = ({ children: value, unit, like, className = '' }: { children: string; unit?: string; like?: string; className?: string }) => <b className={`fig ${className}`} style={{ '--len': Math.max(value.length, like?.length ?? 0) + (unit ? unit.length * 0.5 : 0) } as CSSProperties}>{unit ? <><small>{unit}</small> </> : null}{value}</b>;

/** A figure with its name over it and what else there is to know under it. An amount gives its currency apart, so the digits are the picture. */
export function StatTile({ label, value, detail, flow, tone, wide, like, loud = false }: { label: ReactNode; value: string; detail?: ReactNode; /** The mark of money in or out, before the name. */ flow?: ReactNode; tone?: Tone; wide: Wide; like?: string; /** The one that leads a page. */ loud?: boolean }) {
    const parts = /^([(−-]?)([A-Z]{3}) (.+)$/.exec(value);
    return <section className={`${tone ? `flat-${tone}` : ''} flex flex-col justify-between gap-3 print:break-inside-avoid ${spanOf(wide)}`}>
        <p className="flex items-center gap-2 text-[17px] font-bold leading-tight tracking-[-0.015em] sm:text-[19px]">{flow}{label}</p>{' '}
        <span className="block"><Fig unit={parts?.[2]} like={like} className={loud ? '[--fig-most:4.5rem]' : '[--fig-most:3.25rem]'}>{parts ? `${parts[1].replace('-', '−')}${parts[3].replace('-', '−')}` : value}</Fig>{' '}{detail ? <span className="mt-2 block text-pretty text-[15px] leading-snug sm:text-[16px]">{detail}</span> : null}</span>
    </section>;
}
