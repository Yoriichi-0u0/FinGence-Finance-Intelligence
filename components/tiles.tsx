import type { CSSProperties, ReactNode } from 'react';

/**
 * A page as one sheet of tiles that share their lines (`.sheet` in app/globals.css). Every row has to be full: what is missing would show as a black hole.
 * A tile says one thing. Its color groups and gives weight, and never carries a meaning alone; coral is only for what needs a person.
 */
export const Sheet = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`@container ${className}`}><div className="sheet">{children}</div></div>;

/** Of twelve columns, from the width of a small laptop. Narrower a tile is as wide as the sheet, or half of it. */
const WIDE = { 2: '@[56rem]:col-span-2', 3: '@[56rem]:col-span-3', 4: '@[56rem]:col-span-4', 5: '@[56rem]:col-span-5', 6: '@[56rem]:col-span-6', 7: '@[56rem]:col-span-7', 8: '@[56rem]:col-span-8', 9: '@[56rem]:col-span-9', 12: '' } as const;
export type Wide = keyof typeof WIDE;
export type Tone = 'yellow' | 'blue' | 'cyan' | 'violet' | 'black' | 'coral';
export const spanOf = (wide: Wide, half = false) => `${half ? 'col-span-6' : ''} ${WIDE[wide]}`;

/** The figure of a tile: as large as its tile has room for, so millions stay on one line. `unit` stands small before it. `like`: the longest of the figures it stands beside, so they are all of one size. */
export const Fig = ({ children: value, unit, like, className = '' }: { children: string; unit?: string; like?: string; className?: string }) => <b className={`fig ${className}`} style={{ '--len': Math.max(value.length, like?.length ?? 0) + (unit ? unit.length * 0.5 : 0) } as CSSProperties}>{unit ? <><small>{unit}</small> </> : null}{value}</b>;
