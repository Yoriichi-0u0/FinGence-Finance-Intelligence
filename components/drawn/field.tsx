import type { Dot } from '@/lib/drawn/dots';

/**
 * Every payment and receipt of a run as one square, in the order they happened, so what is left over stands where it belongs. The page says the numbers;
 * the picture is not read out. Past a few thousand the squares would melt, and then there is no picture rather than one that lies.
 */
const MOST = 2400, SIDE = 0.76;
const FILL: Record<Dot, string> = { quiet: '#5f5d69', yes: 'var(--flat-yellow)', entry: '#2f78ff', later: 'var(--flat-cyan)', note: '#ffffff', need: 'var(--need)' };

export function Field({ dots, className = '' }: { dots: Dot[]; className?: string }) {
    const n = dots.length;
    if (!n || n > MOST) return null;
    const columns = Math.max(8, Math.ceil(Math.sqrt(n * 2.5))), rows = Math.ceil(n / columns);
    /** What needs a person is a whole cell and a bit more, and drawn last, so it is found among hundreds. */
    const path = (kind: Dot) => dots.flatMap((d, i) => { if (d !== kind) return []; const side = kind === 'need' ? 1.5 : kind === 'quiet' || kind === 'yes' ? SIDE : 0.9, off = (1 - side) / 2; return [`M${(i % columns + off).toFixed(2)} ${(Math.floor(i / columns) + off).toFixed(2)}h${side}v${side}h-${side}z`]; }).join('');
    return <div aria-hidden="true" data-field={n} className={`grid place-items-center bg-[var(--flat-black)] p-4 sm:p-5 print:hidden ${className}`}>
        <svg viewBox={`-0.3 -0.3 ${columns + 0.6} ${rows + 0.6}`} className="h-full max-h-[12rem] w-full">{(['quiet', 'yes', 'note', 'later', 'entry', 'need'] as const).map(kind => { const d = path(kind); return d ? <path key={kind} d={d} fill={FILL[kind]} stroke={kind === 'need' ? 'var(--flat-black)' : undefined} strokeWidth={kind === 'need' ? 0.25 : undefined} /> : null; })}</svg>
    </div>;
}
