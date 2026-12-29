import { useId } from 'react';
import type { Colleague } from '@/lib/inbox/colleagues';

/**
 * The three made-up colleagues of the made-up company (lib/inbox/colleagues.ts). Little creatures in blocks, as Fin is, and not people: so nobody
 * takes one for a teammate, before a word is read. The words "made up" always stand beside the name as text, for a screen reader and on paper too.
 */
const LOOK: Record<Colleague, { body: string; dark: string; rows: string[] }> = {
    'Accounts clerk': { body: '#b277f5', dark: '#6b21a8', rows: ['............', '...BBBBBB...', '..BBBBBBBB..', '.BBBBBBBBBB.', '.KKKKBBKKKK.', '.KWWKKKKWWK.', '.KWKKBBKWKK.', '.KKKKBBKKKK.', '.BPWWWWWWPB.', '.BBWWKKWWBB.', '..BBWWWWBB..', '...DD..DD...'] },
    'Kitchen manager': { body: '#ee7721', dark: '#9a3412', rows: ['..GGGGGGGG..', '.GWWWWWWWWG.', '.GWWWWWWWWG.', '..GWWWWWWG..', '..BBBBBBBB..', '.BBKBBBBKBB.', '.BBKBBBBKBB.', '.BPWWWWWWPB.', '.BBWKWWKWBB.', '.BBWWKKWWBB.', '..BBWWWWBB..', '...DD..DD...'] },
    'Finance lead': { body: '#ef6fae', dark: '#9d174d', rows: ['............', '...DDDDDD...', '..DDDDDDDD..', '.BDDDBBBBBB.', '.BBBBBBBBBB.', '.BBKBBBBKBB.', '.BBKBBBBKBB.', '.BBWWWWWWBB.', '.BBWKKKKWBB.', '.GWWWTTWWWG.', '..GWWTTWWG..', '...DDTTDD...'] },
};
const INK: Record<string, string> = { K: '#0f172a', W: '#ffffff', G: '#8792b8', P: '#fbcfe8', T: '#1d4ed8' };
/** 12 blocks wide, so 24, 36 and 48 pixels are sharp. Decorative: the name stands beside it. */
export function ColleagueFace({ who, size, className = '' }: { who: string; size: 24 | 36 | 48; className?: string }) {
    const look = LOOK[who as Colleague];
    if (!look) return null;
    const paths = new Map<string, string>();
    look.rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const c = row[x]; let wide = 1; if (c === '.') continue; while (row[x + wide] === c) wide++; const fill = c === 'B' ? look.body : c === 'D' ? look.dark : INK[c]; paths.set(fill, `${paths.get(fill) ?? ''}M${x} ${y}h${wide}v1h-${wide}z`); x += wide - 1; } });
    return <svg aria-hidden="true" focusable="false" data-colleague={who} viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className={`shrink-0 ${className}`}>{[...paths].map(([fill, d]) => <path key={fill} fill={fill} d={d} />)}</svg>;
}

/** What tells them from everybody else, wherever a name of theirs stands. Inline, not `inline-block`: Safari counts a box's own line in cut words, and puts "…" behind a whole sentence. */
export const MadeUp = () => <span data-made-up="" className="whitespace-nowrap rounded border border-dashed border-[var(--border-strong)] px-1.5 text-[12px] font-medium leading-[1.45] text-[var(--muted-strong)]"><span className="sr-only">, </span>made up</span>;

/** Who they are, once and in plain words, on the page of the company they belong to. */
export function Colleagues({ className = '' }: { className?: string }) {
    const heading = useId();
    return <section aria-labelledby={heading} data-colleagues="" className={`border-t border-[var(--border)] pt-6 print:hidden ${className}`}>
        <h2 id={heading} className="text-[20px] font-bold leading-tight tracking-[-0.01em]">Three colleagues who are made up</h2>
        <div className="mt-4 flex flex-col gap-x-10 gap-y-5 lg:flex-row lg:items-center">
            <ul className="grid shrink-0 grid-cols-3 gap-3 sm:flex sm:gap-8">{(Object.keys(LOOK) as Colleague[]).map(who => <li key={who} className="flex flex-col items-center gap-2 text-center text-[14px] font-semibold leading-tight"><ColleagueFace who={who} size={48} /><span>{who}<span className="mt-1 block"><MadeUp /></span></span></li>)}</ul>
            <p className="max-w-[62ch] text-pretty text-[16px] leading-relaxed text-[var(--muted)]">They write beside some payments here, as people in an office do. Like their company, they are invented: no AI writes their words, and they never settle anything. As soon as a real person writes about a payment, they say nothing more about it.</p>
        </div>
    </section>;
}
